# Griffin Desktop — Framer draft spec (read-only)

**Project:** Griffin Desktop · Framer Component Preview  
**URL:** https://framer.com/projects/SRrWuNRMjoucctVoPkeQ  
**Session:** `mmAP7T` (reused; not re-opened). No tree mutations.  
**Rule:** This draft is the visual source of truth. Replace all old app visuals except the live 3D brain, which keeps its centered Home spot. Do not embed Framer at runtime; port the visual layer into the existing Windows app.

Inspected in the tree and in source: pages Home `/` and Workforce `/workforce`, code files, external components, and current-canvas screenshots. Virtual Monitor **window states** were not switched on the canvas (that would require writing instance props). Full Virtual Monitor layouts were taken from the draft’s official desktop art, which already shows the approved chrome.

---

## 1. Sitemap, pages, components, code

**Pages**

| Page | ID | Path | Canvas |
| --- | --- | --- | --- |
| Home | `augiA20Il` | `/` | Desktop breakpoint `WQLkyLRf1`, **1672 × 800**, fill `#000000` |
| Workforce | `tRowuDIOu` | `/workforce` | Desktop `JKh7POJNN`, **1919 × 800**, fill `#000000` |

No other pages, design pages, or canvas components. No color/text style tokens in the project.

**Home structure (inside “Original Griffin desktop template”)**

- `Full-width black 3D workspace backdrop` — empty black field reserved for the live brain
- `Codigo · original linked Framer component` (`AIChatPrompt`, `oknfV74Px3ncd10wpZ64`) — 672 × 250, underlay
- `Griffin retractable glass sidebar` — `GriffinGlassMenu.tsx`
- `Home greeting and slim composer preview controls` — `GriffinHomePreviewControls.tsx`
- `Virtual Monitor link positioning` → clickable `Virtual Monitor · Click to open page` (68 × 51 pill)
- Off-canvas (cannot screenshot: not on a breakpoint): Thinking Orb instance `ipdN4Wkh_` (164 × 40, component `TvHTpsdd1xlAl52a43GB`); Workforce preview slot `mcSfB8jmY` (SpeakerChatReference)

**Workforce structure**

- `Speaker Chat template` hosts `SpeakerChatReference.tsx` (full bleed) plus a Codigo composer underlay (43% × 235)

**Code files**

- `GriffinGlassMenu.tsx` — Home sidebar, Settings/Customize, Workforce slot, monitor open
- `GriffinHomePreviewControls.tsx` — Home chrome, greeting, composer, Griffin chat, Thinking Orb slot, reply actions
- `SpeakerChatReference.tsx` — Workplace, roster, Group/Personal/Output, inspector, Virtual Monitor

**External components**

- `Thinking Orb` (`TvHTpsdd1xlAl52a43GB`) — use Reasoning / **Thinking…** only
- `AIChatPrompt` / Codigo (`oknfV74Px3ncd10wpZ64`) — original linked composer motion, visual underlay
- `GlassSideMenu` (`lKNWyYkKZIeO76X5scB1`) — listed, not the Home sidebar implementation (that is `GriffinGlassMenu`)

---

## 2. Tokens (exact values from the draft source)

### Color

| Token | Value | Use |
| --- | --- | --- |
| Page / chat canvas | `#000000` | Home and Workplace backgrounds |
| User bubble | `#05acec` | Right; text `#ffffff` |
| Griffin bubble | `#032236` | Left; text `#a9dfff` |
| Sidebar / rail | `#151515` | Home drawer and Workplace agent rail (`railColor`) |
| Sidebar text | `#ececec` / `#f3f3f3` / `#f5f5f5` | Nav and icons |
| Backdrop dim | `rgba(0,0,0,.23)` | Home menu overlay |
| Footer / glass pill fill | gradient on `#1a1a1a`, border `#4b4b4b` | New / VM / Settings |
| Workplace ink / muted | `#f4f5f6` / `#a9acb1` | Body and secondary text |
| Group Chat bubble | `#111b24`, text `#edf3fa`, mention `#50d6ff` | Team messages |
| Speaker name | `#a3daff` | Group Chat sender + slash-commands |
| Reply actions | `#a9adb1` | Under Griffin replies |
| Thinking pill | bg `#1c1c1c`, text `#d4dbe2` | Orb + “Thinking…” |
| Jump-to-latest | bg `#17222e`, border `#344453`, text `#edf5ff` | When user has scrolled up |
| Accent / online | `#29ed83` (Home VM pill), `#2ccd67` (Connections) | Status dots |
| Account avatar | `#5b6874` | “M” footer chip |
| Send button | bg `#dcefff`, icon `#102438` | Home composer, appears when text is present |

