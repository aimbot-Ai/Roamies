# PASS 3 (N7.2): Launcher handoff for shared footer, Settings → Usage & storage, Connections, and Virtual Monitor carry-forward

You are a senior engineer continuing PM-25 in the existing Griffin Windows app.
- Repo root: `C:\Users\amanu\G.R.I.F.F.I.N`, branch `griffin-phase-1`. HEAD is `84e3d0c` (pass 2).
- Tauri shell: `showcase/tauri`. UI: `showcase/griffin` (`index.html`, `home/home.js|css`, `home/workforce.js|css`, `home/workforce-feed.js`, `home/monitor.js|css`).
- Passes 1 and 2 are documented in `docs/design/framer-port/REPORT.md`, `BRIEF.md` and `PASS2.md`. Read REPORT.md first so you know what already exists and how it was verified (Playwright over CDP, port 9333).

This pass implements Mike's consolidated launcher handoff. **Read all of `docs/design/framer-port/pass3/HANDOFF.md`.** It is the spec, and where this brief summarises it, the handoff wins. Framer is a design reference only: port visuals with native HTML/CSS/JS in the existing stack. Never embed Framer, never use Framer runtime, never use screenshots as UI.

## Reference material (all in `docs/design/framer-port/pass3/`)
- `HANDOFF.md`: the full spec (sections 1–4).
- `handoff/Connections-Landing.png`: landing page for the main sidebar's **Connections** entry. `extra-visual.png` is a pixel-identical copy of this same image, sent separately by Mike, so treat it as the same Connections landing reference and not a different screen.
- `handoff/Griffin-API-and-MCP-Preview-v2.png`: three panels. (01) the API plugins catalog, (02) the MCP catalog, (03) the "GitHub MCP" setup preview form, including styling for the segmented tabs, rows, "Coming soon" chips, "+ Add API" / "+ Add custom MCP", footer notes "No accounts are connected in this preview." / "Nothing is sent or saved.", and the Save button.
- `handoff/Griffin-Usage-and-Storage.png`: the final Usage & storage visual (three blue fills, no Preview subtitle).
- `framer-source/`: current read-only copies of the live Framer draft's code files.
  - `GriffinGlassMenu.tsx`: sidebar, footer `New · Home · VM · Settings` plus the separate "M" avatar, in-sidebar Settings sections list, the `UsageStorage` component (`storageFirst` scrolls to Cloud storage), and goHome/startNew.
  - `SpeakerChatReference.tsx`: Workforce and Virtual Monitor. The Speaker image is replaced by the placeholder `SPEAKER_WEBP`; the real one is already in the app.
  - `GriffinHomePreviewControls.tsx`.
  Use these for exact tokens, colours, sizes, order and copy. Their demo or session-only logic is **not** to be copied.
- `linear/`: the five Linear docs the handoff links (App Presets, Complete Conversation Handoff, Workforce Blueprint & Workplace Design, Knowledge/Research/Effort Modes, Master Architecture). Read the relevant parts. They are references, not authorisation to build pending backend proposals.

## What exists today (verify yourself)
- `index.html`: footer has `#newChatButton` (New), a monitor button and `#sidebarSettings` (gear), which calls `invoke('open_griffin_settings')`, the old separate Roamies settings window. There is no Home button. The sidebar **Connections** nav item is `aria-disabled` "Coming soon".
- `workforce.js` and `monitor.js` each render their own footer copy (New / Monitor / Settings).
- `home.js`: `state.chatId` (null means Home or an unsaved new chat), `newChat()`, the local chat store through the sidecar.

## Scope

### 1. Shared footer: New · Home · Monitor · Settings
- Use the same glossy bar and order in Griffin Home, Workforce and the Virtual Monitor footer: **New**, white **Home** icon (house glyph from `GriffinGlassMenu.tsx` `Home` path), **Monitor**, **Settings**. Keep the account avatar as a separate circle. Ideally factor one shared footer renderer so the three copies cannot drift.
- **Home** returns to the *current* Griffin conversation with the same chat ID, rendered history, scroll position if practical, and the **unsent composer draft**. It must not create a chat, clear the composer, cancel or reset a Workforce run or the selected Workforce agent or tab, or close a running monitor session. Navigating away and back must preserve all of these. If there is no current conversation, show ordinary Griffin Home (brain, greeting).
  - Keep the draft in memory across view switches. If the app already persists drafts per chat, use that; otherwise in-memory per chat ID is enough, and don't invent a new persistence format.
