# Griffin Desktop — Linear requirements (consolidated)

**Authority:** The live Framer draft at `https://framer.com/projects/SRrWuNRMjoucctVoPkeQ` wins over Linear mockups, screenshots, Figma, or older examples when they disagree. These Linear docs still bind behavior, permissions, and chat lifecycle that the draft does not redefine. Mike’s port rule: replace **all** old visuals except the live 3D brain, which keeps its centered Home spot.

Times below are America/Toronto (EST, UTC−5). Raw Linear markdown is in `/workspace/griffin-framer-port/linear-raw/`.

---

## Documents read in full

| Doc | Slug / updated (EST) | What it is |
| --- | --- | --- |
| App Presets | `8763b17f298b` · Dec 4, 2026, 3:11 AM | iOS Voice / Griffin Chat / Agent Chat visuals; Griffin text-chat empty state, bubble colors, Thinking Orb, reply actions |
| G.R.I.F.F.I.N — Desktop Version | `1ac307c4e8f9` · Dec 3, 2026, 8:15 AM | Older approved desktop Agent Chat mockups (visual reference only; superseded by the Framer draft) |
| Desktop Design Backend | `e681cc6698a6` · Dec 3, 2026, 3:39 PM | Home, chat, sidebar, brain, and Agent Chat **behavior** and wiring |
| Transparent Sidebar & Motion | `90f961462ee5` · Dec 3, 2026, 3:19 AM | Sidebar motion reference (older glass treatment; later docs + draft override the panel fill) |
| Complete Conversation Handoff | `0ac9ce871b56` · Dec 3, 2026, 10:21 PM | Design conversation record: Home, menu, Workforce, Virtual Monitor, build status |
| Workforce Blueprint & Workplace Design | `c5035cf95e00` · Dec 4, 2026, 3:01 AM | Roster, one Workplace page, Group/Personal/Output, operating model |
| Grok Bot Workflow & Workforce Master Spec | `d7f80e89023b` · Dec 4, 2026, 3:00 AM | Workflow, UI contract, access rules, demo acceptance |

Related docs referenced but **not** in this brief: Workforces & Speakers master (`74a701f11eb3`), Master Security (`84081838b6dc`), Neural Workspace / Living Neural Graph, Icons.

---

## Consolidated visual and behavior requirements

### Home and the 3D brain

- Black Home canvas. Title **G.R.I.F.F.I.N** (dots between letters, no trailing period).
- Keep the **centered black workspace between the title and the greeting** for the **live 3D point-cloud brain**. Pull the camera back so the whole model is visible, with room to zoom in/out by scroll/pinch. Do not substitute a still of the brain. The sidebar must overlay the workspace without moving, resizing, or resetting the camera.
- Greeting, shortcut row, and slim **Message Griffin** composer stay grouped near the bottom (plus on the left, mic on the right). Do not put Home back on the shortcut row.
- Entering a text conversation uses a **clean black chat area** (brain not shown behind messages).
- Shortcut wiring (behavior, not a redesign): Images opens local import (attach to draft only); Music/Movies stay visible and disabled until providers are chosen; Neuron / waveform / web globe / four-circle grid open Agents / Live Voice / Browser Research / tools list. Composer mic is dictation, not Live Voice. Opening a tool is not permission to run it. Code stays off the row until a Griffin coding workspace exists.
- Virtual Computer (monitor outline, not a laptop) must actually open the Virtual Monitor. Settings/theme persist separately from chat. Ellipsis is an existing context menu — do not invent items.

### Griffin chat

