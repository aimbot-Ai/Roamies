# PM-25 report — Framer desktop visuals ported into the Windows app

## Branch and commits (local only, nothing pushed)

- Branch: `griffin-phase-1` (was at `2b8480e` N6)
- `c4f0c30` — N7: Port finalized Framer desktop visuals (Home, Workforce, Virtual Monitor)
- The follow-up commit that adds this report (`git log -1 -- docs/design/framer-port/REPORT.md`)

No push, merge, rebase, publish, deploy or Framer publish. No new npm packages. `src-tauri/icons`, the Rust shell,
the sidecar, `safety.mjs`, the sandbox, the emergency stop, `test/qwen-live-validation.test.mjs`, the license and
attribution, the data-folder logic and bundle ids were not touched.

## Audit (what was there)

- Window entry: `src-tauri/src/main.rs` opens `griffin/index.html` in the `workspace` window (1280×800); `build.sh`
  copies `showcase/griffin` into `dist/`, which is embedded in `Griffin.exe`.
- Home: `showcase/griffin/index.html` + `home/home.js`, `home/home.css`; the brain is mounted by `home/home-brain.js`
  (`brain/brain.js`, all points, pulled-back camera).
- Real services: Home chats over `griffin_home_*` (`sidecar/griffin-home.mjs`, the one session store, Core/Ollama
  loopback model path, Stop); Workforce over `griffin_task_*` (`sidecar/griffin-task-bridge.mjs`: Neuron Core, Speaker,
  sandboxed evidence Neuron, `griffin_task_stop` = Core emergency stop); Settings via the `open_griffin_settings`
  command.
- Visual-only before this port: shortcuts, the computer pill, +, mic; Speaker/Workforce/Projects nav disabled.
- Old Worker / Browser Neuron artwork: **none existed** in the app (no roster, avatars, inspector or monitor before).

## What changed (files)

- `showcase/griffin/index.html` — new Home chrome and drawer markup; Workforce and Virtual Monitor mounts.
- `showcase/griffin/home/home.css` — draft tokens: black canvas, Liquid Glass (menu, search, VM pill, composer only),
  292px `#151515` drawer with blur(13px) + `rgba(0,0,0,.23)` dim and the draft's open/close timings (reduced-motion
  honoured), bubbles `#05acec`/`#032236`, Thinking Orb pill, reply actions, jump-to-latest, footer cluster.
- `showcase/griffin/home/home.js` — same sidecar requests as N6; new transcript rendering (bubbles, Orb only while
  `pending`, reply actions, emoji picker, follow-at-bottom), views (Home / Workforce), Monitor wiring, Settings.
- `showcase/griffin/home/workforce.js`, `workforce.css` — the Workplace shell.
- `showcase/griffin/home/workforce-feed.js` — real task-bridge feed (`griffin_task_state` / `griffin_task_event`) and
  `stop()` (`griffin_task_stop`).
- `showcase/griffin/home/monitor.js`, `monitor.css` — the Virtual Monitor.
- `showcase/griffin/assets/neurons/worker-loop.webp`, `browser-loop.webp` — the official loops (moved from
  `docs/design/framer-port/assets/`, bytes unchanged: 276×276, animated, alpha).
- `showcase/griffin/assets/monitor/desktop-worker.jpg` (880×507 at x325,y116) and `desktop-browser.jpg` (883×511 at
  x325,y115) — cropped from the draft's Virtual Monitor art exactly as the spec gives.
- `docs/griffin-windows-app.md` — Home section updated. `docs/design/framer-port/` — brief, spec, requirements,
  screenshots, this report.
- `home/home-brain.js` and `brain/` are unchanged.

## Wired and working (verified in the real Griffin.exe over WebView2 CDP, temp data dir)

- Home matches the draft layout: glass Menu + Search, centred G.R.I.F.F.I.N, glass Virtual Computer + More pill with
  the green dot, live brain loaded (`stage: ready`) in the empty centre, greeting, seven shortcuts, glass composer.
- Real message → Thinking Orb + "Thinking…" appeared in 33 ms and disappeared on the real reply (16.7 s from local
  Ollama, demo model). No timer anywhere. User bubble `rgb(5,172,236)`/white, Griffin `rgb(3,34,54)`/`rgb(169,223,255)`.
  Actions under the reply: Copy, Not helpful, Share, Read aloud, React (… → 👍 ❤️ 😂 😮 🙌 🔥).
- Failure path (harness): model error keeps the user's bubble, invents no reply, shows the error with Retry.
- Restart of `Griffin.exe` → New chat empty; the saved chat reopened from the drawer with exactly its 2 real messages.
- Window never scrolled (`scrollX/Y`, `documentElement.scrollTop`, `body.scrollTop` all 0 at every step); only the
  transcript, drawer list, roster, Workplace centre and inspector bodies scroll.
