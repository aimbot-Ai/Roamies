// The Node sidecar (the agent): finding Node, starting it and reading its messages.

use super::*;
use std::io::{BufRead, BufReader};
use std::sync::atomic::AtomicU32;

fn find_node() -> Option<PathBuf> {
    if let Ok(p) = std::env::var("ROAMIES_NODE") {
        return Some(PathBuf::from(p));
    }
    // The Node.js shipped inside the app (bundle.externalBin), so users don't need Node installed. Named roamies-node:
    // a .deb installs it as /usr/bin/roamies-node, and /usr/bin/node belongs to the nodejs package (#67).
    if let Some(p) = helper_binary("roamies-node") {
        return Some(p);
    }
    // GUI apps don't get the shell's PATH on macOS, so check the usual installs too.
    let exe = if cfg!(windows) { "node.exe" } else { "node" };
    let mut dirs: Vec<PathBuf> = std::env::var_os("PATH").map(|p| std::env::split_paths(&p).collect()).unwrap_or_default();
    for d in ["/opt/homebrew/bin", "/usr/local/bin", "/usr/bin", "C:\\Program Files\\nodejs"] {
        dirs.push(PathBuf::from(d));
    }
    dirs.into_iter().map(|d| d.join(exe)).find(|p| p.is_file())
}

fn sidecar_script(app: &AppHandle) -> Option<PathBuf> {
    let bundled = app.path().resource_dir().map(|d| d.join("sidecar").join("sidekick.mjs"));
    match bundled {
        Ok(p) if p.is_file() => Some(p),
        #[cfg(debug_assertions)]
        _ => Some(PathBuf::from(concat!(env!("CARGO_MANIFEST_DIR"), "/../sidecar/sidekick.mjs"))),
        #[cfg(not(debug_assertions))]
        _ => None,
    }
}

// Set once the app is quitting: the sidecar then exits on purpose and must not be restarted.
pub(crate) static QUITTING: AtomicBool = AtomicBool::new(false);
// Bumped per spawn, so a process replaced by a manual restart doesn't trigger an automatic one.
static GENERATION: AtomicUsize = AtomicUsize::new(0);
// The running sidecar's process id (0: none), so Quit can wait for it and end its process tree.
static SIDECAR_PID: AtomicU32 = AtomicU32::new(0);
// Set once quit_app has started, so a second close or Quit doesn't run it twice.
static EXITING: AtomicBool = AtomicBool::new(false);
static CRASHES: Mutex<Vec<Instant>> = Mutex::new(Vec::new());
const BACKOFF_SECS: [u64; 3] = [1, 3, 10];