### Glass / blur / radii

- Home menu backdrop: `backdrop-filter: blur(13px)` (control default `blur`, range 0–28).
- Liquid Glass (`GlassSurface` in Home and Workplace cards): `backdrop-filter` blur 10px, or a Chrome-only displacement lens (`feDisplacementMap` scale 19 + blur 7px). Fill `linear-gradient(155deg, rgba(240,248,255,.15), rgba(141,156,177,.055) 37%, rgba(16,24,36,.24) 74%, rgba(210,229,255,.09))`. Border `1px solid rgba(231,240,255,.22)`. Inset highlight shadows. Used on Menu, Search, the Virtual Computer + More pill, and the composer shell. Composer radius **27px**; menu button radius **10px**; search radius **20px**; VM pill radius **26px**.
- Footer control cluster (sidebar and Workplace): 43px tall, radius **24px**, `backdrop-filter: blur(10px)` on the Home footer, gradient `178deg` white→`#1a1a1a`, inset highlights.
- Chat bubbles: radius **22px**. Reply action buttons 36×36, radius 7. Emoji picker radius 17, bg `#121c2a`.
- Group Chat bubbles: radius **12px**. Speaker command box: radius 30, bg `#1d1d1d`.
- Workplace cards: radius 16 with the same glass treatment.

### Type and type sizes

- UI shell: **`Inter, system-ui, sans-serif`**, 14px on Workplace and Virtual Monitor.
- Home greeting (typed preview): **`Georgia, serif`**, 35px, `#f4f4f4`. Screenshot resting copy is “How Can I Help You?” (control default headline is “What are we building today?”).
- Composer field: Georgia 20px, `#f4f4f4`, placeholder `#b5b5b5`. Chat transcript: Inter 17px, line-height 1.45. “Thinking…” 14px.
- Sidebar search field: Inter 16px. Settings rows ~13.5px.
- Slash commands: `14px ui-monospace, monospace`, `#a3daff`.

### Layout / widths

- Home artboard: **1672 × 800**. Chat column: `min(760px, calc(100% - 52px))`, top 116 / bottom 123. Composer: left 32.3%, width 35.4%, height 54, bottom 52. Shortcut+greeting sit above it; the center is empty black.
- Home sidebar drawer: **292px** wide (`maxWidth: calc(100% - 20px)`), full height, left-aligned. Open trigger 44×44 at top 12, left 15 (transparent hit target over the glass menu button).
- Workplace left rail: **20.84% width, min 204px**. Main column starts at `left: max(20.84%, 204px)`. Right inspector: `right: max(16.62%, 230px)` when open. Font 14px Inter. Overflow hidden on the shell (no whole-window scroll).
- Virtual Monitor normal grid: `minmax(176px, 18%) | 1fr | minmax(218px, 19%)`, 16px gap, 10px padding. Expanded: single column, no sidebars. Desktop crop aspect ~883×511 (Browser) / 880×507 (Worker) from 1536×729 source art.

### Motion (Home sidebar, from `GriffinGlassMenu`)

Ease: `cubic-bezier(.22,.65,.25,1)`. Open: backdrop 0.55s; nav `translateX(-100%)→0` at 0.70s with 0.20s delay; footer opacity 0.60s with **1.35s** delay. Close: footer 0.15s, nav ~0.8–1.0s, visibility hidden after 1.1s. Honors `prefers-reduced-motion`.

---

## 3. Home and Griffin chat