- Drawer: Search (local), collapse, Home, Workforce (works), Pinned, Chats, footer New / Virtual Monitor / Settings
  (opens Griffin settings) / account. Brain camera is untouched by the drawer (overlay only).
- Workforce: Speaker pinned and selected first on Group Chat; selecting Neuron 2 → header "Neuron 2", tab Personal;
  shell (rail, header, Activity / Terminal / Library) stays. Real task events populate Group Chat (named sender →
  @recipient), Personal (first-person) and Output (timestamped, request/result/handoff colours) — checked with injected
  bridge events in the harness; Stop appears only while a task runs and calls the Core's emergency stop.
- Neuron artwork: roster, Group Chat avatars, header pill, inspector, Virtual Monitor top-centre and minimized card
  all use the two bundled loops. Two captures 330 ms apart differ (animating); a corner pixel decodes to
  `rgba(0,0,0,0)` (alpha kept); no caption or background.
- Virtual Monitor opens from the Home pill, the drawer footer, the Workplace footer and the inspector computer row.
  Main Computer = dark Windows Store desktop, Browser Neuron 1/2 = silver Chrome desktop; switching resets to
  Watching. Full screen removes both sidebars; Esc → normal (sidebars back); X → minimized (monitor stays open);
  Restore → normal; Back returns to where it was opened. Take control shows "Control mode · Preview".
- Read aloud uses only `localService` voices (5 Microsoft local voices found).
- `npm test` (sidecar, `ROAMIES_DATA_DIR` unset): green. `./build.sh exe`: green (one pre-existing Rust `unused_mut`
  warning in `main.rs`, untouched).

## Still a labelled preview

