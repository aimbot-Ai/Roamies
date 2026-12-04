# Griffin on Windows: build, Desktop shortcut, icon

The Griffin window opens on **Home** (`showcase/griffin/index.html` + `home/`): the live 3D brain in the centre, the
greeting, and the "Message Griffin" composer, with a slide-over sidebar for New, Pinned, Chats and Search (see Home below).
Milestone 5's 3D brain workspace, with its floating chat wired to the real Milestone 4 Workforce, is kept as
`showcase/griffin/brain.html` (+ `brain/`), and the earlier 2D workspace page as `showcase/griffin/workspace.html`.

## Home

- **Chats are ordinary sessions** in the one session store (`sidecar/store.mjs`, `Data/sessions/`), marked
  `surface: "home"` with a `title` and a `pinned` flag; `sidecar/griffin-home.mjs` serves them to the window. There is no
  second chat database, and the Core's chat memory indexes Home chats like any other conversation.
- **New** is window-only until the first message: sending creates and saves the chat (with the message) before the
  model is asked, so an empty New chat writes nothing.
- **Replies** come from the Core's local model path (`sidecar/neuron-model.mjs`: Ollama on loopback only, the same
  model as the Workforce), with Griffin Core evidence from local memory (no web search from Home). If the model fails
  (Ollama down, HTTP error, timeout, Stop) the message stays saved, no reply is saved, and the window shows the error
  with **Retry**.
- **Pinned** is a flag on the chat: the same chat (same ID and messages), never a copy. Unpinning leaves it in Chats.
- **Retention**: `pruneSessions` never archives Home chats and doesn't count them against its limit
  (`GRIFFIN_ACTIVE_SESSIONS`, 60 by default); only an explicit delete removes one. They live in the data folder, apart
  from the Neuron sandbox workspaces (`%TEMP%\griffin-neuron-sandbox`), so worker wipes and the emergency stop never
  touch them. The desktop chat never resumes a Home chat.
- **Search** (sidebar, or the search icon / Ctrl+K) scans Home chat titles and message text locally: no model, no network.
- The look follows the Griffin Desktop Framer draft (`docs/design/framer-port/`): user bubbles `#05acec`, Griffin
  bubbles `#032236`, the Thinking Orb with "Thinking…" only while a real reply is pending (no timer), and Copy /
  thumbs-down / Share / Read aloud / … (emoji) under each finished reply. Thumbs-down and reactions stay in the window
  (never saved or sent); Read aloud uses only a voice installed on this computer. Only the transcript scrolls; it
  follows new messages when you're at the bottom and offers "Latest message" otherwise.
