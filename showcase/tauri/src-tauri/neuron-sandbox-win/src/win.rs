// The Win32 side of griffin-neuron-sandbox (see main.rs for the commands and the boundary they build).
use std::ffi::c_void;
use std::io::Write;
use std::mem::{size_of, zeroed};
use std::ptr::{null, null_mut};

use windows_sys::Win32::Foundation::{
    CloseHandle, DuplicateHandle, GetLastError, LocalFree, DUPLICATE_SAME_ACCESS, GENERIC_ALL, HANDLE, INVALID_HANDLE_VALUE, WAIT_OBJECT_0,
};
use windows_sys::Win32::Security::Authorization::{
    ConvertSidToStringSidW, GetNamedSecurityInfoW, SetEntriesInAclW, SetNamedSecurityInfoW, EXPLICIT_ACCESS_W, GRANT_ACCESS, REVOKE_ACCESS,
    SET_ACCESS, SE_FILE_OBJECT, TRUSTEE_IS_SID, TRUSTEE_W,
};
use windows_sys::Win32::Security::Isolation::{CreateAppContainerProfile, DeleteAppContainerProfile, DeriveAppContainerSidFromAppContainerName};
use windows_sys::Win32::Security::{
    FreeSid, GetTokenInformation, TokenUser, ACL, DACL_SECURITY_INFORMATION, NO_INHERITANCE, PROTECTED_DACL_SECURITY_INFORMATION, PSECURITY_DESCRIPTOR,
    PSID, SECURITY_CAPABILITIES, SUB_CONTAINERS_AND_OBJECTS_INHERIT, TOKEN_QUERY, TOKEN_USER,
};
use windows_sys::Win32::Storage::FileSystem::{DELETE, FILE_GENERIC_EXECUTE, FILE_GENERIC_READ, FILE_GENERIC_WRITE};
use windows_sys::Win32::System::Console::{GetStdHandle, STD_ERROR_HANDLE, STD_INPUT_HANDLE, STD_OUTPUT_HANDLE};
use windows_sys::Win32::System::JobObjects::{
    AssignProcessToJobObject, CreateJobObjectW, JobObjectBasicUIRestrictions, JobObjectExtendedLimitInformation, SetInformationJobObject,
    TerminateJobObject, JOBOBJECT_BASIC_UI_RESTRICTIONS, JOBOBJECT_EXTENDED_LIMIT_INFORMATION, JOB_OBJECT_LIMIT_ACTIVE_PROCESS,
    JOB_OBJECT_LIMIT_DIE_ON_UNHANDLED_EXCEPTION, JOB_OBJECT_LIMIT_JOB_MEMORY, JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE, JOB_OBJECT_LIMIT_PROCESS_MEMORY,
    JOB_OBJECT_UILIMIT_DESKTOP, JOB_OBJECT_UILIMIT_DISPLAYSETTINGS, JOB_OBJECT_UILIMIT_EXITWINDOWS, JOB_OBJECT_UILIMIT_GLOBALATOMS,
    JOB_OBJECT_UILIMIT_HANDLES, JOB_OBJECT_UILIMIT_READCLIPBOARD, JOB_OBJECT_UILIMIT_SYSTEMPARAMETERS, JOB_OBJECT_UILIMIT_WRITECLIPBOARD,
};
use windows_sys::Win32::System::Threading::{
    CreateProcessW, DeleteProcThreadAttributeList, GetCurrentProcess, GetExitCodeProcess, InitializeProcThreadAttributeList, OpenProcess,
    OpenProcessToken, ResumeThread, TerminateProcess, UpdateProcThreadAttribute, WaitForMultipleObjects, CREATE_NO_WINDOW, CREATE_SUSPENDED,
    CREATE_UNICODE_ENVIRONMENT, EXTENDED_STARTUPINFO_PRESENT, INFINITE, LPPROC_THREAD_ATTRIBUTE_LIST, PROCESS_INFORMATION,
    PROCESS_SYNCHRONIZE, PROC_THREAD_ATTRIBUTE_HANDLE_LIST,
    PROC_THREAD_ATTRIBUTE_SECURITY_CAPABILITIES, STARTF_USESTDHANDLES, STARTUPINFOEXW, STARTUPINFOW,
};

const E_ALREADY_EXISTS: i32 = 0x800700B7u32 as i32;
const DEFAULT_MEMORY_MB: usize = 512;

type Res<T> = Result<T, String>;