- **New** starts a fresh, empty chat and gives the composer focus. The previous conversation stays in the existing store and still appears in Recents/Pinned. Only the real New-chat control does this; do not repurpose the composer `+` (attachments/model) or any agent-add `+`.
- Monitor keeps opening the Virtual Monitor. **Settings** now opens an **in-sidebar Settings view** (see 2) with a contextual **Back**, replacing the sidebar content while keeping the shell. Keep a row such as "More settings…" (or similar wording) that calls the existing `open_griffin_settings` so no existing real setting becomes unreachable.

### 2. Settings → Usage & credits = Usage & storage
- In-sidebar Settings list: follow the `sections` in `GriffinGlassMenu.tsx`.
  - Group 1: Usage & credits, Notifications, Voice.
  - Group 2: Virtual Computer, Connected devices, Memory Vault, Import memory.
  - Group 3: Safety & permissions, Security & Passcode, Storage, Data controls.
  Rows the app already backs should route to the real thing (the existing settings window or section). The rest show an honest "Not available yet" state or route to the existing settings window. Don't fake working settings.
- **Usage & credits** opens **Usage & storage** in the sidebar, with the title "Usage & storage" and a round Back button that returns to Settings. **Storage** opens the *same* screen scrolled to **Cloud storage** (`storageFirst`). It is a shortcut, not a second page.
- Section order and visuals are from the PNG and `UsageStorage`:
  1. **Agentic usage limit (i)**, with 5-hour usage and Weekly usage rows ("N% remaining") plus "Resets …".
  2. **Cloud storage (i)**, with "X of Y used", one total meter, and a group with Documents and Images.
  3. **Usage resets (i)**: Full reset · Weekly + 5 hr.
  4. **Credits**: Credits remaining, plus a **Buy credits** row that is disabled and inert.
  All three meter fills are blue (`#1595f4`-ish, match the PNG), tracks neutral gray (`#444`), groups `#1d1d1d`-ish with radius ~13–16. **No "Preview" or "Sample data" subtitle anywhere on this screen.**
