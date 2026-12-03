# Griffin on Windows: build, Desktop shortcut, icon

Milestone 5 makes the Griffin window the approved 3D brain workspace (`showcase/griffin/index.html` + `brain/`), with its
floating chat wired to the real Milestone 4 Workforce. The previous 2D workspace page is kept as
`showcase/griffin/workspace.html`.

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