fn wide(s: &str) -> Vec<u16> {
    s.encode_utf16().chain(Some(0)).collect()
}
fn last_error(what: &str) -> String {
    format!("{what} failed ({})", unsafe { GetLastError() })
}
fn json_str(s: &str) -> String {
    let mut out = String::from("\"");
    for c in s.chars() {
        match c {
            '"' => out.push_str("\\\""),
            '\\' => out.push_str("\\\\"),
            c if (c as u32) < 0x20 => out.push_str(&format!("\\u{:04x}", c as u32)),
            c => out.push(c),
        }
    }
    out.push('"');
    out
}
fn say(line: &str) {
    let mut out = std::io::stdout().lock();
    let _ = out.write_all(line.as_bytes());
    let _ = out.write_all(b"\n");
    let _ = out.flush();
}
fn fail(error: &str) -> i32 {
    say(&format!("{{\"ok\":false,\"error\":{}}}", json_str(error)));
    2
}

/// `--key value` options (repeatable) and, after `--`, the command to run.
struct Args {
    opts: Vec<(String, String)>,
    command: Vec<String>,
}
impl Args {
    fn parse(args: &[String]) -> Res<Args> {
        let mut opts = Vec::new();
        let mut i = 0;
        while i < args.len() {
            if args[i] == "--" {
                return Ok(Args { opts, command: args[i + 1..].to_vec() });
            }
            let key = args[i].strip_prefix("--").ok_or_else(|| format!("unexpected argument {}", args[i]))?;
            let value = args.get(i + 1).ok_or_else(|| format!("--{key} needs a value"))?;
            opts.push((key.to_string(), value.clone()));
            i += 2;
        }
        Ok(Args { opts, command: Vec::new() })
    }
    fn one(&self, key: &str) -> Res<&str> {
        self.opts.iter().find(|(k, _)| k == key).map(|(_, v)| v.as_str()).ok_or_else(|| format!("--{key} is required"))
    }
    fn all(&self, key: &str) -> Vec<&str> {
        self.opts.iter().filter(|(k, _)| k == key).map(|(_, v)| v.as_str()).collect()
    }
}

/// Profile names are made by the Core; keep them to the characters it uses so nothing odd reaches the registry.
fn profile_name(args: &Args) -> Res<&str> {
    let name = args.one("name")?;
    if name.is_empty() || name.len() > 64 || !name.chars().all(|c| c.is_ascii_alphanumeric() || c == '-' || c == '.') {
        return Err("bad profile name".into());
    }
    Ok(name)
}

/// A SID allocated by userenv (CreateAppContainerProfile / DeriveAppContainerSidFromAppContainerName): freed with FreeSid.
struct ContainerSid(PSID);
impl Drop for ContainerSid {
    fn drop(&mut self) {
        if !self.0.is_null() {
            unsafe { FreeSid(self.0) };
        }
    }
}
fn derive_sid(name: &str) -> Res<ContainerSid> {
    let mut sid: PSID = null_mut();
    let hr = unsafe { DeriveAppContainerSidFromAppContainerName(wide(name).as_ptr(), &mut sid) };
    if hr != 0 {
        return Err(format!("DeriveAppContainerSidFromAppContainerName failed (0x{hr:08x})"));
    }
    Ok(ContainerSid(sid))
}
fn sid_string(sid: PSID) -> Res<String> {
    let mut p: *mut u16 = null_mut();
    if unsafe { ConvertSidToStringSidW(sid, &mut p) } == 0 {
        return Err(last_error("ConvertSidToStringSidW"));
    }
    let len = (0..).take_while(|&i| unsafe { *p.add(i) } != 0).count();
    let s = String::from_utf16_lossy(unsafe { std::slice::from_raw_parts(p, len) });
    unsafe { LocalFree(p as _) };
    Ok(s)
}

/// The current user's SID (the Core's), kept alive in its token-information buffer.
struct UserSid(Vec<u64>);
impl UserSid {
    fn current() -> Res<UserSid> {
        let mut token: HANDLE = null_mut();
        if unsafe { OpenProcessToken(GetCurrentProcess(), TOKEN_QUERY, &mut token) } == 0 {
            return Err(last_error("OpenProcessToken"));
        }
        let mut len = 0u32;
        unsafe { GetTokenInformation(token, TokenUser, null_mut(), 0, &mut len) };
        let mut buf = vec![0u64; (len as usize).div_ceil(8)];
        let ok = unsafe { GetTokenInformation(token, TokenUser, buf.as_mut_ptr() as *mut c_void, len, &mut len) };
        unsafe { CloseHandle(token) };
        if ok == 0 {
            return Err(last_error("GetTokenInformation"));
        }
        Ok(UserSid(buf))
    }
    fn sid(&self) -> PSID {
        unsafe { (*(self.0.as_ptr() as *const TOKEN_USER)).User.Sid }
    }
}