- **Data honesty:** the PNG/Framer figures (100%, 99%, 4.32 GB of 10 GB, 3.25/1.07 GB, Thu 4:53 AM, 0 credits) are design data.
  - Search the app and sidecar for authoritative counters (model or agent usage limits, local data size of the app's own store, credits). Wire a value only if the app genuinely already has it.
  - Otherwise show an honest unavailable state in the same visual slot, for example "—" with a short muted "Not available in this build", and an empty or indeterminate neutral meter. That still needs three blue *fill styles* defined for when data exists.
  - A fixture mode with the design values is allowed **only** behind an explicit demo flag (for example `?demo=1` or a dev constant that defaults off). The default build shows truthful states.
  - **Never hard-code a 10 GB quota for everyone.** Quota is per-account (standard vs developer); if unknown, show it as unknown.
  - Do not build any billing, reset or purchase flow, and do not call any cloud or paid API.

### 3. Connections (main sidebar entry), built from the mock and visual only
- Enable the sidebar **Connections** nav item. It opens a Connections screen in the sidebar/panel area, matching `Connections-Landing.png`:
  - centred "Connections" header with a round close **X** (returns to the previous sidebar view);
  - a **Permissions** row whose value shows the current mode (e.g. "Ask before changes") with ›, and under it the helper text "Choose when Griffin asks for approval.";
  - card **Plugins** (white puzzle icon) "Browse ready-made integrations" ›;
  - card **Custom MCPs** (three-node branch icon) "Add your own MCP server" ›;
  - **Added** heading, a **Search connections** field, and the empty state **No connections added**.
- **Permissions:** show the app's *existing* authorised permission/approval mode if one exists (find it in sidecar or UI state), otherwise show the design label as a non-interactive preview. Opening it may route to the existing permissions UI if one exists. **Do not change permission policy** or add new permission settings.
- **Added** lists only real, already-authorised connections the app knows about (likely none, which gives the empty state). **Never put mock entries in Added.** Search filters the Added list only.
- **Plugins** opens "Connections" with segmented tabs **API plugins | MCPs**, with API plugins selected (panel 01). It shows Figma, Framer, GitHub, Gmail, Google Drive and Linear rows with logos and a **Coming soon** chip each. Rows are not clickable or connectable. **+ Add API** is shown but inactive (disabled, no action), with the note "No accounts are connected in this preview." Add no API setup screen.
  - Logos: use simple local SVG/PNG marks that ship in the repo. No network fetch, no new packages. If you can't make a faithful mark, use a neutral rounded letter tile.
- **Custom MCPs** opens the same screen with **MCPs** selected (panel 02). It shows the same six rows with ›. A row opens the **provider-named setup preview** (panel 03): "<Provider> MCP" title, back ‹, "Connect to an MCP server", "Setup preview. No server or account is connected."
  - Fields: Name (prefilled with the provider name only), and Connection type as a segmented **STDIO | Streamable HTTP**.
  - **STDIO:** Command to launch, Arguments, Environment variables (Key/Value rows), passthrough env var names, Working directory.
  - **Streamable HTTP:** Server URL (and optional headers if in the design; otherwise just URL).
  - Switching transport swaps the fields.
  - **+ Add custom MCP** opens the same form completely blank, titled e.g. "Custom MCP".
  - Footer note "Nothing is sent or saved.", and **Save is disabled or inert**.
  - Placeholders only, as in the PNG: no real endpoints, commands or credentials prefilled.
  - No execution, no connection, no network, no persistence (nothing to localStorage or disk), no credential storage.
  - Back and close return correctly: form → catalog → landing → previous view.
  - Copy must not imply each company offers an official MCP.
- This main Connections screen is **separate** from the Virtual Monitor's right-rail Connections panel; leave that one as is.

### 4. Carry forward (HANDOFF section 3), especially the Virtual Monitor
- Re-verify and fix any regressions from passes 1 and 2: black shell, live 3D brain spot on Home, bubbles (`#05ACEC` right, `#032236` left, Griffin text `#A9DFFF`), only the transcript scrolls, no forced scroll when the user reads older messages, Thinking Orb tied to the real pending state (removed on resolve, error or cancel; no Listening), and the reply action row with unwired actions not claiming to work.
- Workforce: pinned Speaker (new art), 4 Neurons, 2 Browser Neurons; Group Chat (sender → recipient), Personal (selected agent log), Output (compact I/O history, no composer); Activity / Terminal / Library; Speaker command area; no direct chat or voice for Neurons.
- **Virtual Monitor (Mike flagged this from his screenshot):**
  - Desktop icons are tied to the right computer: dark Windows Store desktop for Main Computer/Neurons, silver Chrome for the two Browsers.
  - Expand hides both sidebars, restore brings them back, and **X minimizes** without ending a session.
  - The "Main Computer" label, "Preview · No live session connected" and **Watching / Take control** must show truthful state. With no live session, Watching shows as preview/not connected and Take control is labelled Preview and inert. Never imply a live feed or control that doesn't exist.
  - The **Output** and Terminal panels show real data when the feed has it, otherwise an honest empty or preview state.
  - Returning from the monitor (Home, Workforce, Back) must not end anything.
  - Do not build or activate remote control, terminal input, network access or new permissions.

## Hard rules (unchanged)
- No `git push`, merge, rebase or PRs. No remote or global git config changes. Never `--no-verify`. Commit locally only.
- No new npm packages, no new Cargo crates, no cloud or paid APIs, no network fetches at runtime for assets.
- Do not modify `src-tauri/icons`, the AGPL-3.0 license, the "based on Roamies" attribution, the `~/Roamies/Data` location logic or its real contents, bundle id `com.kenkai.roamies`, or `C:\Users\amanu\griffin-brain-preview\`.
- `test/qwen-live-validation.test.mjs` stays skipped.
- Keep `safety.mjs`, the sandbox, Core-only model calls, `emergencyStop`, and pass 2's clean-exit behaviour intact.
- Don't touch the Framer project. Don't publish anything.
- PowerShell 5.1 on this machine (no `&&`). Use Git Bash (`C:\Program Files\Git\bin\bash.exe`) for `build.sh` and tests.
- When testing, use a **temporary data dir** (set `ROAMIES_DATA_DIR` to a temp folder for the launched app) so Mike's real chats are never modified. For the "existing chat" test, create one in the temp dir first by sending a message or seeding through the app's own store API.
- Leave no `Griffin.exe` / `roamies-node.exe` running when you finish. Kill only those names, only processes you started.

## Tests
1. `cd showcase/tauri/sidecar && unset ROAMIES_DATA_DIR && npm test`: all pass, qwen stays skipped. Add focused tests only if cheap and deterministic.
2. `cd showcase/tauri/src-tauri && cargo test --release`: all pass.
3. `showcase/tauri/build.sh exe`: success; `src-tauri/target/release/Griffin.exe` has a fresh timestamp.

## Verification on the real built Griffin.exe (HANDOFF section 4)
Drive it with Playwright over CDP as in REPORT.md, using real clicks on real elements. Save screenshots to `docs/design/framer-port/verify-pass3/` (PNG, keep each under ~300 KB), named by step. For every step, record the actual observed result (pass/fail and what you saw), not what should happen.
1. Note the checkout, branch and HEAD; inspect existing routes and state; keep a diff.
2. Open an existing chat (in the temp data dir), type an unsent draft, go to Workforce, select e.g. Neuron 2 and the Output tab, then press **Home**. Confirm the chat ID, messages and draft are unchanged. Reopen Workforce and confirm the selection and tab didn't reset. Press **New** and confirm a different blank chat opens and the old one is still listed and reopens with its history.
3. Settings → Usage & credits gives Usage & storage. Back → Storage lands on the same screen at Cloud storage. Check three blue fill styles, no Preview subtitle, Buy credits inert, and no billing calls. Note which values are real and which are unavailable.
4. Connections → landing matches the mock. Plugins shows API plugins with six Coming soon rows and + Add API inactive. Back, then Custom MCPs → MCPs → GitHub opens "GitHub MCP". Switching STDIO ↔ Streamable HTTP swaps fields. + Add custom MCP gives a blank form. Save is inert. Back and X return correctly. Confirm nothing connects or executes (no new processes, no network requests from these screens, nothing persisted).
5. Monitor: open from the footer, Main Computer (dark Store) and a Browser (silver Chrome), expand (sidebars hidden), restore (back), X minimizes. Check that Watching / Take control and "No live session" read truthfully, and that Output/Terminal panels behave. Return to Home and Workforce without ending anything.
6. Regression: Home brain and greeting, sidebar search/pin, composer, and a real send/reply if a model is available locally; if not, say so. The window never scrolls; only the transcript does.
7. Close the main window and confirm `Griffin.exe` and `roamies-node.exe` both exit (pass 2 behaviour).

## Finish
- Add a "Pass 3" section to `docs/design/framer-port/REPORT.md`: what changed, what is real vs mock vs unavailable, verification results per step with screenshot paths, and what you couldn't verify.
- Commit locally with message `N7.2: Launcher handoff — shared footer, Usage & storage, Connections preview, monitor carry-forward` (a body is fine). Do not push.
- Write `C:\Users\amanu\griffin-pass3-final.txt`: commit hash, files changed, test counts, build result, per-step click results with screenshot paths, the mock/unavailable list, unverified items, and anything still wrong. Be honest; do not claim something passed if you didn't run it.


## ADDENDUM (added during the pass)
Mike added a requirement: **no visible scrollbars anywhere, auto-scroll to newest unless the user scrolled up.** Read and carry out `docs/design/framer-port/pass3/PASS3-ADDENDUM-scrollbars.md` too, before finishing (the element: `pass3/scrollbar-to-remove.png`).


- Also Part B in the same addendum: Workforce roster (Speaker star, pin + pencil on every other row; see `pass3/workforce-roster-pins.png`).


- Also Part C in the same addendum: onboarding/Welcome live 3D logo model (`pass3/griffin-logo.glb`).


- UPDATE: Part C (3D logo) is CANCELLED by Mike and replaced by docs/design/framer-port/pass3/PASS3-PARTD-onboarding-speaker.md. Do not ship the logo GLB in the app.

- UPDATE 2 (7:55 PM): Part D (3D brain on onboarding) is ALSO CANCELLED by Mike. Do NOT put the 3D brain on onboarding; revert any onboarding brain mount and any brain.js/home-brain.js changes made only for it (Home must stay unchanged). Keep the logo GLB out of the app (delete showcase/onboarding/assets/griffin-logo.glb and logo3d.js and their references; docs copy stays). Leave the onboarding hero as the original flat logo for now - a separate follow-up (Part E, interactive Speaker companion) will be briefed later. Finish and commit Parts A (scrollbars) and B (roster) with verification, then stop.

- UPDATE 3 (8:00 PM): the onboarding item is now Part E: docs/design/framer-port/pass3/PASS3-PARTE-onboarding-companion.md (interactive Speaker neuron companion). It will run as its own follow-up; if you are still running, just finish/commit Parts A and B and stop.
