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

## Pass 3 (N7.2) — Launcher handoff: shared footer, Usage & storage, Connections, monitor carry-forward

Brief: `PASS3.md`; spec: `pass3/HANDOFF.md`. Checkout `C:\Users\amanu\G.R.I.F.F.I.N`, branch `griffin-phase-1`, from
`84e3d0c`. Local commit only; nothing pushed or published.

### What changed

- **Shared footer** — `showcase/griffin/home/footer.js` (new): one renderer for the glossy bar **New · Home · Monitor ·
  Settings** (GriffinGlassMenu glyphs, `1.45fr .85fr .85fr .85fr`) plus the separate "M" circle. Used by the Home drawer
  (`#sidebarFoot`), the Workplace rail (`workforce.js`) and the Virtual Monitor rail (`monitor.js`); the three
  hand-written copies are gone. Footer CSS in `home.css`.
- **Home** (`home.js` `goHome`): closes the drawer and the monitor (if open) and shows the current chat as it was —
  same `chatId`, transcript, scroll position and unsent draft — or ordinary Home when there is no chat. It never
  creates a chat, clears the composer, stops a Workforce task or touches the selection.
- **Drafts**: unsent composer text is kept in memory per chat id (`''` for an unsaved New chat); switching chats stashes
  and restores it. No new persistence (nothing written to disk or localStorage).
- **New** (`newChat`): stashes the open chat's draft, starts an empty unsaved chat, focuses the composer; the old chat
  stays in the store and in Chats/Pinned. Only the footer New does this (composer + and agent + untouched). The
  Workplace footer's New, previously disabled, now works.
- **Workforce** (`workforce.js`): the Speaker is selected on the first visit only; afterwards the selected agent, tab and
  inspector tab survive leaving and coming back. Inspector computer row now says "No live session · Preview" (was
  "Asleep · Preview").