fn entry(sid: PSID, access: u32, mode: i32, inherit: u32) -> EXPLICIT_ACCESS_W {
    EXPLICIT_ACCESS_W {
        grfAccessPermissions: access,
        grfAccessMode: mode,
        grfInheritance: inherit,
        Trustee: TRUSTEE_W { TrusteeForm: TRUSTEE_IS_SID, ptstrName: sid as *mut u16, ..Default::default() },
    }
}

/// Builds a DACL from `entries` (on top of `old`, or from nothing) and writes it to `path` as a protected DACL, so
/// nothing is inherited from the parent folder. Existing children get the new inheritable entries.
fn write_dacl(path: &str, entries: &[EXPLICIT_ACCESS_W], old: *const ACL) -> Res<()> {
    let mut acl: *mut ACL = null_mut();
    let err = unsafe { SetEntriesInAclW(entries.len() as u32, entries.as_ptr(), old, &mut acl) };
    if err != 0 {
        return Err(format!("SetEntriesInAclW failed ({err})"));
    }
    let err = unsafe {
        SetNamedSecurityInfoW(
            wide(path).as_ptr(),
            SE_FILE_OBJECT,
            DACL_SECURITY_INFORMATION | PROTECTED_DACL_SECURITY_INFORMATION,
            null_mut(),
            null_mut(),
            acl,
            null(),
        )
    };
    unsafe { LocalFree(acl as _) };
    if err != 0 {
        return Err(format!("SetNamedSecurityInfoW({path}) failed ({err})"));
    }
    Ok(())
}

/// Adds (or removes) one entry for `sid` on `path`, keeping its other entries and keeping it protected.
fn edit_dacl(path: &str, e: EXPLICIT_ACCESS_W) -> Res<()> {
    let mut old: *mut ACL = null_mut();
    let mut sd: PSECURITY_DESCRIPTOR = null_mut();
    let err = unsafe {
        GetNamedSecurityInfoW(wide(path).as_ptr(), SE_FILE_OBJECT, DACL_SECURITY_INFORMATION, null_mut(), null_mut(), &mut old, null_mut(), &mut sd)
    };
    if err != 0 {
        return Err(format!("GetNamedSecurityInfoW({path}) failed ({err})"));
    }
    let result = write_dacl(path, &[e], old);
    unsafe { LocalFree(sd as _) };
    result
}

const READ_EXECUTE: u32 = FILE_GENERIC_READ | FILE_GENERIC_EXECUTE;
const READ_WRITE: u32 = FILE_GENERIC_READ | FILE_GENERIC_WRITE | FILE_GENERIC_EXECUTE | DELETE;

fn prepare(args: &Args) -> Res<String> {
    let name = profile_name(args)?;
    let workspace = args.one("workspace")?;
    let mut raw: PSID = null_mut();
    let w = wide(name);
    let desc = wide("Griffin Neuron worker sandbox (disposable, no capabilities)");
    // No capabilities at all: the capability list is empty.
    let hr = unsafe { CreateAppContainerProfile(w.as_ptr(), w.as_ptr(), desc.as_ptr(), null(), 0, &mut raw) };
    if hr == E_ALREADY_EXISTS {
        return Err("profile_exists".into()); // names are per run: an existing one is not ours to reuse
    }
    if hr != 0 {
        return Err(format!("CreateAppContainerProfile failed (0x{hr:08x})"));
    }
    let sid = ContainerSid(raw);
    let setup = || -> Res<String> {
        let user = UserSid::current()?;
        write_dacl(
            workspace,
            &[
                entry(user.sid(), GENERIC_ALL, SET_ACCESS, SUB_CONTAINERS_AND_OBJECTS_INHERIT),
                entry(sid.0, READ_WRITE, SET_ACCESS, SUB_CONTAINERS_AND_OBJECTS_INHERIT),
            ],
            null(),
        )?;
        for dir in args.all("grant-rx") {
            edit_dacl(dir, entry(sid.0, READ_EXECUTE, GRANT_ACCESS, SUB_CONTAINERS_AND_OBJECTS_INHERIT))?;
        }
        sid_string(sid.0)
    };
    match setup() {
        Ok(s) => Ok(format!("{{\"ok\":true,\"sid\":{}}}", json_str(&s))),
        Err(e) => {
            for dir in args.all("grant-rx") {
                let _ = edit_dacl(dir, entry(sid.0, 0, REVOKE_ACCESS, NO_INHERITANCE));
            }
            unsafe { DeleteAppContainerProfile(w.as_ptr()) };
            Err(e)
        }
    }
}

