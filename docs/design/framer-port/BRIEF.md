# PM-25 — Port finalized Griffin Desktop Framer draft into the existing Windows app

You are a senior engineer working in the existing checkout at `C:\Users\amanu\G.R.I.F.F.I.N` on branch `griffin-phase-1`. Do the checkout audit yourself, then port only the visual layer, then leave the tree ready for a local commit (or commit locally yourself if you can, but **never push, deploy, or publish**).

HEAD at kickoff was `2b8480e` (“N6: Griffin Home - persistent chats, pinning, local search, live brain”), branch ahead of `origin/griffin-phase-1` by 54, working tree clean. Stay on `griffin-phase-1`. Do not create a second app, a new branch, or a fork of the chat database.

## Visual source of truth

Use the **live Framer draft** as the visual source of truth. The materials below are already copied next to this brief. If a Linear mockup, older screenshot, or Figma disagrees with the draft, **the draft wins**.

- `framer-spec.md` — tokens, layout, interactions, file IDs, conflicts
- `linear-requirements.md` — behavior, permissions, chat lifecycle, Workforce rules
- `screenshots/` — Framer Home, Workplace, Virtual Monitor variants, VM pill
- `assets/worker-loop.webp` and `assets/browser-loop.webp` — official transparent animated loops (276×276, 84 frames, 50ms, alpha, no caption or background). During the port, move these into the app’s real asset folder and bundle them.

Replace **ALL** old visuals with the draft, **except the live 3D brain**, which keeps its centered, pulled-back, zoomable spot on Home between the title and the greeting. Do not flatten the UI into screenshots, embed Framer, or add a Framer runtime dependency.

## Audit first (read the existing app, then port)

Identify, then reuse:

- App entry point (Tauri config + which HTML/JS the window loads). Expected area: `showcase/tauri` (`build.sh`, `src-tauri/tauri.conf.json`, `tauri.windows.conf.json`) and `showcase/griffin` (Home, brain, workspace).
- Home / Griffin chat / sidebar / Workforce / Virtual Monitor UI files
- Where the 3D brain is mounted on Home
- What is already wired to real services vs visual-only: local chat store, model routing (Ollama / Griffin Core), permissions, Workforce / Speaker / Neuron backend, emergency stop
- Every reference to old Worker / Browser Neuron artwork, and every place it appears (roster, chat avatars, headers, inspector, Virtual Monitor headers)

Keep existing local chat storage, model routing, permissions, agent behavior, and emergency stop. Do not replace working services.

Read `AGENTS.md`, `CONTRIBUTING.md`, `SECURITY.md`, `docs/OWNER-ACCESS.md`, and `docs/griffin-windows-app.md` and follow the same protected-path and no-push rules as earlier Griffin work (N6 and prior). Do not touch secrets, owner credentials, or unrelated systems. Do not `git push`, merge, publish, or deploy.

## Port requirements

### Home and Griffin chat

- Match the draft’s layout, glass, spacing, and sidebar (`framer-spec.md`).
- Sidebar: one retractable left drawer, **292px**, solid `#151515`, backdrop blur 13px + dim overlay. Nav: Search, collapse, Home, Workforce, Projects, Connections, More. Pinned above Chats. Footer: New, Virtual Monitor, Settings, account. Do not push or reset the brain camera. Liquid Glass only on approved controls and the composer, not the whole drawer.
- Keep the centered 3D brain area on Home. An active text conversation uses a clean black chat area (no brain behind messages).
- A new chat starts empty. Restored chats show only real history.
- User bubble: light cyan `#05acec`, right, white text. Griffin bubble: dark navy `#032236`, left, pale text `#a9dfff`.
- Use the approved Thinking Orb only during a **real** pending reply, with **Thinking…**. Do **not** use the Orb’s Listening state. Do **not** copy the Framer demo’s 2300ms fake reply timer. On failure or cancel, keep the user’s message and invent no reply.
- Under each completed Griffin reply: Copy, thumbs-down, Share, Read aloud, and **…** for emoji reactions.
- Only the transcript scrolls when needed; follow new messages when the reader is already at the bottom. The window itself must never scroll. Composer and chrome stay fixed.

### Workforce

- One Workplace view. Speaker pinned and selected first, then four Worker Neurons and two Browser Neurons.
- Selecting an agent updates the header and content without replacing the shell.
- **Group Chat** shows named senders and recipients like a normal chat.
- **Personal** is a first-person work log.
- **Output** is compact, flowing, timestamped history without a composer.
- Keep **Activity / Terminal / Library** on the right.
- Do not turn Neurons into direct chat or voice assistants.

### Neuron visuals

- Replace old Worker and Browser artwork everywhere it appears with the bundled animated WebPs. Preserve animation and alpha. No baked-in caption or background.
- Leave Griffin, Speaker, and navigation icons alone.

### Virtual Monitor