- New chat starts **empty**. Do not seed or save sample bubbles. Restored chats show only real history.
- Save the user message **locally first**, then start the Core reply. Restore by a stable per-conversation sequence, not model-event arrival order.
- **User bubble:** right, light cyan **`#05acec`**, white text. **Griffin bubble:** left, dark navy **`#032236`**, pale blue / icy text (`#a9dfff` in the draft). Filled bubbles. Role comes from the saved sender, not from the text.
- On a real pending reply, show the approved Thinking Orb ([Framer module](https://framer.com/m/Thinking-Orb-Nm9AlJ.js@u6HnPqeXzJRXlXpXm1br)) on the left with **Thinking…**. Use the Reasoning variant. Do **not** use Listening / Hearing… (that is voice). Do **not** copy the Framer demo’s 2.3s fake reply timer. Stop the orb on completion, cancel, or failure. A model error must not erase the user message or invent a reply.
- Under each completed Griffin reply, outside the bubble, muted outline actions in this order: **Copy, thumbs-down, Share, Read aloud, …**. `…` opens an emoji reaction picker for that reply only (not a generic menu, not a new message).
- Only the transcript scrolls. Composer and chrome stay fixed. No whole-window scroll, no always-visible scrollbar. Follow new messages when the reader is already at the bottom; if they scroll up, leave them there and offer a jump to latest.
- Reuse the existing local chat store and Core/Ollama path. New + Chats: create on first send; reopen after restart. Pinned is a shortcut to the **same** conversation ID, not a copy. Search is local (titles and message text), no model call or paid credits. Keep Griffin chats separate from temporary worker workspaces and their wipe rules.

### Sidebar (desktop menu)

- One retractable left panel, full-height, edge-aligned. It must not push or shrink the workspace.
- Nav (Framer + later Linear): **Search** at the top, collapse control, then **Home, Workforce, Projects, Connections, More**. Workforce uses the four-circle icon and **replaces** the old standalone Speaker destination. **Pinned** above **Chats/Recents**. Footer: **New**, Virtual Monitor, Settings, account. Mouse-wheel only the sidebar list; footer and workspace stay put.
- Motion (from the sidebar doc, timings are observed from a reference clip, not hard-coded): open ~1.8–2.0s (backdrop/blur first, then nav slides in from the left, footer later); close ~1.1s (footer first, then nav exits left, blur clears). Prefer reduced-motion. Exact easing is to be calibrated visually.
- **Panel fill conflict — draft wins:** the older motion doc asked for translucent glass over the live brain. The later handoff and the live draft use a **solid charcoal `#151515`** sidebar, with blur on the dimmed backdrop (`blur(13px)` default, `rgba(0,0,0,.23)`) and Liquid Glass only on approved controls/composer. Do not restore the rejected full-panel glass tint.

### Workforce / Workplace

- **One Workplace view.** Opening Workforce selects the **pinned Speaker first**. Four Worker Neurons + two Browser Neurons. Selecting an agent updates header and content **without replacing the shell**.
- Roster labels in the **live draft** are Speaker, Neuron 1–4, Browser Neuron 1–2 (not the older job-title mockup: Assistant, Research Manager, …). Draft wins.
- **Group Chat:** named senders and recipients in a normal chat (sender → @recipient, attachments). Sample conversation is preview-only. Follow new events only when already at the bottom.
- **Personal:** first-person work log of the selected agent (“I,” not “we”). Read-only for workers.
- **Output:** compact, flowing, timestamped input/output history; **no composer**.
- Right inspector stays **Activity / Terminal / Library** (draft). Suggested / Rules, Risk Profile, Personality / Model / Voice / Language, and Main Computer are present; Voice is for Speaker, not worker Neurons.
- Do **not** turn Neurons into direct chat or voice assistants. Speaker commands (`/revise /redirect /question /permissions /showreasoning /proof`) are routed requests, preview-labeled where unwired. Permissions never grants extra access.
- Operating model (behavior, not visuals): User → Griffin → Core → permanent Speaker → assigned Neurons → Speaker review → Griffin → user. Temporary Neurons stop after accepted handoff; Browser Neurons are research-only, 12-hour sign-out, no silent sign-in, isolated from the shared Worker computer. Task IDs `WF#-S##-T##-W#`; Delta State Cards; Revise vs Discard & Replace; Core enforces access.

### Neuron visuals

- Replace old Worker and Browser artwork **everywhere** it appears (roster, chat avatars, headers, inspector, Virtual Monitor headers).
- Bundle the official transparent animated WebPs, preserve animation and alpha, no baked-in caption or background:
  - Worker: `https://framerusercontent.com/images/OaCmHDq2Dl8ymp2XD36WbcNrgqs.webp`
  - Browser: `https://framerusercontent.com/images/C2M3zHUXn0sqs6FywM6KhviZ4.webp`
- Leave Griffin, Speaker, and navigation icons alone. The Framer draft already points Worker/Browser at those URLs and keeps a separate Speaker webp.

### Virtual Monitor

- Monitor icons must **actually open** it (Home pill and Workplace footer / inspector computer row).
- Dark Windows Store desktop for the **shared Worker / Main Computer**; silver Chrome desktop for **both Browser Neurons**. Switching computers must not silently show another agent’s feed.
- Normal view keeps both sidebars. **Full screen hides both sidebars**; restore brings them back. **X minimizes, it does not close.** Minus: expanded → normal, normal → minimized. Escape returns to normal. Picture-in-Picture is a view only, never a permission grant.
- **Watching** is read-only and default. **Take control** is a distinct mode; the app must not pretend to control a live computer if no session is connected (draft shows “Control mode · Preview” and “No computer is connected to this preview.”).
- Right monitor inspector: **Connections / Output / Terminal**. Label preview/static states honestly. Top center of the screen chrome stays reserved for the agent avatar/animation.
- Preserve visual prototype for unwired functions and label them.

---

## Conflicts (Linear vs Linear, and vs the Framer draft)

Draft wins in every visual disagreement.

1. **Sidebar surface:** translucent glass over the brain (Sidebar & Motion, Dec 3 3:19 AM) vs solid charcoal `#151515` plus selective Liquid Glass (Handoff Dec 3 10:21 PM and the live draft). Use the draft.
2. **Roster names:** Desktop Version mockup uses job titles (Assistant, Research Manager, Engineering / Media / Communications / Operations Manager) and an empty “How Can I Help You?” agent pane with Activity/Library and Create a Project. The live Workplace uses Neuron 1–4 / Browser Neuron 1–2, Collective Group Chat, and Activity/Terminal/Library. Use the draft.
3. **Inspector tabs:** Desktop Version = Activity + Library (no Terminal). Later docs and the draft = Activity / Terminal / Library.
4. **“Computer views come later”** in an earlier Blueprint subsection is superseded by the same doc’s later note and by the Framer Virtual Monitor.
5. **Worker count:** older PDF / grouped illustration showed five regular + one Browser. Written decision and the draft: **four regular + two Browser**, Speaker outside the six.
6. **Griffin vs Agent bubble palette:** iOS Agent Chat used charcoal agent bubbles. Desktop Griffin chat is `#05acec` / `#032236`. Workforce Group Chat in the draft uses dark `#111b24` team bubbles with `@` mentions — not the Griffin user/assistant pair.
7. **Framer preview timer:** Home preview code invents a mock reply after 2300 ms. Linear and Mike forbid porting that; drive the orb from real reply events only.

---

## Embedded Linear images

Signed `uploads.linear.app` URLs in the docs are short-lived JWTs. Direct download got **401** for 10 of 11 assets. Only one still-valid signature succeeded:

- Saved: `/workspace/griffin-framer-port/linear-images/1ac307c4e8f9_01_db1aba62-faf.png` — “Final Desktop Agents tab preview” (older job-title / empty-state mockup; **not** the live Framer Workplace).

Failed (expired signatures): Desktop Version active-conversation styling; Neuron motion MP4; App Presets iOS Voice/Chat/Agent stills; Workforce Blueprint PDF `Griffin_Autonomous_Workforce_Master_Blueprint(1).pdf`; Desktop Design Backend bubble-color reference. Re-fetch from Linear while signed in, or use `extract_images` after a fresh `get_document`, if those stills are needed. The live Framer draft and its canvas screenshots supersede them for the port.