/// Gives <dir> a protected DACL naming only the current user (the Core): nothing inherited from the folder it sits in,
/// so no other user, package or sandbox on the machine can change what's in it.
fn own(args: &Args) -> Res<String> {
    let dir = args.one("dir")?;
    let user = UserSid::current()?;
    write_dacl(dir, &[entry(user.sid(), GENERIC_ALL, SET_ACCESS, SUB_CONTAINERS_AND_OBJECTS_INHERIT)], null())?;
    Ok("{\"ok\":true}".into())
}

fn cleanup(args: &Args) -> Res<String> {
    let name = profile_name(args)?;
    let sid = derive_sid(name)?; // the SID is derived from the name, so this works whether or not the profile is left
    let mut problems = Vec::new();
    for dir in args.all("revoke") {
        if let Err(e) = edit_dacl(dir, entry(sid.0, 0, REVOKE_ACCESS, NO_INHERITANCE)) {
            problems.push(e);
        }
    }
    let hr = unsafe { DeleteAppContainerProfile(wide(name).as_ptr()) };
    if hr != 0 && hr != 0x80070490u32 as i32 && hr != 0x80070002u32 as i32 {
        problems.push(format!("DeleteAppContainerProfile failed (0x{hr:08x})"));
    }
    if problems.is_empty() {
        Ok("{\"ok\":true}".into())
    } else {
        Err(problems.join("; "))
    }
}

/// One argument quoted the way the MSVC runtime (and Node) splits a command line.
fn quote(arg: &str) -> String {
    if !arg.is_empty() && !arg.contains([' ', '\t', '\n', '\x0b', '"']) {
        return arg.to_string();
    }
    let mut out = String::from("\"");
    let mut backslashes = 0;
    for c in arg.chars() {
        match c {
            '\\' => backslashes += 1,
            '"' => {
                out.push_str(&"\\".repeat(backslashes * 2 + 1));
                out.push('"');
                backslashes = 0;
            }
            c => {
                out.push_str(&"\\".repeat(backslashes));
                out.push(c);
                backslashes = 0;
            }
        }
    }
    out.push_str(&"\\".repeat(backslashes * 2));
    out.push('"');
    out
}

struct Owned(HANDLE);
impl Drop for Owned {
    fn drop(&mut self) {
        if !self.0.is_null() && self.0 != INVALID_HANDLE_VALUE {
            unsafe { CloseHandle(self.0) };
        }
    }
}

fn inheritable(std: u32) -> Res<Owned> {
    let h = unsafe { GetStdHandle(std) };
    if h.is_null() || h == INVALID_HANDLE_VALUE {
        return Err("the launcher needs stdin, stdout and stderr".into());
    }
    let mut dup: HANDLE = null_mut();
    if unsafe { DuplicateHandle(GetCurrentProcess(), h, GetCurrentProcess(), &mut dup, 0, 1, DUPLICATE_SAME_ACCESS) } == 0 {
        return Err(last_error("DuplicateHandle"));
    }
    Ok(Owned(dup))
}