- **In-drawer views** — `home/side-panels.js` + `side-panels.css` (new), mounted in `#sidePanel`; the drawer shell and
  footer stay, Back/X are contextual, the drawer returns to its main view after it closes.
  - **Settings** (footer gear; pressed again → menu): Customize Griffin + the three `sections` groups from
    GriffinGlassMenu, plus "More settings…". Routing: Usage & credits → Usage & storage; Storage → the same screen
    scrolled to Cloud storage; Virtual Computer → Virtual Monitor; Customize Griffin, Voice, Memory Vault, Safety &
    permissions and More settings… → the existing Settings window (`open_griffin_settings`, marked "Opens Griffin
    settings"); Notifications, Connected devices, Import memory, Security & Passcode, Data controls → an honest "Not
    available yet" page.
  - **Usage & storage**: Agentic usage limit (5-hour, Weekly, Resets) · Cloud storage (total meter, Documents, Images) ·
    Usage resets (Full reset / Weekly + 5 hr) · Credits (remaining, Buy credits disabled). Three `.sp-fill` styles,
    all `#1595f4`, tracks `#444`, groups `#1d1d1d`/r13. No Preview/Sample subtitle. Design figures only with `?demo=1`
    in the page URL (the app never loads it).
  - **Connections** (main nav item, now enabled; also the monitor rail's nav): landing per `Connections-Landing.png`
    → Plugins (API plugins tab: six rows with logos and Coming soon, not clickable; + Add API disabled) / Custom MCPs
    (MCPs tab: six rows → "<Provider> MCP" setup preview; + Add custom MCP → blank "Custom MCP" form). Form: Name,
    STDIO | Streamable HTTP; STDIO = command, arguments, env Key/Value, passthrough names, working directory; HTTP =
    server URL. Placeholders only, Save disabled, "Nothing is sent or saved."; values live in the view and are dropped
    on Back. Catalog note: "A list for your own servers. It doesn't mean these companies offer an MCP."
  - Logos: `showcase/griffin/assets/logos/*.svg` — simple hand-made marks shipped in the repo (no network).
- **Sidecar** (`griffin-connections.mjs` new, `sidekick.mjs` +7 lines): read-only `griffin_connections_get` →
  `{ permissions: {mode,label,detail}, trustAll, connections: [{name, remote, enabled, state, trust}] }` from the
  existing config (`allowActions`, `skipAllow`, `mcpTrust*`) and `mcp.status()`. No addresses, commands, errors or
  secrets leave the sidecar; nothing is changed. Test: `test/griffin-connections.test.mjs` (3 cases).
- **Virtual Monitor** (`monitor.js`): Watching reads "Watching · Not connected", Take control reads "Take control ·
  Preview" and is inert (`aria-disabled`, no state change); a line under it says "<computer> · No live session
  connected. Nothing here is live or controlled." Terminal shows an honest empty state (the fake PowerShell prompt is
  gone). Output shows real Workforce steps for the Main Computer, otherwise an empty state. A single `LIVE_SESSION`
  constant (null) is where an authorised live session would plug in. Expand / restore / X-minimize unchanged.

Not touched: Rust shell, `src-tauri/icons`, license/attribution, data-dir logic, bundle ids, `safety.mjs`, sandbox,
Core-only model calls, `emergencyStop`, pass 2's quit path, the monitor's right-rail Connections panel,
`qwen-live-validation` (still skipped). No new packages or crates.

### Real vs mock vs unavailable

| Item | State |
| --- | --- |
| Home / New / chat id / history / draft / scroll | Real (sidecar store + in-memory drafts) |
| Workforce selection persistence | Real (in-memory) |
| Settings rows → existing Settings window, Virtual Monitor, Usage & storage | Real routes |
| Notifications, Connected devices, Import memory, Security & Passcode, Data controls | "Not available yet" |
| 5-hour usage | From `entitlements_get`: the usage meter is a no-op (`enforced:false`, `limit:null`) → "— · Not tracked in this build" (owner accounts show "No limit") |
| Weekly usage, resets, credits, cloud used, Documents/Images | Unavailable (no counter exists) → "—" + "Not available / Not tracked in this build" |
| Cloud quota | `storageAllowanceBytes` is `null` for every tier → "Quota: not set for this account" (no 10 GB anywhere) |
| Buy credits, Full reset | Inert |
| Permissions value | Real, read-only: from General-page settings (`allowActions`/`skipAllow`): "Changes off" / "Ask before changes" / "Don't ask first". Click opens the existing Settings window |
| Added list | Real, read-only: MCP servers already in `mcp.json` (empty → "No connections added") |
| API plugins catalog, + Add API | Visual only, Coming soon / disabled |
| MCP catalog + setup form | Visual only; no connect, run, network, storage |
| Monitor desktops, Watching, Take control, Terminal | Preview / not connected / inert / empty |

### Tests and build

- `npm test` (sidecar, `ROAMIES_DATA_DIR` unset): exit 0 — 136 node:test cases, 125 pass, 0 fail, 11 skipped (the
  deferred Qwen live tests); script-style suites all "passed".
- `cargo test --release` (shell): 15 passed.
- `./build.sh exe`: exit 0 (same pre-existing `unused_mut` warning); `Griffin.exe` rebuilt 2026-12-04 19:07:09;
  `dist/griffin` carries the new modules and logos; the sidecar bundle contains `griffin_connections_get`.

### Verification on the real Griffin.exe

Temp data dir (`ROAMIES_DATA_DIR`), WebView2 CDP on 9333, Playwright `connectOverCDP`, real clicks. Window 1280×800.
Screenshots in `verify-pass3/`, machine log `verify-pass3/verify-log.json`. Every row below was observed.

1. Checkout/branch/HEAD as above; routes and state audited (see "What changed"); diff kept in git.
2. **Pass.** Real chat (local Ollama, "precision-assistant") → typed draft "unsent draft for chat one" → Workforce →
   Neuron 2 → Output (`03-…`) → footer Home: same chat id, 3/3 messages, same draft, view home (`04-…`; the second
   reply was still pending and its Thinking Orb was still there; it resolved afterwards). Reopened Workforce: Neuron
   2 / Output kept. Footer New (Workplace): chat id null, 0 messages, empty composer with focus; old chat still in
   Chats (`05-…`); reopening it: same messages and its draft back. Scroll retest on a longer chat: transcript at 150 px
   (max 487) → Workforce → Home → 150 px, jump-to-latest shown (`20-home-scroll-kept.png`).
3. **Pass.** Gear → Settings in the drawer (`06-…`) → Usage & credits → "Usage & storage" (`07-…`): fills
   `rgb(21,149,244)` ×3, sections in order, no Preview/Sample text, Buy credits disabled and click did nothing.
   Back → Settings → Storage → same screen, Cloud storage in view (`08-…`; at 800 px the page only scrolls 7 px, so
   "scrolled to Cloud storage" = scrolled to the end with Cloud storage visible). Only sidecar request:
   `entitlements_get`; no non-local requests. Values shown: all unavailable (listed above).
4. **Pass.** Connections landing (`09-…`): all mock copy present; Permissions "Changes off" (fresh data dir →
   `allowActions` off); Added empty → "No connections added". Plugins → API plugins, six Coming soon rows (not
   buttons), + Add API disabled, clicking a row did nothing (`10-…`). Back → Custom MCPs → MCPs (`11-…`) → GitHub →
   "GitHub MCP", Name "GitHub", every other field empty (`12-…`). Streamable HTTP → fields name, url (`13-…`); STDIO →
   command, args, env key/value, passthrough, cwd. Typed a command, clicked Save: disabled, nothing happened. Back →
   catalog; + Add custom MCP → "Custom MCP", 7 fields blank (`14-…`); Back → landing; X → drawer main view. Only
   sidecar request: `griffin_connections_get`. Non-local network: none (only the six local logo SVGs). Process count
   4 → 4. Data-dir files changed: none. localStorage unchanged.
5. **Pass.** Footer Monitor → Main Computer, dark Store desktop, badge "Preview · No live session connected", "Watching
   · Not connected", "Take control · Preview" (inert after click) (`15-…`). Output: "No Workforce activity yet…";
   Terminal: honest empty state. Browser Neuron 1 → silver Chrome (`16-…`). Expand: both rails gone (`17-…`);
   restore: both back. X → minimized, monitor still open (`18-…`); Restore → normal. Monitor footer Home → same chat
   and draft; reopened, monitor nav Workforce → Workforce with Neuron 2 kept; Workplace footer Monitor → Back →
   Workforce.
6. **Pass.** Brain loaded ("Loading neural map · 100%", stage visible) (`01-…`, `19-…`). Real send/reply: Orb after
   32 ms, reply after 17.8 s, Orb removed on resolve (`02-…`); bubbles `rgb(5,172,236)` / `rgb(3,34,54)` with text
   `rgb(169,223,255)`; reply action row present. Drawer search "owls" → 1 result; pin → Pinned, unpin → gone. Window
   scroll 0,0,0,0 throughout.
7. **Pass (second instance).** WM_CLOSE to the 1296×839 workspace window: `Griffin.exe`, `roamies-node.exe` and the
   WebView2 children gone in 0.15 s. Note: `Process.CloseMainWindow()` picks the 1920×1079 desktop-overlay window on
   this machine and does not quit (expected: that's not the main window).

### Not verified / open

- **An unexplained exit:** the first instance ended on its own at 19:16:12, right as the supplemental verification
  script finished (no log line in the sidecar or app logs beyond a WebView2 window-class warning). Re-running the same
  script against a fresh instance did not reproduce it, and neither a CDP disconnect nor Playwright `browser.close()`
  ends the app. Cause not determined.
- Opening the existing Settings window from the new rows wasn't clicked live (the call is the same
  `open_griffin_settings` as before). No MCP server was configured, so a non-empty Added list and the other permission
  modes were only covered by the unit test.
- A real end-to-end Workforce task during navigation (still needs the approval flow in `brain.html`).
- Logo marks are simple approximations, not official artwork; the Thinking Orb is still the CSS rebuild.
- `showcase/onboarding/assets/griffin-logo.glb` appeared in the working tree at 19:23: it was the app copy prepared for
  addendum Part C (see the N7.2a section below). Part C was later cancelled; the file was deleted and never committed.

## Pass 3 addendum (N7.2a) — no scrollbars + smart auto-scroll, Workforce roster star/pins/rename

Briefs: `pass3/PASS3-ADDENDUM-scrollbars.md` (added during the pass) and the UPDATE notes at the end of `PASS3.md`.
**Done: Parts A and B.** **Part C (3D logo on onboarding) was cancelled**, then **Part D (3D brain on onboarding) was
cancelled too** (PASS3.md UPDATE 2/3). Both were built and checked in the real app before the cancellations arrived,
then withdrawn: none of that code is committed, and onboarding, `brain/brain.js` and `home/home-brain.js` are
byte-for-byte as at `24bd247`. The logo GLB is docs-only (`pass3/griffin-logo.glb`); it isn't in `showcase/`, in
`dist/` or next to `Griffin.exe`, and `git grep griffin-logo -- showcase` finds nothing. The onboarding item continues as
Part E (`pass3/PASS3-PARTE-onboarding-companion.md`), a separate follow-up not started here.

### What changed

- **Part A** (`home.css`, `monitor.css`, `workforce.css`, `side-panels.css`, `home.js`): a global
  `* { scrollbar-width: none; -ms-overflow-style: none }` + `*::-webkit-scrollbar { display: none; width: 0; height: 0 }`;
  every `scrollbar-width: thin` / `scrollbar-color` / hover thumb rule removed. Scrolling still works (wheel, trackpad,
  keys). Transcript "near bottom" is now 80 px. A reply, the Orb appearing or going, *and the user's own send* follow
  only when the reader is near the bottom; someone reading older messages stays put and gets "Latest message".
  Opening a chat lands on the newest message; Home restores the exact spot (Pass 3). `griffin/interface.css` (old
  brain workspace page, not loaded in the Griffin window) still styles its thumb; not touched.
- **Part B** (`workforce.js`, `workforce.css`): the Speaker is always first with a white **star** (`role="img"`,
  "Priority agent · always first", not a control); subtitle "Priority · always first". Every other row has **pin** and
  **pencil** buttons (shown on hover/keyboard focus, pin always shown while pinned; pin rightmost). Pinned rows sit under
  the Speaker in pin order; unpinning returns a row to its natural slot. Pencil = inline rename (Enter saves, Esc
  cancels, blur saves, 32 chars); empty or the default name resets. Display names only — roster, header, inspector,
  Personal title and Group Chat sender/@mention labels; roles, kinds and access unchanged. Pin and pencil clicks never
  select the row. Stored in `localStorage` `griffin.workforcePins` (array, pin order) / `griffin.workforceNames`
  (id → name), beside `griffin.speakerName`. Row padding/gap and subtitle size tuned so unpinned subtitles no longer
  truncate at the draft's rail width (20.84 %, min 204 px).

### Verification (real Griffin.exe, temp data dirs, CDP 9333)

- **A — no scrollbar:** long real chat (local Ollama), transcript overflow 685 px: `offsetWidth − clientWidth = 0`,
  computed `scrollbar-width: none`, no thumb/track/gutter (`no-scrollbar-long-chat.png`, `-edge.png`). Every overflowing
  scroll area in the drawer, Settings, Usage & storage, Connections, MCP form, Workforce (Activity/Terminal/Library) and
  the Monitor: same result (`no-scrollbar-workforce.png`).
- **A — scrolling:** wheel moved the transcript 685 → 285 (and earlier 685 → 185; PageUp 185 → 0). Scrolled up at 285:
  after send 285, after the reply 285 while content grew 685 → 881, "Latest message" shown
  (`scroll-kept-while-reading.png`). Back at the bottom: after send 1004/1004, after the reply 1077/1077 (followed).
  The first run failed this check (sending yanked to the bottom); fixed in `send()` and re-run: pass.
- **B — roster:** default order Speaker, Neuron 1–4, Browser 1–2 (`roster-default.png`); star click changed nothing;
  pin Browser Neuron 2 then Neuron 3 → Speaker, Browser Neuron 2, Neuron 3, Neuron 1, 2, 4, Browser Neuron 1
  (`roster-pinned.png`); unpin Neuron 3 → back between 2 and 4; rename Neuron 1 → "Research Lead" updated roster, header
  and Group Chat; a second rename + Esc cancelled; row click selects (Personal tab); pin/pencil clicks don't. After
  closing (WM_CLOSE) and relaunching the final build: order and "Research Lead" kept (`roster-after-restart.png`).
- **Regression:** the full Pass 3 script re-run on the final build: 61/61 checks pass. Closing the main window ended
  `Griffin.exe` and `roamies-node.exe` in ~1.5 s each time (closing the onboarding window alone leaves the app running,
  as before).
- Tests: `npm test` exit 0 (136 cases: 125 pass, 0 fail, 11 skipped Qwen); `cargo test --release` 15 passed;
  `build.sh exe` green (`Griffin.exe` 2026-12-04 20:00:50; `dist/onboarding` identical to source).

### Found, not fixed (needs a decision)

- **The owner's WebView2 profile has a corrupted localStorage database.** On every launch the LevelDB log at
  `%LOCALAPPDATA%\com.praxisinc.griffin\EBWebView\Default\Local Storage\leveldb 003.log` reports
  "dropping ~3000 bytes; Corruption: checksum mismatch" and keeps appending to the damaged file, so **everything** saved
  in localStorage is lost on restart in that profile — the new pins/names and the existing `griffin.speakerName`,
  `griffin.chatMode` and `griffin.labelMode` alike. With a fresh profile (`WEBVIEW2_USER_DATA_FOLDER` = temp) the same
  build keeps them across a WM_CLOSE restart, so it's the profile, not the code or the quit path. Fix: with Griffin
  closed, delete that `leveldb` folder (its current contents are unreadable anyway). Not done here: it's the owner's
  data. The test keys I wrote to that profile were removed afterwards.
- Pinned Browser Neuron rows still ellipsize their subtitle slightly ("Research only · no assignm…"): the always-visible
  pin needs ~36 px and the rail can't grow past the draft.

### Unexplained

- The app exited on its own twice during testing (19:16:12 and 19:45:33, ~16 s after a launch), with nothing in the app
  or sidecar logs; once the workspace window was also found minimized. Not reproduced on demand (a CDP disconnect or
  Playwright `browser.close()` doesn't do it). Other tooling on this machine was active at the time (the addendum and
  Part D/E briefs were being written into the checkout), which may be related; cause not determined.

## Pass 3, Part E (N7.2c): onboarding companion

Parts C (3D logo) and D (3D brain on onboarding) were **superseded** and are not shipped. Their code was withdrawn before commit. `git grep "griffin-logo|logo3d|speaker-brain" -- showcase` is empty, `dist/` has no `.glb`/`.obj`, and `brain.js` / `home-brain.js` are identical to `24bd247`. The logo GLB stays docs-only in `docs/design/framer-port/pass3/`.

**What shipped:** an interactive Speaker neuron companion on the Welcome screen, built natively in `showcase/onboarding/companion.js` plus changes to `index.html`, `onboarding.css` and `onboarding.js`.
- **Art:** the existing Worker loop (`griffin/assets/neurons/worker-loop.webp`, 276×276, 84 frames). It matches the LEFT character in Mike's clip (`pass3/pet-reference.mp4`).
- **Still frame:** `worker-still.webp` (frame 0, 39 KB) is used when asleep or under reduced motion.
- **Display size:** 160 CSS px at 1× (between 120 and 160 depending on DPR), never upscaled past the source, so it looks crisp, not soft.
- **Behaviour:**
  - damped-spring cursor follow (tilt up to ~14°, lean ~9 px);
  - breathing;
  - an eye-bridge sparkle (random and on wake);
  - a soft blue halo;
  - sleep after 25 s of no input, which dims it, pauses the loop for the still frame, shows "z z z" and hides the bubble; it wakes on pointer or key with a sparkle and a greeting;
  - `prefers-reduced-motion` gives a static frame with no tilt or sparkle;
  - the fallback is `speaker.webp` if the loop fails.
- **Bubble copy:** existing onboarding `quip()` lines (e.g. "Hi there!"). **PLACEHOLDER idle lines** (not final copy): "I'm here when you're ready.", "Take your time.", "No rush. I'll wait right here."

**Verification:** real `Griffin.exe` built 8:21 PM, temp data dir, CDP. Log: `verify-pass3/verify-pass3e-log.json`.
- active: pointer upper-right gives tilt `rotateY 14.06° rotateX 12.12°` and the bubble "Hi there!" (`onboarding-companion-active.png`). PASS
- idle: centred, idle line (`onboarding-companion-idle.png`). A natural sparkle fired (`onboarding-companion-sparkle.png`). PASS
- asleep: with `?sleepAfter=20` for the test, it dims, shows z z z, hides the bubble and stops the rAF (`onboarding-companion-asleep.png`). PASS
- wake on pointer move: sparkle and "Hi there!" (`onboarding-companion-wake.png`). PASS
- reduced motion: no tilt, still frame (`onboarding-companion-reduced.png`, `onboarding-companion-reduced-asleep.png`). PASS
- fallback `?noart=1` gives `speaker.webp` (`onboarding-companion-fallback.png`). PASS
- Home brain unchanged: camera identical (`home-unchanged-pass3e.png`). PASS
- Clean exit: closing the Welcome window leaves the main window running (expected); closing the main window ended Griffin.exe and roamies-node.exe in 0.27 s. PASS
- Tests on the final tree: sidecar `npm test` exit 0 (all pass, Qwen 11 skipped); `cargo test --release` 15 passed.

Note: Claude Code stopped at its 5-hour usage limit (resets 11:50 PM) after implementing and verifying Part E, before writing this section and committing. The tests, the clean-exit check, this report section and the commit were done by the orchestrator using the same build.


## Pass 3 Part F (N7.2d) — Live Voice

Home's Live Voice shortcut and the adjacent chat waveform button open one conversation-bound session. The full-screen
orb uses the existing Griffin header and composer. Escape and Back dock the same session above the lower edge, with the
composer above the dock. The glowing pill expands it and the dock X ends it. Opening, docking, and expanding leave the
current chat and unsent draft in place. A first typed or spoken turn from Home creates a chat through the normal send path.

The Windows Parakeet helper routes microphone level, speech detection, and completed transcripts to the Griffin
workspace. Live Voice sends a completed transcript through the existing Home chat service. The separate composer mic
fills the draft with dictation. It was an inert placeholder before Part F. Voice input needs the existing local model
and Voice control in Settings under Listening. A missing setup is shown in the orb with a link to Settings.

Replies use an installed local system voice, through the same WebView2 speech synthesis API as Read aloud. Speech
start and end drive Replying, and native word-boundary events drive captions from the reply text. The waveform uses
a synthetic envelope during playback because this API provides no audio-level meter. The dock's attachment, camera,
and microphone-pause controls are visual only and have unavailable labels. Reduced motion freezes the orb animations.

The sidecar suite passed 125 of 136 cases with 11 deferred Qwen checks skipped. The shell release tests passed 15 of 15,
and the Windows voice-helper release tests passed 30 of 30, including the microphone ownership and release check.

### Verification

Git Bash `build.sh exe` exited 0 and rebuilt Griffin.exe at 20:59:03 Eastern on 2026-12-04. The existing Rust
`unused_mut` warning remains. The final binary was checked over loopback WebView2 CDP with temporary app data and a
temporary browser profile. The first capture exposed overlap with a two-line draft. The full-screen layout now reserves space
for the measured composer height. The final run confirmed that both the status and the live captions cleared the
composer.

1. The Home shortcut opened the orb and showed the real missing-input setup state. Opening and ending the session
   left Home unsaved, with zero Recents. [Home entry](verify-pass3/live-voice-from-home.png)
2. The chat waveform button opened Live Voice on the seeded chat. Escape and the Back button docked it. The glowing
   pill and the composer voice button expanded it. The X removed the dock. The same chat ID, two messages, one Recent, and two-line unsent draft
   survived the sequence. [Chat entry](verify-pass3/live-voice-from-chat.png), [Docked](verify-pass3/live-voice-docked-bar.png), [Ended](verify-pass3/live-voice-ended.png)
3. The composer mic independently called the native recognition command and showed the missing-setup notice. An
   injected recognizer result appended to the draft and sent zero messages.
4. Waiting and Hearing you were captured with CDP-injected recognizer events. Reduced motion showed the hearing
   state with both orb animations off. [Waiting](verify-pass3/live-voice-waiting.png), [Hearing](verify-pass3/live-voice-hearing.png), [Reduced motion](verify-pass3/live-voice-reduced-motion.png)
5. A fixture transcript went through the real chat store and local Ollama model. An installed system voice played
   the real reply and emitted caption boundaries. Playback remained active with one start and zero cancellations
   through the switch to the dock and back. The store held one new user message and one new assistant message. The
   draft survived, and X cancelled playback. [Replying](verify-pass3/live-voice-replying.png), [Mid-reply dock](verify-pass3/live-voice-midreply-chat.png), [Mid-reply full screen](verify-pass3/live-voice-midreply-full.png)
6. The Home brain reached ready, and a typed chat turn got a real local-model reply. The main window closed normally
   with zero Griffin.exe and roamies-node.exe processes at the 1.5-second WM_CLOSE check.

The test profile had no usable Parakeet setup. The screenshots and mid-reply test use an external CDP harness for
the recognizer portion only. Physical microphone capture, transcription quality and device-level release were
unverified. The helper release test checks that the audio source closes and that other session IDs cannot stop it.