**Empty Home (current canvas / `home-desktop.jpg`):** black field; glass Menu + Search at top left; centered **G.R.I.F.F.I.N** title (from a chrome/title bitmap, `gjrYUjSfd8HFCc3SI2dMVMsOHs.png`); glass Virtual Computer + More pill at top right, green `#29ed83` badge on the monitor; large empty center (**brain slot**); greeting; seven shortcut glyphs; glass **Message Griffin** bar with + and mic.

The 3D brain is **not** in the Framer file. A named backdrop frame holds the space. Port the live renderer into that center, pulled back, zoomable; do not flatten a still into the app.

**Active Griffin chat:** sending a message hides the greeting/shortcuts and fills the center with a black transcript. User right `#05acec` / white; Griffin left `#032236` / `#a9dfff`. Pending: Thinking Orb (164×40 slot) + “Thinking…”. Completed Griffin replies get Copy, Thumbs down, Share, Read aloud, … (emoji set 👍 ❤️ 😂 😮 🙌 🔥). Transcript is the only scroller; “Latest message” appears if the reader is not at the bottom.

**Do not port:** the preview’s `setTimeout(..., 2300)` mock reply, or the Orb’s Listening state. `previewConversation` (legacy sample chat) is hidden and unused.

Window chrome in the Home bitmap is decorative. The Windows app already has its own title bar.

---

## 4. Sidebar

Closed: only the glass Menu/Search (and the rest of Home) are visible. Open: dim + blur overlay; solid `#151515` drawer 292px.

Rows: **Home, Workforce, Projects, Connections, More**. Search replaces the title when focused and filters lists. **Pinned** then **Chats** (preview titles are placeholders). Footer glass cluster: **New**, Virtual Monitor (opens Monitor), Settings (in-preview settings/customize only), account “M”.

Workforce click fills the Home shell with the `workforceView` slot (SpeakerChatReference) rather than navigating away, if that slot is wired; `workforceLink` also exists as a page link to `/workforce`.

Settings/Customize in this file are **preview-only** (“not connected”).

---

## 5. Workforce / Workplace

One shell. Speaker is pinned and selected first (`active === -1`). Roster, in order:

1. Speaker (editable name + pencil)
2. Neuron 1–4 (`Worker` artwork)
3. Browser Neuron 1–2 (`Browser` artwork)

Selecting a worker switches the header and sets the center tab to **Personal**; selecting Speaker returns to **Group Chat**. The shell (rails, header, inspector) stays.

Center tabs: **Group Chat | Personal | Output**.

- **Group Chat / Collective:** named sender, `@recipient`, `#111b24` bubbles, optional attachment chip. Preview copy is a sample research-report conversation.
- **Personal:** first-person work-log lines for the selected agent.
- **Output:** compact timestamped history, no composer. Event colors: request `#6cb7ff`, result `#79dec8`, handoff `#edc675`.
- Speaker-only command box: `/revise /redirect /question /permissions /showreasoning /proof`, plus a + menu (attachments / model, preview-only).

Right inspector: **Activity / Terminal / Library**, Suggested (Speaker/Neuron Rules), Risk Profile High/Medium/Low (default High, with Permissions on Speaker), Personality / Model / Voice / Language, **Main Computer · Asleep** (opens Monitor). Terminal preview is labeled “Windows PowerShell · Read-only · Sample”. Voice is omitted for regular Neurons in the non-monitor inspector.

Left footer: New (disabled, labeled unwired), Virtual Computer (opens Monitor), Settings (disabled), account. Search field and collapse glyph sit at the top of the rail.

---

## 6. Neuron loop assets (already referenced by the draft)

`SpeakerChatReference` artwork map:

- **Speaker:** embedded `data:image/webp;base64,...` (leave as-is)
- **Worker:** `https://framerusercontent.com/images/OaCmHDq2Dl8ymp2XD36WbcNrgqs.webp`
- **Browser:** `https://framerusercontent.com/images/C2M3zHUXn0sqs6FywM6KhviZ4.webp`

Used in the roster, Collective avatars, header, and Virtual Monitor top-center avatar (Worker vs Browser by computer type). Bundle the same files in the Windows app. Do not replace Speaker, Griffin, or nav icons.

---

## 7. Virtual Monitor