fn new_job(memory: usize) -> Res<Owned> {
    let job = Owned(unsafe { CreateJobObjectW(null(), null()) }); // unnamed: nothing else can open it
    if job.0.is_null() {
        return Err(last_error("CreateJobObjectW"));
    }
    let mut limits: JOBOBJECT_EXTENDED_LIMIT_INFORMATION = unsafe { zeroed() };
    limits.BasicLimitInformation.LimitFlags = JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE
        | JOB_OBJECT_LIMIT_ACTIVE_PROCESS
        | JOB_OBJECT_LIMIT_PROCESS_MEMORY
        | JOB_OBJECT_LIMIT_JOB_MEMORY
        | JOB_OBJECT_LIMIT_DIE_ON_UNHANDLED_EXCEPTION;
    limits.BasicLimitInformation.ActiveProcessLimit = 1;
    limits.ProcessMemoryLimit = memory;
    limits.JobMemoryLimit = memory;
    let ok = unsafe {
        SetInformationJobObject(job.0, JobObjectExtendedLimitInformation, &limits as *const _ as *const c_void, size_of::<JOBOBJECT_EXTENDED_LIMIT_INFORMATION>() as u32)
    };
    if ok == 0 {
        return Err(last_error("SetInformationJobObject(limits)"));
    }
    let ui = JOBOBJECT_BASIC_UI_RESTRICTIONS {
        UIRestrictionsClass: JOB_OBJECT_UILIMIT_HANDLES
            | JOB_OBJECT_UILIMIT_READCLIPBOARD
            | JOB_OBJECT_UILIMIT_WRITECLIPBOARD
            | JOB_OBJECT_UILIMIT_SYSTEMPARAMETERS
            | JOB_OBJECT_UILIMIT_DISPLAYSETTINGS
            | JOB_OBJECT_UILIMIT_GLOBALATOMS
            | JOB_OBJECT_UILIMIT_DESKTOP
            | JOB_OBJECT_UILIMIT_EXITWINDOWS,
    };
    let ok = unsafe {
        SetInformationJobObject(job.0, JobObjectBasicUIRestrictions, &ui as *const _ as *const c_void, size_of::<JOBOBJECT_BASIC_UI_RESTRICTIONS>() as u32)
    };
    if ok == 0 {
        return Err(last_error("SetInformationJobObject(ui)"));
    }
    Ok(job)
}

/// Starts the worker suspended in the AppContainer and the job. Returns (job, process) with the worker still suspended
/// behind `thread`.
fn spawn(args: &Args) -> Res<(Owned, Owned, Owned, u32, String)> {
    let name = profile_name(args)?;
    let workspace = args.one("workspace")?;
    let memory = match args.all("memory-mb").first() {
        Some(v) => v.parse::<usize>().map_err(|_| "bad --memory-mb")?.clamp(64, 4096),
        None => DEFAULT_MEMORY_MB,
    } << 20;
    let exe = args.command.first().ok_or("nothing to run after --")?;
    let sid = derive_sid(name)?;
    let sid_text = sid_string(sid.0)?;
    let job = new_job(memory)?;
    let stdio = [inheritable(STD_INPUT_HANDLE)?, inheritable(STD_OUTPUT_HANDLE)?, inheritable(STD_ERROR_HANDLE)?];
    let handles: Vec<HANDLE> = stdio.iter().map(|h| h.0).collect();

    let mut caps = SECURITY_CAPABILITIES { AppContainerSid: sid.0, Capabilities: null_mut(), CapabilityCount: 0, Reserved: 0 };
    let mut size = 0usize;
    unsafe { InitializeProcThreadAttributeList(null_mut(), 2, 0, &mut size) };
    let mut attr_buf = vec![0u64; size.div_ceil(8)];
    let attrs = attr_buf.as_mut_ptr() as LPPROC_THREAD_ATTRIBUTE_LIST;
    if unsafe { InitializeProcThreadAttributeList(attrs, 2, 0, &mut size) } == 0 {
        return Err(last_error("InitializeProcThreadAttributeList"));
    }
    let update = |attr: u32, value: *const c_void, len: usize, what: &str| -> Res<()> {
        if unsafe { UpdateProcThreadAttribute(attrs, 0, attr as usize, value, len, null_mut(), null()) } == 0 {
            return Err(last_error(what));
        }
        Ok(())
    };
    let result = (|| {
        update(PROC_THREAD_ATTRIBUTE_SECURITY_CAPABILITIES, &mut caps as *mut _ as *const c_void, size_of::<SECURITY_CAPABILITIES>(), "security capabilities")?;
        update(PROC_THREAD_ATTRIBUTE_HANDLE_LIST, handles.as_ptr() as *const c_void, handles.len() * size_of::<HANDLE>(), "handle list")?;

        let mut si: STARTUPINFOEXW = unsafe { zeroed() };
        si.StartupInfo.cb = size_of::<STARTUPINFOEXW>() as u32;
        si.StartupInfo.dwFlags = STARTF_USESTDHANDLES;
        si.StartupInfo.hStdInput = handles[0];
        si.StartupInfo.hStdOutput = handles[1];
        si.StartupInfo.hStdError = handles[2];
        si.lpAttributeList = attrs;
        let mut cmd: Vec<u16> = wide(&args.command.iter().map(|a| quote(a)).collect::<Vec<_>>().join(" "));
        // The worker's whole environment is the --env pairs the Core passes: nothing of this launcher's is inherited.
        let mut env: Vec<u16> = Vec::new();
        for pair in args.all("env") {
            env.extend(pair.encode_utf16());
            env.push(0);
        }
        env.extend([0, 0]);
        let mut pi: PROCESS_INFORMATION = unsafe { zeroed() };
        let ok = unsafe {
            CreateProcessW(
                wide(exe).as_ptr(),
                cmd.as_mut_ptr(),
                null(),
                null(),
                1, // only the three handles in the list are inherited
                EXTENDED_STARTUPINFO_PRESENT | CREATE_SUSPENDED | CREATE_NO_WINDOW | CREATE_UNICODE_ENVIRONMENT,
                env.as_ptr() as *const c_void,
                wide(workspace).as_ptr(),
                &si as *const STARTUPINFOEXW as *const STARTUPINFOW,
                &mut pi,
            )
        };
        if ok == 0 {
            return Err(last_error("CreateProcessW"));
        }
        let process = Owned(pi.hProcess);
        let thread = Owned(pi.hThread);
        if unsafe { AssignProcessToJobObject(job.0, process.0) } == 0 {
            let e = last_error("AssignProcessToJobObject");
            unsafe { TerminateProcess(process.0, 1) };
            return Err(e);
        }
        Ok((process, thread, pi.dwProcessId))
    })();
    unsafe { DeleteProcThreadAttributeList(attrs) };
    drop(stdio); // the worker has its own copies now
    let (process, thread, pid) = result?;
    Ok((job, process, thread, pid, sid_text))
}