pub(crate) fn spawn_sidecar(app: &AppHandle) {
    let Some(node) = find_node() else {
        fallback_menu(app, "G.R.I.F.F.I.N. is missing a part; reinstall it");
        return;
    };
    let Some(script) = sidecar_script(app) else {
        fallback_menu(app, "G.R.I.F.F.I.N. is missing a part; reinstall it");
        return;
    };
    let generation = GENERATION.fetch_add(1, Ordering::SeqCst) + 1;
    let stderr = log_stdio("sidekick.log");
    let mut cmd = Command::new(node);
    hide_console(&mut cmd);
    cmd.arg(&script)
        .env("ROAMIES_VERSION", app.package_info().version.to_string())
        .env("ROAMIES_HANDS", helper_binary("roamies-hands").map(|p| p.to_string_lossy().into_owned()).unwrap_or_default())
        // The OS sandbox launcher for Neuron workers (Windows; sidecar/neuron-sandbox.mjs). Empty and unused elsewhere.
        .env("GRIFFIN_NEURON_SANDBOX", helper_binary("griffin-neuron-sandbox").map(|p| p.to_string_lossy().into_owned()).unwrap_or_default())
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(stderr);
    // Linux: "x11" or "wayland", for what the sidecar offers and how it words things (platform.mjs).
    // Windows: which program owns the tray icon, so the sidecar can show it next to the clock (wintray.mjs).
    #[cfg(windows)]
    cmd.env("ROAMIES_EXE", std::env::current_exe().map(|p| p.to_string_lossy().into_owned()).unwrap_or_default());
    #[cfg(target_os = "linux")]
    cmd.env("ROAMIES_SESSION", crate::linux::session().name()).env("ROAMIES_LAUNCH", crate::linux::launch_command());
    if let Some(dir) = script.parent() {
        cmd.current_dir(dir);
    }
    own_group(&mut cmd);
    let mut child = match cmd.spawn() {
        Ok(c) => c,
        Err(e) => {
            fallback_menu(app, &format!("G.R.I.F.F.I.N. failed to start: {e}"));
            return;
        }
    };
    *app.state::<Sidecar>().0.lock().unwrap() = child.stdin.take();
    let stdout = child.stdout.take().expect("piped stdout");
    let pid = child.id();
    SIDECAR_PID.store(pid, Ordering::SeqCst);
    let app = app.clone();
    thread::spawn(move || {
        for line in BufReader::new(stdout).lines().map_while(Result::ok) {
            let Ok(msg) = serde_json::from_str::<Value>(&line) else { continue };
            let app2 = app.clone();
            let _ = app.run_on_main_thread(move || handle_sidecar(&app2, msg));
        }
        end_orphans(pid, child.wait().ok());
        let _ = SIDECAR_PID.compare_exchange(pid, 0, Ordering::SeqCst, Ordering::SeqCst);
        *app.state::<Sidecar>().0.lock().unwrap() = None;
        if QUITTING.load(Ordering::SeqCst) || GENERATION.load(Ordering::SeqCst) != generation {
            return;
        }
        let attempt = {
            let mut crashes = CRASHES.lock().unwrap();
            crashes.retain(|t| t.elapsed() < Duration::from_secs(300));
            crashes.push(Instant::now());
            crashes.len()
        };
        let app2 = app.clone();
        if attempt > BACKOFF_SECS.len() {
            let _ = app.run_on_main_thread(move || fallback_menu(&app2, "G.R.I.F.F.I.N. stopped"));
            return;
        }
        thread::sleep(Duration::from_secs(BACKOFF_SECS[attempt - 1]));
        if QUITTING.load(Ordering::SeqCst) || GENERATION.load(Ordering::SeqCst) != generation {
            return;
        }
        let _ = app.run_on_main_thread(move || spawn_sidecar(&app2));
    });
}

/// Ends the whole app: the main window's close (Windows), Quit in the tray menu and Quit sent by the sidecar all come
/// here. Hides every window at once, stops the voice helper and the permission guide, closes the sidecar's stdin (it
/// then saves and exits, sidekick.mjs) and, after at most a 3 s grace, ends whatever is left of the sidecar's process
/// tree (Neuron sandboxes, tools, Claude Code) before the shell exits. Nothing is left running.
pub(crate) fn quit_app(app: &AppHandle) {
    if EXITING.swap(true, Ordering::SeqCst) {
        return;
    }
    QUITTING.store(true, Ordering::SeqCst);
    for w in app.webview_windows().values() {
        let _ = w.hide();
    }
    crate::stop_voice(app);
    crate::stop_perm_guide(app);
    #[cfg(target_os = "linux")]
    crate::stop_overlay_host();
    let pid = SIDECAR_PID.load(Ordering::SeqCst);
    // Its children as they are now: once it exits they can no longer be found from its pid alone.
    #[cfg(windows)]
    let mut tree = if pid != 0 { tree::descendants(pid) } else { Vec::new() };
    *app.state::<Sidecar>().0.lock().unwrap() = None; // stdin closes: the sidecar's own shutdown starts
    let app = app.clone();
    thread::spawn(move || {
        let start = Instant::now();
        while pid != 0 && SIDECAR_PID.load(Ordering::SeqCst) == pid && start.elapsed() < Duration::from_secs(3) {
            thread::sleep(Duration::from_millis(50));
        }
        #[cfg(windows)]
        {
            if pid != 0 {
                tree.extend(tree::descendants(pid)); // anything it started during the grace
                if SIDECAR_PID.load(Ordering::SeqCst) == pid {
                    tree.extend(tree::this_one(pid)); // the watchdog: it didn't exit in time
                }
            }
            tree::terminate(&tree);
        }
        #[cfg(not(windows))]
        if pid != 0 && SIDECAR_PID.load(Ordering::SeqCst) == pid {
            let _ = Command::new("kill").args(["-KILL", &pid.to_string()]).stdin(Stdio::null()).stderr(Stdio::null()).status();
        }
        app.exit(0);
    });
}