Opened from: Home VM pill, Workplace footer monitor, inspector “Main Computer” / “Computer” row (`setMonitorOpen(true)`). Those controls are wired in the draft.

**Desktops**

| Computer | Art | Crop inside 1536×729 source | Label in switcher |
| --- | --- | --- | --- |
| Main Computer / any Worker | `zA2BrnvPa215GVoo1IDMuhDlA.jpeg` | x 325, y 116, 880×507 | “Shared Neuron computer” — dark desktop, Windows Store on the taskbar |
| Browser Neuron 1 or 2 | `eHxp0MMJudNIaa6zrbAdYb0s8.jpeg` | x 325, y 115, 883×511 | “{name}’s isolated computer” — silver desktop, Chrome on the taskbar |

Full source frames (which already show the approved chrome) are saved under `/workspace/griffin-framer-port/framer/virtual-monitor-*.jpeg`.

**Window states** (`monitorWindowNext`):

- **Normal:** both sidebars (Griffin menu 18% / inspector 19%). “‹ Back to Workplace”. Watching / Take control under the screen.
- **Full screen (`expanded`):** both sidebars hidden; avatar stays top-center; desktop widens; chrome “Exit full screen” / “Minimize to normal view” / “X: minimize monitor”. Escape → normal.
- **Minimized:** `#151515` screen with **Restore Virtual Monitor**, optional Picture-in-Picture (labeled preview), Back. **X minimizes; it does not close.**

**Watching vs Take control:** default `watch = true`. Watching is read-only. Take control sets `watch = false` and shows a “Control mode · Preview” badge on the desktop. Connections toggles, “Add connection”, “Reset computer”, and PiP are preview-only and say so. Copy on the inspector: “No computer is connected to this preview.” / “No live session connected.” Do not port this as a live session.

Right tabs: **Connections / Output / Terminal**. Computer switcher: Main Computer, Browser Neuron 1, Browser Neuron 2 (resets to Watching).

---

## 8. Screenshots saved

All under `/workspace/griffin-framer-port/framer/`:

| File | What it shows |
| --- | --- |
| `home-desktop.jpg` (1672×1200; art is 1672×800 with extra screenshot padding) | Home empty state, brain slot, greeting, shortcuts, composer, VM pill |
| `workforce-desktop.jpg` / `workforce-speaker-chat.jpg` (1919×1200) | Workplace, Speaker selected, Group Chat, Activity inspector |
| `workforce-group-chat-capture.jpg` | Same state, tighter capture |
| `home-virtual-monitor-link.jpg` | Home VM + More pill only (68×51) |
| `virtual-monitor-worker-dark-windows-store.jpeg` | Normal VM, dark Windows Store desktop, both sidebars, Watching |
| `virtual-monitor-browser-silver-chrome.jpeg` | Normal VM, silver Chrome desktop, Browser Neuron 1, Watching |

**Not screenshotted on the live canvas** (read-only: would need to set `previewOpen`, `previewPending`, `previewState`, `virtualMonitor`, `inspectMonitorFocus`): Home sidebar open, Griffin chat + Thinking Orb, Personal, Output, Library, Plus menu, VM full screen / minimized / Take control. Those states are fully specified from source above. Off-canvas Thinking Orb and Workforce preview instances are not in a breakpoint, so `api.tree.screenshot` refused them.

---

## 9. Draft vs Linear (draft wins)

- Solid `#151515` sidebar, not the older full-panel glass drawer.
- Roster is Neuron 1–4 + Browser Neuron 1–2, not the Desktop Version job titles.
- Inspector is Activity / Terminal / Library, not Activity / Library only; no “Create a Project / Temporary / Permanent” block in the live Workplace inspector (that remains a Linear backend behavior note, not this visual).
- Griffin chat hexes are explicitly `#05acec` / `#032236`.
- Virtual Monitor is built and openable in the draft, with the two desktop variants and window chrome described above.
- Framer’s 2300 ms mock reply is **preview-only** and must not be copied into the Windows app.

Local copies of the three code files (SpeakerChat split around the embedded Speaker webp) are in `/workspace/griffin-framer-port/framer-source/`.