- The menu (one 292px `#151515` drawer over a blurred, dimmed Home) has Search, Home, Workforce, Projects, Connections,
  More, Pinned, Chats and a footer with New, Virtual Monitor, Settings (opens Griffin's settings) and the account.
  Projects, Connections, More, the composer's + and mic, and most shortcuts are "Coming soon"; the Neuron shortcut
  opens Workforce.
- **Workforce** (`home/workforce.js`) is one Workplace: the pinned Speaker first, then Neuron 1–4 and Browser Neuron
  1–2 (animated loops in `assets/neurons/`), Group Chat / Personal / Output, and Activity / Terminal / Library. Real
  task steps come from the Workforce task bridge (`griffin_task_state` / `griffin_task_event`, the same one the brain
  workspace uses; the evidence Neuron is shown as Neuron 1), and Stop is the Core's emergency stop. With no task, Group
  Chat shows the draft's sample conversation labelled "Sample conversation". The Speaker command box, risk profile,
  rules, Terminal and Share are labelled Preview; Neurons can't be chatted with.
- **Virtual Monitor** (`home/monitor.js`) opens from the Home pill, the menu, the Workplace footer and the inspector's
  computer row. No live computer session exists yet, so the desktops (`assets/monitor/`, cropped from the draft art)
  are labelled Preview and Take control only shows "Control mode · Preview". Full screen hides both sidebars, X and −
  minimize (X never closes), Escape returns to normal.
- The brain is `brain/brain.js` unchanged (all points), with Home's opening camera pulled back so the whole brain fits
  between the wordmark and the greeting (`home/home-brain.js`); orbit and zoom work as before. With a chat, Workforce
  or the Monitor open it is hidden (still loaded, camera untouched), so messages sit on clean black.
  `window.__homeBrain` reports its load state.

## Build Griffin.exe

From Git Bash, in `showcase/tauri`:

```sh
(cd sidecar && npm ci)   # first time only
./build.sh exe           # optimised src-tauri/target/release/Griffin.exe, no installer, no Tauri CLI needed
```

`build.sh exe` does what `./build.sh dev` does (web files into `dist/`, the sidecar bundle, the Node runtime, the Windows
helpers including `griffin-neuron-sandbox.exe`), then `cargo build --release --locked`. Tauri's build step places the
sidecar (`sidecar/`), `roamies-node.exe`, `griffin-neuron-sandbox.exe` and the other helpers beside `Griffin.exe`, and
the app finds all of them from its own folder, never from the working directory, so it runs the same from a shortcut.

### The 3D brain data (not in git)

The page loads the full point cloud (1,192,673 points) and what's derived from it from `griffin/brain-data/`:
`Brain_pc_coldhot_ed.ply` (19 MB), `point-attrs.bin`, `point-normals.bin`, `regions.json`. The raw scan is never
committed (a test checks), so `fetch-brain-assets.sh` (run by `build.sh`) copies them from the approved design preview,
`GRIFFIN_BRAIN_SOURCE` (default `~/griffin-brain-preview`), checks each SHA-256 against the value pinned in the script
(the PLY's is the `sourceSha256` in `sidecar/assets/brain-region-samples-v2.json`) and keeps them in the git-ignored
`showcase/tauri/brain-assets/`. `build.sh` copies them into `dist/griffin/brain-data/`, and Tauri embeds `dist/` in the
exe. `exe` and release builds stop if the data is missing or different; a `dev` build (as in CI) goes on without it.
The release workflow needs `GRIFFIN_BRAIN_SOURCE` provided before it can build a release with the brain.

three.js 0.170.0 (MIT) is vendored as static files in `showcase/griffin/vendor/three/` (only the modules the page imports).

## Desktop shortcut

```powershell
powershell -ExecutionPolicy Bypass -File tools\make-griffin-shortcut.ps1
```

Creates `Griffin.lnk` on the Desktop (`[Environment]::GetFolderPath('Desktop')`): target `Griffin.exe`, working folder
the exe's folder, icon the exe's own (index 0).

## Using it

1. Press the paperclip in the chat bar. Griffin's sidecar opens the Windows file dialog; choose two text files
   (up to 2 MB each; protected files such as keys are refused).
2. Press **Approve these 2 files**. The approval is used by one task.
3. Type a question and send it. The chat shows each real step: delegating, the worker running in its sandbox
   (AppContainer + Job Object, no network), the local model reasoning (called by the Core, outside the sandbox), the
   Speaker reviewing, the report saved, the sandbox wiped. A supported answer lists each source as `file:line` with
   the exact quoted line.
4. If the Speaker can't confirm an answer, Griffin asks you: **Accept as unresolved**, **Clarify / narrow** (a
   clarified question, or one of the same two files) or **Cancel task**. Access is never widened.
5. **Stop** (the square button) is the Core's emergency stop: the worker's Job Object is closed, the model request is
   aborted, any late answer is discarded, and nothing is saved as an answer.

Needs Ollama on `http://127.0.0.1:11434` with the demo model (`neuron-model.mjs`; demo only, not a permanent choice)
already installed. Nothing is downloaded for you.

## App icon (pending the owner's exact logo file)

The icons in `src-tauri/icons` are unchanged. When the owner's logo file arrives:

```powershell
python tools\make-griffin-icon.py C:\path\to\owner-logo.png          # writes tools\icon-out\ (Pillow needed)
powershell -ExecutionPolicy Bypass -File tools\install-griffin-icon.ps1
cd showcase\tauri; bash -c "touch src-tauri/build.rs && ./build.sh exe"; cd ..\..
powershell -ExecutionPolicy Bypass -File tools\make-griffin-shortcut.ps1
ie4uinit.exe -show
```

`make-griffin-icon.py` removes only a pure-white background connected to the image border (anti-aliased edges get
matching alpha; nothing is redrawn and no background square is added), trims, centres the logo on a transparent square
with 8% padding, writes a 256 px PNG master and an `.ico` with 256, 64, 48, 32 and 16 px frames, each resampled
separately from the master. `tools/icon-out/` is git-ignored.