/// Windows process trees over the Tool Help API (kernel32, which std already links: no extra crate). A process is
/// named by its pid and exe name together, so a pid reused by an unrelated program in the meantime is never ended.
#[cfg(windows)]
mod tree {
    use std::collections::HashSet;

    #[repr(C)]
    #[allow(non_snake_case)]
    struct ProcessEntry32W {
        dwSize: u32,
        cntUsage: u32,
        th32ProcessID: u32,
        th32DefaultHeapID: usize,
        th32ModuleID: u32,
        cntThreads: u32,
        th32ParentProcessID: u32,
        pcPriClassBase: i32,
        dwFlags: u32,
        szExeFile: [u16; 260],
    }
    #[link(name = "kernel32")]
    extern "system" {
        fn CreateToolhelp32Snapshot(flags: u32, pid: u32) -> isize;
        fn Process32FirstW(snapshot: isize, entry: *mut ProcessEntry32W) -> i32;
        fn Process32NextW(snapshot: isize, entry: *mut ProcessEntry32W) -> i32;
        fn OpenProcess(access: u32, inherit: i32, pid: u32) -> isize;
        fn TerminateProcess(process: isize, code: u32) -> i32;
        fn CloseHandle(handle: isize) -> i32;
    }
    const TH32CS_SNAPPROCESS: u32 = 0x2;
    const PROCESS_TERMINATE: u32 = 0x1;

    pub(super) type Proc = (u32, Vec<u16>);

    /// (pid, parent pid, exe name) for every process running now.
    fn snapshot() -> Vec<(u32, u32, Vec<u16>)> {
        let mut out = Vec::new();
        unsafe {
            let snap = CreateToolhelp32Snapshot(TH32CS_SNAPPROCESS, 0);
            if snap == -1 || snap == 0 {
                return out;
            }
            let mut e: ProcessEntry32W = std::mem::zeroed();
            e.dwSize = std::mem::size_of::<ProcessEntry32W>() as u32;
            let mut ok = Process32FirstW(snap, &mut e);
            while ok != 0 {
                let len = e.szExeFile.iter().position(|c| *c == 0).unwrap_or(e.szExeFile.len());
                out.push((e.th32ProcessID, e.th32ParentProcessID, e.szExeFile[..len].to_vec()));
                ok = Process32NextW(snap, &mut e);
            }
            CloseHandle(snap);
        }
        out
    }

    /// Every process descended from `root` (not `root` itself), children of already-exited parents included.
    pub(super) fn descendants(root: u32) -> Vec<Proc> {
        let all = snapshot();
        let mut parents: HashSet<u32> = HashSet::from([root]);
        let mut found: Vec<Proc> = Vec::new();
        loop {
            let before = found.len();
            for (pid, ppid, name) in &all {
                if *pid != root && parents.contains(ppid) && !parents.contains(pid) {
                    parents.insert(*pid);
                    found.push((*pid, name.clone()));
                }
            }
            if found.len() == before {
                return found;
            }
        }
    }

    pub(super) fn this_one(pid: u32) -> Vec<Proc> {
        snapshot().into_iter().filter(|(p, _, _)| *p == pid).map(|(p, _, n)| (p, n)).collect()
    }

    /// Ends each listed process that is still the same program.
    pub(super) fn terminate(list: &[Proc]) {
        let me = std::process::id();
        let alive: HashSet<Proc> = snapshot().into_iter().map(|(p, _, n)| (p, n)).collect();
        let mut done = HashSet::new();
        for p in list {
            if p.0 == me || !alive.contains(p) || !done.insert(p.0) {
                continue;
            }
            unsafe {
                let h = OpenProcess(PROCESS_TERMINATE, 0, p.0);
                if h != 0 {
                    TerminateProcess(h, 1);
                    CloseHandle(h);
                }
            }
        }
    }

