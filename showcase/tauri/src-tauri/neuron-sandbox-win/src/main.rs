// OS sandbox launcher for Griffin's Neuron workers on Windows. The Neuron Core (sidecar/neuron-sandbox.mjs) runs it on
// the host side of the boundary; it is never inside the sandbox itself. Four commands, one JSON line each:
//
//   griffin-neuron-sandbox own --dir <dir>
//       Gives <dir> (the Core's copy of the Node runtime) a protected DACL naming only the current user.
//
//   griffin-neuron-sandbox prepare --name <profile> --workspace <dir> [--grant-rx <dir>]...
//       Creates a fresh AppContainer profile with NO capabilities (no internetClient, internetClientServer or
//       privateNetworkClientServer), then gives <dir> a protected DACL that names only the current user (the Core)
//       and that AppContainer's SID: nothing inherited, no Administrators, no SYSTEM, no other package. Each
//       --grant-rx directory (the Core's copy of the Node runtime) gets one read+execute entry for that SID only.
//       Prints {"ok":true,"sid":"S-1-15-2-..."}.
//
//   griffin-neuron-sandbox run --name <profile> --workspace <dir> --parent <pid> [--memory-mb <n>]
//                              [--env NAME=VALUE]... -- <exe> [args]...
//       Starts <exe> in that AppContainer (lowbox token: its own SID, no capabilities, so no network at all,
//       loopback included, and no access to files whose DACL doesn't name it or ALL APPLICATION PACKAGES), inside a
//       new Job Object with KILL_ON_JOB_CLOSE, an active-process limit of 1 (so it can't start any other process),
//       a memory limit and every UI restriction. It inherits exactly three handles, this launcher's stdin, stdout
//       and stderr (the Core's pipes, which are the broker channel), and its whole environment is the --env pairs
//       (Windows then points LOCALAPPDATA, TEMP and TMP at the package's own folder under LOCALAPPDATA). The first
//       stdout line is this launcher's header, {"ok":true,"pid":<worker pid>,"sid":"..."}, written while the worker
//       is still suspended, so nothing the worker writes can come before it. This launcher then holds the only
//       handle to the job: when it ends for any reason (the worker exits, the Core kills it, or the Core process
//       <pid> dies) the job is closed and the kernel kills everything in it. The Core's emergency stop is
//       TerminateProcess on this launcher; it never needs the worker's help.
//       (PROC_THREAD_ATTRIBUTE_CHILD_PROCESS_POLICY isn't used: Node fails its DLL initialisation under it.)
//
//   griffin-neuron-sandbox cleanup --name <profile> [--revoke <dir>]...
//       Removes that SID's entry from each --revoke directory and deletes the AppContainer profile.
//       Prints {"ok":true}.
//
// Exit codes: run exits with the worker's exit code (3 if the Core process died first); 2 for a usage or setup error.
#[cfg(windows)]
mod win;

fn main() {
    let args: Vec<String> = std::env::args().skip(1).collect();
    #[cfg(windows)]
    std::process::exit(win::main(&args));
    #[cfg(not(windows))]
    {
        let _ = args;
        println!("{{\"ok\":false,\"error\":\"windows_only\"}}");
        std::process::exit(2);
    }
}
