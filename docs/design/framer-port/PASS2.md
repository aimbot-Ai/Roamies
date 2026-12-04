# PASS 2 (N7.1) — Speaker artwork from the Framer draft + clean app exit

You are a senior engineer continuing PM-25 in the existing Griffin Windows app (repo root `C:\Users\amanu\G.R.I.F.F.I.N`, branch `griffin-phase-1`, Tauri app in `showcase/tauri`, UI in `showcase/griffin`). Pass 1 (commits c4f0c30 and e77ed75, report in `docs/design/framer-port/REPORT.md`) ported the Framer draft. Mike reviewed it and found two problems. Fix exactly these two, keep everything else from pass 1.

Read `docs/design/framer-port/BRIEF.md` too: its N6 hard rules still apply (repeated below).

## Issue 1 — Speaker icon is wrong in all three places

**What Mike sees:** a generic flat blue sun/asterisk (a circle with 8 rays). Pass 1 kept the app's old Speaker icon by mistake. The brief said "leave Speaker icons alone", but that referred to Speaker artwork in the draft, and the draft's Speaker artwork is different.

**What it must be:** the draft's Speaker artwork — a blue, branching neuron figure (dark body, glowing blue forked dendrites, three-armed star shape). The real image is already extracted for you:

- `docs/design/framer-port/assets/speaker.webp` — taken from the draft's `SpeakerChatReference` code file (`artwork.Speaker`, an embedded `data:image/webp;base64,...`). It is a **static** WebP, 88 × 73 px, RGBA with transparent background (alpha 0–255), 3.7 KB, one frame, not animated. View it before you use it.

**Where it appears in the app (replace all of them, and search for any others):**
1. Left sidebar roster row: "Speaker / Pinned · permanent".
2. Centre header pill when Speaker is selected (the Workplace header).
3. Right inspector: the big avatar above the name "Speaker" with the pencil.
4. Check also: Group Chat sender avatars for Speaker messages, any Virtual Monitor/Collective/roster spot that shows Speaker, and any other Speaker glyph in `showcase/griffin/` (index.html, home/workforce.js, workforce.css, home.css, monitor.js). Grep for the old sun/asterisk SVG or emoji and for "speaker".

**How:**
- Copy the file into the app's assets as `showcase/griffin/assets/neurons/speaker.webp` (beside `worker-loop.webp` and `browser-loop.webp`) and reference it relatively like those are. Make sure `build.sh` bundles it (check how the other neuron assets are bundled; the file must be in the built app).
- Render with `object-fit: contain`, the transparent background kept (no extra circle/box behind it unless the draft has one: see `docs/design/framer-port/screenshots/workforce-desktop.jpg` and `workforce-speaker-chat.jpg`). Because the source is only 88 × 73, scale it sensibly: sharp at the small sizes (roster/header), and for the big inspector avatar do not upscale far past what looks acceptable on the dark background; match the size in the draft screenshots. Set sensible `alt="Speaker"` / `aria-hidden` on decorative copies. Use `image-rendering` defaults (smooth).
- Use a single shared constant/CSS class for the Speaker image so there is one place to change.
- Do NOT touch the Griffin logo, the navigation icons, or the Worker/Browser loops from pass 1. Do NOT touch `src-tauri/icons`.
- Remove the old sun/asterisk Speaker markup and CSS when nothing else uses it.

## Issue 2 — Griffin won't exit

**What Mike sees:** after closing Griffin, `Griffin.exe` and `roamies-node.exe` (the Node sidecar) stay running in Task Manager and he has to force-kill them.

**Required behavior:** closing the main window (X button, Alt+F4), and any Quit action (tray menu quit, Quit in the app), must fully end the app: the Tauri process, the sidecar `roamies-node.exe`, and every child process they spawned (voice helper, host/overlay helpers, any `node` or tool children, permission guide, etc.). Nothing may be left running, and it must happen within about 5 seconds of closing. Emergency stop must keep working.

**Investigate first:** read `showcase/tauri/src-tauri/src/main.rs` (window events, `RunEvent`, `HOST_CHILD`, `Voice`, `PermGuide`, `Sidecar` state, tray handling), `sidecar.rs` (`spawn_sidecar`, the `QUITTING` flag, how the sidecar is killed), `fullscreen.rs`, the sidecar's own shutdown path (`showcase/tauri/sidecar/`: how it handles stdin close / `quit` messages, tray ownership, open servers/timers/child processes keeping Node alive) and the pass-1 UI code (anything new that could hold the app open: the Virtual Monitor, a hidden/minimized window, `prevent_close`, or a close handler that now hides instead of exiting). The Virtual Monitor's X **minimizes the monitor** — that is intended and separate; do not change it, but make sure it does not make the *main window close* hide-instead-of-exit, and that no hidden/minimized monitor window keeps the process alive after the main window closes.