- The monitor icons must actually open it (Home pill, Workplace footer, inspector computer row).
- Dark Windows Store desktop for the shared Worker / Main Computer; silver Chrome desktop for both Browser Neurons.
- Full screen hides both sidebars; restore brings them back. **X minimizes, it does not close.**
- Watching and Take control must be distinct. If no live session is connected, do not pretend to control a real computer — label it **Preview**.
- Keep **Connections / Output / Terminal** on the right.
- Anything not backed by a real service stays a labelled preview.

## Build

Build with `showcase/tauri/build.sh exe` (or the repo’s documented Windows equivalent). Leave `Griffin.exe` launchable for live verification.

## Verification list (do as much as you can; the follow-up will also launch the app)

1. Launch the real Windows `Griffin.exe` (not a browser stand-in).
2. Compare Home side by side with `screenshots/home-desktop.jpg`. Confirm the empty centered brain slot, greeting, shortcuts, composer, glass chrome, and Virtual Computer pill.
3. Send a real message and get a real reply (Thinking Orb only while pending; correct bubble colors; reply actions). No fake timer.
4. Restart or reopen a saved chat and confirm only real history remains.
5. Open Workforce: Speaker selected first; select Worker and Browser agents; Group Chat / Personal / Output; Activity / Terminal / Library stay in the shell.
6. Open Virtual Monitor from the monitor icon. Check both desktop variants (dark Windows Store, silver Chrome).
7. Expand (full screen hides sidebars), restore, and X to minimize (does not close). Watching vs Take control; Take control labelled Preview when no live session.
8. Confirm Worker and Browser logos actually animate, with alpha and no baked caption.
9. Confirm the window never scrolls; only the transcript (or inner panels) scroll.

## Report format

Write `docs/design/framer-port/REPORT.md` with:

- Branch, commit hash or hashes (local only)
- What you changed (files)
- What is wired and working
- What is still a labelled preview
- What you could not verify
- Any leftover old Neuron artwork references
- Follow-up notes for live screenshot capture

## Git

- Local commits on `griffin-phase-1` only, if you commit.
- **No `git push`, no merge, no deploy, no publish, no Framer publish.**
- Do not rewrite or force-push published history.
- Keep the commit scoped to this visual port plus bundled assets and these design docs.

## Protected paths and hard rules (from the N6 brief)

- NEVER git push, merge, rebase, open PRs, change remotes, or change global git config. Local commits on `griffin-phase-1` only. Never `--no-verify`.
- Do NOT modify `C:\Users\amanu\griffin-brain-preview\`, `test/qwen-live-validation.test.mjs` (stays skipped), the AGPL-3.0 license or “based on Roamies” attribution, the `~/Roamies/Data` location logic, or bundle id `com.kenkai.roamies`.
- Do not touch the real `~/Roamies/Data` contents; use temp/`ROAMIES_DATA_DIR` dirs for any tests or runs.
- Do NOT npm install new packages. No cloud/paid APIs. Do not weaken any M1–M5 security invariant (sandbox, Core-only model calls for workers, `safety.mjs`, emergency stop).
- Leave Griffin, Speaker, and navigation icons alone. Do not retouch `src-tauri/icons` unless a change is strictly required for this visual port and does not replace those identities.
- Keep the change focused. No experiments committed.

Build with Git Bash (`C:\Program Files\Git\bin\bash.exe`) in `showcase/tauri`: `./build.sh exe`. Stop only running `Griffin.exe` processes if a rebuild needs a free binary; do not kill unrelated processes.

## Hard rules (same as N6)
- NEVER git push, merge, rebase, open PRs, change remotes or global git config. Local commits only. Never --no-verify.
- Do NOT modify C:\Users\amanu\griffin-brain-preview\, test/qwen-live-validation.test.mjs (stays skipped), the AGPL-3.0 license / "based on Roamies" attribution, the ~/Roamies/Data location logic, or bundle id com.kenkai.roamies. Do not touch real ~/Roamies/Data contents; use temp ROAMIES_DATA_DIR dirs for tests/runs.
- Do NOT npm install new packages. No cloud/paid APIs. Do not weaken any M1-M6 security invariant (sandbox, Core-only model calls for workers, safety.mjs, emergencyStop). Don't touch src-tauri/icons.
- Build/test via Git Bash ("C:\Program Files\Git\bin\bash.exe"): in showcase/tauri/sidecar `unset ROAMIES_DATA_DIR && npm test` must stay green; in showcase/tauri `./build.sh exe` (stop only Griffin.exe processes first). Smoke-launch Griffin.exe with ROAMIES_DATA_DIR=C:\Users\amanu\griffin-framer-smoke-data.
- Commit locally on griffin-phase-1, e.g. "N7: Port finalized Framer desktop visuals (Home, Workforce, Virtual Monitor)".
- Also write C:\Users\amanu\griffin-framer-claude-final.txt with the REPORT contents.