- Workforce Group Chat with no task: the draft's sample conversation, titled "Research report · Sample conversation".
- Speaker command box (slash chips insert text; Send disabled, "Preview · Speaker commands aren't routed from here
  yet"), its + menu, Share (Workplace and Monitor), Speaker/Neuron Rules, Risk Profile (changes the view only: "the
  Core's access rules don't change here"), Personality / Voice / Language rows, Terminal ("Windows PowerShell ·
  Read-only · Sample"), "Main Computer · Asleep · Preview", Workplace footer New (disabled).
- Virtual Monitor: desktops, Connections rows ("Not connected · Preview", toggles inert), Add connection, Disconnect
  All, Disk space, Reset computer, Picture-in-Picture, Take control. Output shows real Workforce steps only for the
  shared Main Computer; Browser Neuron computers say "No live session connected".
- Projects, Connections, More (nav and the pill's …), composer + and mic, and the shortcuts except the Neuron one
  (opens Workforce) are "Coming soon".
- Thumbs-down and emoji reactions live in the window only (not saved, not sent).

## Could not verify

- A real end-to-end Workforce task inside the new Workplace (needs the two-file approval flow, which still lives in the
  brain workspace `brain.html`, not reachable from Home); the Workplace's live rendering was checked with injected
  bridge events only.
- The Framer Thinking Orb module itself (not available offline); the Orb here is a CSS rebuild of the Reasoning look in
  the draft's 164×40 slot.
- The draft's G.R.I.F.F.I.N title bitmap and Inter font aren't bundled; the wordmark is text (Arial Black) and the UI
  falls back to Segoe UI where Inter isn't installed.
- Pixel-exact side-by-side with `screenshots/home-desktop.jpg` at 1672×800 in the real window (checked at the app's
  default 1280×800, and at 1672×800 in headless Edge).
- Share and Copy weren't clicked in the real window: Share uses `navigator.share` when WebView2 offers it, otherwise
  it copies the reply and says so. Read aloud wasn't played aloud.

## Leftover old Neuron artwork

None. No Worker/Browser art existed before; every Neuron avatar now points at `assets/neurons/*.webp`. The only other
Neuron graphic is the "Autonomous Neurons" navigation glyph in the old brain workspace menu (`brain/main.js`), a nav
icon left alone per the brief. `brain.html` / `workspace.html` (older surfaces, not the window's page) were not
restyled.

## Follow-ups for live screenshot capture

- Launch with a temp data dir and a loopback debug port, then capture with CDP (page-only, no desktop):
  `ROAMIES_DATA_DIR=<temp>`, `WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS=--remote-debugging-port=9333`, connect
  Playwright's `chromium.connectOverCDP('http://127.0.0.1:9333')` and pick the `griffin/index.html` page. Don't leave
  that port open on a normal run.
- Start Ollama first (`ollama serve`) for a real reply; the demo model is already installed on this PC.
- A fresh data dir also opens the onboarding window; it can be left open or finished.
- Useful states: Home empty; drawer open (wait ~2 s for the footer's 1.35 s delay); pending Orb; reply + emoji picker;
  Workforce Speaker / Neuron / Browser Neuron; Output; Monitor Main / Browser / full screen / minimized / Take control.
- Resize the window to 1672×800 for a like-for-like comparison with `screenshots/home-desktop.jpg`.

## Pass 2 (N7.1) — Speaker artwork + clean app exit

Brief: `PASS2.md`.

### Speaker artwork

- The draft's Speaker art (`artwork.Speaker` from `SpeakerChatReference`: static 88×73 WebP with alpha) is now
  `showcase/griffin/assets/neurons/speaker.webp`, beside the Worker/Browser loops. `build.sh` copies all of
  `showcase/griffin` into `dist/`, so it's embedded in `Griffin.exe` (checked: `dist/griffin/assets/neurons/speaker.webp`
  and the asset path in the binary).
- One constant (`SPEAKER_ART` in `home/workforce.js`) and the existing `avatar()` helper render every Speaker copy:
  roster row (40 px), Workplace header pill (26 px), Group Chat sender avatars (30 px), inspector hero (72 px box,
  ~72×60 drawn). `object-fit: contain`, transparent, no circle or box, never drawn larger than its native 88×73
  (`.agent-av.speaker img` max size). Decorative copies keep `alt=""` (the name is always beside them).
- Removed: the old sun/asterisk `SPEAKER_SVG` and its `.agent-av.speaker` colour/glow CSS. No other Speaker glyph
  existed in `showcase/griffin/` (index.html, home.js/css, monitor.js checked; the monitor only shows Worker/Browser
  computers). Logo, nav icons, Worker/Browser loops and `src-tauri/icons` untouched.

### Exit bug — root cause and fix

- **Root cause:** `main.rs`'s window-event handler intercepted the main (`workspace`) window's close —
  `api.prevent_close(); window.hide()` — a leftover of Roamies' tray-app design. Closing Griffin (X / Alt+F4) only hid
  it: `Griffin.exe` kept running (overlays and the tray keep the event loop alive), so the sidecar's stdin pipe never
  closed and `roamies-node.exe` kept running too. Tray Quit called `app.exit(0)` directly, relying on the OS closing
  the pipe and on nothing in the sidecar's process tree outliving it.
- **Fix:** one quit path, `sidecar::quit_app` (`src-tauri/src/sidecar.rs`), used by the main window's close on Windows,
  the tray menu's Quit and the sidecar's own `quit` message. It sets `QUITTING`, hides every window at once, stops the
  voice helper and permission guide (and the Linux overlay host), records the sidecar's process tree, closes the
  sidecar's stdin (sidekick.mjs then saves, stops agents/MCP and exits; this already existed), waits at most 3 s, then
  ends whatever is left of that tree — and the sidecar itself if it didn't exit (watchdog) — and calls `app.exit(0)`.
  The tree walk uses the Windows Tool Help API through a few `kernel32` FFI declarations (no new crate; `windows-sys`
  isn't a direct dependency of the shell), matching pid **and** exe name so a reused pid is never killed. macOS/Linux
  keep hide-on-close for the main window; their Quit goes through the same path.
- Safety, sandbox, Core-only model calls and `emergencyStop` are unchanged. The Virtual Monitor's X still minimizes
  the monitor; it's in-page, not a window, so it can't keep the process alive.

### Verified

- `npm test` (sidecar, `ROAMIES_DATA_DIR` unset): exit 0, all 111 test files, 122 node:test cases passed, 0 failed,
  11 skipped (the Qwen live tests, still deferred). New: `test/sidecar-exit.test.mjs` — the real `sidekick.mjs`
  (temp home/data dir) exits with code 0 shortly after its stdin closes.
- `cargo test --release` (shell): 15 passed, including the new `sidecar::tree` test (a `cmd` → `ping` tree is found and
  fully ended even after its root exits).
- `./build.sh exe`: green (same pre-existing `unused_mut` warning); `Griffin.exe` rebuilt 2026-12-04 14:01.
- Real `Griffin.exe` (temp data dir), main window closed with `WM_CLOSE` (what X sends), three runs: plain; Workforce
  with Speaker selected; Workforce + Virtual Monitor opened then minimized. Each time all 12 processes of the tree
  (Griffin, roamies-node, its conhost, 9 WebView2) were gone within 0.4–1.0 s; no `Griffin.exe` / `roamies-node.exe` left.
- In the real window over CDP: 5 Speaker images (roster, header, 2 Group Chat, inspector), all
  `assets/neurons/speaker.webp`, loaded at 88×73; no old SVG left. Screenshot: `verify-pass2/workforce-speaker.png`.

### Not verified

- Tray menu Quit and the sidecar's `quit` message weren't clicked live (they call the same `quit_app` as the window
  close). Alt+F4 wasn't sent separately (it becomes the same `WM_CLOSE`).
- The 3 s watchdog kill path wasn't triggered live (the sidecar always exited on its own within ~0.4 s); the tree-kill
  code it uses is covered by the Rust test.
- Not tested with a Workforce task or voice helper actually running at close time.
- A first launch with a fresh data dir also opens onboarding; closing the main window quits the whole app then too.