**Find the actual root cause** (e.g. close request intercepted → window hidden to tray with the sidecar still alive; sidecar not told to quit; Node not exiting because of a live child/timer/server; kill only terminating the direct child and not the tree; a second window label that stays open; `QUITTING` never set). Fix it properly:
- On main window close and on quit: set the quitting flag, tell the sidecar to quit, terminate the sidecar and all children as a tree (on Windows use a Job Object with `KILL_ON_JOB_CLOSE` assigned to the sidecar and helper children, or `taskkill /T /F /PID` as a fallback after a short grace period), then `app.exit(0)`. Use only crates already in `Cargo.lock`/`Cargo.toml` — if the Job Object route needs the `windows`/`windows-sys` crate and it is already a dependency, use it; otherwise use `taskkill /T`. **No new npm packages; avoid adding new Cargo dependencies.**
- Also make the sidecar exit by itself if its stdin (the Tauri parent pipe) closes, so a crashed/killed Griffin.exe never leaves `roamies-node.exe` behind. Check whether that already exists.
- Keep a hard watchdog: if the sidecar hasn't exited ~3 s after the quit request, kill the tree.
- Don't weaken `safety.mjs`, the sandbox, or `emergencyStop`.

Add a small automated check if cheap (e.g. a sidecar test that the sidecar exits when stdin closes). Do not add flaky tests.

## Hard rules (unchanged from BRIEF.md / N6)
- No `git push`, merge, rebase, PRs, remote or global git config changes. Never `--no-verify`. Commit locally only.
- No new npm packages; no cloud or paid APIs.
- Do not modify `src-tauri/icons`, the AGPL-3.0 license or the "based on Roamies" attribution, the `~/Roamies/Data` location logic or its real contents, the bundle id `com.kenkai.roamies`, or `C:\Users\amanu\griffin-brain-preview\`.
- `test/qwen-live-validation.test.mjs` stays skipped.
- Keep safety (`safety.mjs`), sandbox, Core-only model calls, and `emergencyStop` intact.
- Keep everything else from pass 1: black chat area, bubble colours, Thinking Orb behaviour, Workforce layout, Virtual Monitor, Worker/Browser animated art, the brain spot on Home.
- PowerShell is 5.1 on this machine (no `&&`). Use Git Bash (`C:\Program Files\Git\bin\bash.exe`) for `build.sh` and the sidecar tests.

## Tests and verification (do all)
1. Sidecar tests: in `showcase/tauri/sidecar`, `unset ROAMIES_DATA_DIR && npm test`. All must pass (the qwen live test stays skipped).
2. Build: `showcase/tauri/build.sh exe` (run via Git Bash from the repo). Confirm `src-tauri/target/release/Griffin.exe` is rebuilt (fresh timestamp) and that the built UI contains `speaker.webp`.
3. Before launching, make sure no `Griffin.exe` / `roamies-node.exe` are running (do not kill unrelated processes; only those two names).
4. Launch the built `Griffin.exe`, confirm the window opens, then close the main window through its window (e.g. PowerShell `(Get-Process Griffin).CloseMainWindow()`), wait up to 10 s, and confirm **neither** `Griffin.exe` nor `roamies-node.exe` (nor other children) remain. Repeat once with the Workforce view and the Virtual Monitor open if you can drive it (Playwright over CDP is described in REPORT.md; leave nothing running). Kill leftovers afterwards.
5. If you can, screenshot the app at Workforce with Speaker selected and check the three Speaker spots now show the neuron artwork; save to `docs/design/framer-port/verify-pass2/` (small files only).
6. Update `docs/design/framer-port/REPORT.md` with a short "Pass 2" section (what changed, root cause of the exit bug, what was verified, what couldn't be).

## Finish
- Commit locally with the exact message: `N7.1: Speaker artwork from Framer + clean app exit`. (You may add a body.) Do not push.
- Write `C:\Users\amanu\griffin-pass2-final.txt`: the commit hash, files changed, the exit-bug root cause and fix, test results (counts), build result, whether the close test left zero processes, and anything unverified or still wrong. Be honest.