    #[cfg(test)]
    mod tests {
        use super::*;
        use std::process::{Command, Stdio};

        // A stand-in sidecar (cmd) starts a long child (ping), exits, and the child is still found and ended.
        #[test]
        fn a_tree_is_found_and_ended_even_after_its_root_exits() {
            let mut root = Command::new("cmd").args(["/c", "ping -n 30 127.0.0.1 >nul"]).stdin(Stdio::null()).spawn().unwrap();
            let pid = root.id();
            let mut kids = Vec::new();
            for _ in 0..50 {
                kids = descendants(pid);
                if !kids.is_empty() {
                    break;
                }
                std::thread::sleep(std::time::Duration::from_millis(100));
            }
            assert!(!kids.is_empty(), "the ping under cmd is found");
            let mut all = kids.clone();
            all.extend(this_one(pid));
            terminate(&all);
            let _ = root.wait();
            std::thread::sleep(std::time::Duration::from_millis(300));
            let left: HashSet<u32> = snapshot().into_iter().map(|(p, _, _)| p).collect();
            assert!(kids.iter().all(|(p, _)| !left.contains(p)), "nothing of the tree is left");
        }
    }
}

// macOS: the sidecar leads its own process group, so if it's killed outright (force quit, out of memory) the Claude
// Code it started goes too; on any normal exit Node ends it itself. Not Linux: apps opened there with xdg-open or gio
// can land in the group, and must outlive a sidecar crash.
#[cfg(target_os = "macos")]
fn own_group(cmd: &mut Command) {
    std::os::unix::process::CommandExt::process_group(cmd, 0);
}
#[cfg(not(target_os = "macos"))]
fn own_group(_: &mut Command) {}

fn end_orphans(pid: u32, status: Option<std::process::ExitStatus>) {
    #[cfg(target_os = "macos")]
    if status.and_then(|s| std::os::unix::process::ExitStatusExt::signal(&s)).is_some() {
        let _ = Command::new("/bin/kill").args(["-TERM", "--", &format!("-{pid}")]).stdin(Stdio::null()).stdout(Stdio::null()).stderr(Stdio::null()).status();
    }
    #[cfg(not(target_os = "macos"))]
    let _ = (pid, status);
}

#[cfg(all(test, target_os = "macos"))]
mod tests {
    use super::*;

    // A stand-in sidecar starts a long child (like Claude Code), then is killed outright: the child must not outlive it.
    #[test]
    fn a_sidecar_killed_outright_takes_its_children_with_it() {
        let mut cmd = Command::new("sh");
        cmd.args(["-c", "sleep 60 & echo $!; kill -KILL $$"]).stdout(Stdio::piped());
        own_group(&mut cmd);
        let mut child = cmd.spawn().unwrap();
        let mut line = String::new();
        BufReader::new(child.stdout.take().unwrap()).read_line(&mut line).unwrap();
        let orphan: u32 = line.trim().parse().unwrap();
        end_orphans(child.id(), child.wait().ok());
        let alive = || Command::new("/bin/kill").args(["-0", &orphan.to_string()]).stderr(Stdio::null()).status().unwrap().success();
        let end = Instant::now() + Duration::from_secs(3);
        while alive() && Instant::now() < end {
            thread::sleep(Duration::from_millis(50));
        }
        assert!(!alive(), "the sidecar's child was left running");
    }

    #[test]
    fn a_normal_exit_leaves_the_group_alone() {
        let mut cmd = Command::new("sh");
        cmd.args(["-c", "sleep 60 & echo $!"]).stdout(Stdio::piped());
        own_group(&mut cmd);
        let mut child = cmd.spawn().unwrap();
        let mut line = String::new();
        BufReader::new(child.stdout.take().unwrap()).read_line(&mut line).unwrap();
        let kid = line.trim().to_string();
        end_orphans(child.id(), child.wait().ok());
        let alive = Command::new("/bin/kill").args(["-0", &kid]).status().unwrap().success();
        let _ = Command::new("/bin/kill").args(["-KILL", &kid]).status();
        assert!(alive, "only a sidecar killed by a signal has its group ended");
    }
}