fn run(args: &Args) -> i32 {
    let parent_pid: u32 = match args.one("parent").map(|p| p.parse()) {
        Ok(Ok(p)) => p,
        _ => return fail("--parent <pid> is required"),
    };
    // Opened before the worker starts, so a Core that is already gone is noticed rather than missed.
    let parent = Owned(unsafe { OpenProcess(PROCESS_SYNCHRONIZE, 0, parent_pid) });
    if parent.0.is_null() {
        return fail(&last_error("OpenProcess(parent)"));
    }
    let (job, process, thread, pid, sid) = match spawn(args) {
        Ok(v) => v,
        Err(e) => return fail(&e),
    };
    say(&format!("{{\"ok\":true,\"pid\":{pid},\"sid\":{}}}", json_str(&sid)));
    unsafe { ResumeThread(thread.0) };
    drop(thread);
    let waits = [process.0, parent.0];
    let which = unsafe { WaitForMultipleObjects(2, waits.as_ptr(), 0, INFINITE) };
    if which != WAIT_OBJECT_0 {
        unsafe { TerminateJobObject(job.0, 3) }; // the Core is gone (or the wait failed): nothing may outlive it
        return 3;
    }
    let mut code = 1u32;
    unsafe { GetExitCodeProcess(process.0, &mut code) };
    unsafe { TerminateJobObject(job.0, 1) };
    code as i32
}

pub fn main(argv: &[String]) -> i32 {
    let Some(command) = argv.first() else { return fail("usage: own | prepare | run | cleanup") };
    let args = match Args::parse(&argv[1..]) {
        Ok(a) => a,
        Err(e) => return fail(&e),
    };
    match command.as_str() {
        "prepare" => match prepare(&args) {
            Ok(line) => { say(&line); 0 }
            Err(e) => fail(&e),
        },
        "own" => match own(&args) {
            Ok(line) => { say(&line); 0 }
            Err(e) => fail(&e),
        },
        "cleanup" => match cleanup(&args) {
            Ok(line) => { say(&line); 0 }
            Err(e) => fail(&e),
        },
        "run" => run(&args),
        _ => fail("usage: own | prepare | run | cleanup"),
    }
}

#[cfg(test)]
mod tests {
    use super::quote;
    #[test]
    fn quoting_matches_the_msvc_rules() {
        assert_eq!(quote("plain"), "plain");
        assert_eq!(quote(""), "\"\"");
        assert_eq!(quote("C:\\Program Files\\x"), "\"C:\\Program Files\\x\"");
        assert_eq!(quote("a\"b"), "\"a\\\"b\"");
        assert_eq!(quote("dir with space\\"), "\"dir with space\\\\\"");
        assert_eq!(quote("--allow-fs-read=C:\\a b\\c.mjs"), "\"--allow-fs-read=C:\\a b\\c.mjs\"");
    }
}
