# App Presets
https://linear.app/precision-aii/document/app-presets-8763b17f298b

## Voice Chat

Approved visual baseline for Griffin. Use the final mockup below, not the earlier variations with an empty center, a glass menu button, or a filled Home pill. This is the app’s visual reference; it does not change the backend or replace the separate sidebar motion spec.

<linear-image>{"type":"image","attrs":{"src":"https://uploads.linear.app/7e7eea55-be42-43fa-a383-de2af3a8c700/38aa7dc3-a093-43e0-b4fc-5932283ee153/f467dfba-50c4-4d1b-ae48-aa0e10d8df2d?signature=eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJwYXRoIjoiLzdlN2VlYTU1LWJlNDItNDNmYS1hMzgzLWRlMmFmM2E4YzcwMC8zOGFhN2RjMy1hMDkzLTQzZTAtYjRmYy01OTMyMjgzZWUxNTMvZjQ2N2RmYmEtNTBjNC00ZDFiLWFlNDgtYWEwZTEwZDhkZjJkIiwiaWF0IjoxNzk2Mjk1ODk0LCJleHAiOjE3OTYyOTYxOTR9.MXgNsO6xHGOJ5HzDox6UIZcZOfZ0nKha12FjBdSc5fM","alt":"Approved Griffin voice chat mockup"}}</linear-image>

### Layout and styling

* **Canvas:** Full-height black background. Keep the screen quiet, with no greeting, cards, or extra controls.
* **Top controls:** Menu on the left, Search on the right. Align them at the lower header position in the final mockup and mirror the side insets. Menu is two left-aligned strokes, the upper one longer. Search is a magnifying glass. Both are brighter, thicker, flat light-gray icons with rounded strokes. No glass circle, pill, glow, or border.
* **Voice orb:** Centered cyan sphere, roughly 46% of the width in the reference. Keep the luminous rim, dark navy interior, thin horizontal signal, and single cyan pulse just right of center. No rectangular backing or floor reflection. The still does not specify listening, speaking, or idle animation behavior.
* **Composer:** Wide, low dark rounded bar above the navigation. A white plus on the left, centered gray **Message Griffin** placeholder, and a white outline microphone on the right. Keep a visible gap between the composer and the icon row.
* **Bottom navigation:** Home, Speaker, Web, four-circle grid, left to right. Use four equal columns, 24 pt row side insets, and a 22 pt bottom inset to the 36 pt-high row. On a 392 pt-wide reference that gives about 86 pt between icon centers. Center each icon in a nominal 24 × 24 pt frame. Use the custom Speaker (branched head, two eyes, no mouth) and Web (spiked globe, cyan top-right badge) artwork. The badge target is 6 pt and does not change glyph centering. The prior 60 × 36 pt Home pill is superseded in this preset: Home is a high-contrast gray outline with no filled container. Use the final image to match visible stroke weight and optical size.

### Implementation boundaries

Use real, independently rendered controls and assets rather than making the screenshot a background image. Compare the implemented screen to this mockup at phone width, including control alignment, icon legibility, composer spacing, and the clear space around the orb. The exact app behavior of Search, the four-circle grid, and voice animation is not set by this visual preset. For how the sidebar opens and closes, use the [Transparent Sidebar & Motion Master Document](<https://linear.app/precision-aii/document/griffin-transparent-sidebar-and-motion-master-document-90f961462ee5>). The planned app-wide visual consolidation stays separate.

## iOS: Griffin Chat

**Approved visual reference.** This is the main conversation with Griffin, separate from Agent Chat and the Voice Chat screen above.

<linear-image>{"type":"image","attrs":{"src":"https://uploads.linear.app/7e7eea55-be42-43fa-a383-de2af3a8c700/64cd138a-abd3-40c2-907d-4cc5268ec7f9/8edc4938-3a56-480d-a93c-34813257c29e?signature=eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJwYXRoIjoiLzdlN2VlYTU1LWJlNDItNDNmYS1hMzgzLWRlMmFmM2E4YzcwMC82NGNkMTM4YS1hYmQzLTQwYzItOTA3ZC00Y2M1MjY4ZWM3ZjkvOGVkYzQ5MzgtM2E1Ni00ODBkLWE5M2MtMzQ4MTMyNTdjMjllIiwiaWF0IjoxNzk2Mjk2MDEwLCJleHAiOjE3OTYyOTYzMTB9.r36Z_c1VtvI-lW32aVSupHEtdQ5LjbIU7nbOSLAb3FU","alt":"Approved iOS Griffin Chat"}}</linear-image>

### Header and conversation

* Put the flat Menu and Search glyphs on the left. The title is **G.R.I.F.F.I.N**: bold, uppercase, periods between the letters, and no trailing period. Center the visible title between the right edge of Search and the left edge of the computer pill, not across the full viewport. The approved image shows about 49 px of gap on each side in its 867 px-wide canvas; use equal gaps at other widths.
* Use one dark pill on the right with two separate controls: **Virtual Computer** (laptop outline with the small green indicator in the reference) on the left and **More** (three horizontal dots) on the right. Tapping the laptop opens the virtual computer view. The pill replaces the top waveform; it does not remove the bottom Voice control.
* User messages align right in bright cyan bubbles with neutral white text. Griffin replies align left in dark navy bubbles with pale blue text. Keep the muted reply actions beneath the reply, outside its bubble. Use the screenshot as the visual palette reference and treat its words as example content.
* Keep the **Message Griffin** composer above the tab row, with plus on the left and microphone on the right.

### Bottom navigation

* Left to right: **Home · Speaker · Voice · Browser · Grid**. Voice is the centered waveform between the two Neuron icons. Keep the Browser globe's cyan accent.
* Use five equal-width columns inside 24 pt side insets. At 392 pt wide, each column is about 69 pt. The visible icons share a 28 pt sizing target and one vertical centerline; preserve their artwork proportions. Use separate tappable areas of at least 44 × 44 pt. Do not import the earlier four-column Voice Chat layout into this screen.

## iOS: Agent Chat

**Approved visual reference.** This screen is for the selected agent. “Speaker” is the example display name, not a fixed screen title.

<linear-image>{"type":"image","attrs":{"src":"https://uploads.linear.app/7e7eea55-be42-43fa-a383-de2af3a8c700/d96dd5c3-d091-4811-9bb4-88aa28d5b1c0/b216fea6-6b3b-4334-8fac-eca0a6d9429e?signature=eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJwYXRoIjoiLzdlN2VlYTU1LWJlNDItNDNmYS1hMzgzLWRlMmFmM2E4YzcwMC9kOTZkZDVjMy1kMDkxLTQ4MTEtOWJiNC04OGFhMjhkNWIxYzAvYjIxNmZlYTYtNmIzYi00MzM0LThmYWMtZWNhMGE2ZDk0MjllIiwiaWF0IjoxNzk2Mjk2MDEwLCJleHAiOjE3OTYyOTYzMTB9.hw73iEeWg6dYGmf6dZwY8gZCiZBMWWGpfA94Tfuv198","alt":"Approved iOS Agent Chat"}}</linear-image>

### Header and swipe behavior

* Place the blue branching Neuron artwork above the agent name. Keep the two eyes and no mouth. Put a white edit pencil immediately to the right of the name inside the rounded name control. The pencil opens name editing for the selected agent.
* Keep Menu at top left and the handset control at top right as shown. The Griffin Chat laptop-and-More pill does not belong here.
* The top header remains in place over the chat as it scrolls or swipes underneath. Keep the header background transparent with a light backdrop blur; the chat behind it should still show through. Do not use a full solid panel or blur the foreground avatar, name, pencil, or controls. Use black trim around the name control. The approved image is the visual target; the exact blur amount and swipe motion are not specified by the still.

### Conversation and controls

* Keep the Agent Chat palette distinct: right-aligned bright cyan user bubbles and left-aligned charcoal agent bubbles with white text. The screenshot's messages are examples, not app copy.
* The composer still reads **Message Griffin**, with plus on the left and microphone on the right.
* Bottom row only: **Home · Voice · Browser · Grid**. Use four evenly spaced positions, keep the Browser icon slightly larger for legibility, and do not add a fifth Speaker icon to this row. The Speaker identity is shown in the header.

### Handoff

These are two iOS screen presets, not replacements for the separate Voice Chat preset above or the transparent sidebar motion spec. Build with live controls, not a flattened screenshot. Keep display names, sample text, and green/cyan indicators separate from actual app state. This visual approval does not define or widen any agent permissions. The desktop layout is separate and not specified here.

## Original iOS reference files

These are the exact three files supplied by the owner. The written screen specs above still apply.

### Griffin-Chat-final

Final Griffin Chat reference: balanced title, Search, Virtual Computer and More, and both message styles.

<linear-image>{"type":"image","attrs":{"src":"https://uploads.linear.app/7e7eea55-be42-43fa-a383-de2af3a8c700/180ebe51-9b10-4e81-9e5f-caf3904ea0cd/8705674b-b15d-45db-8876-7b567262c5bf?signature=eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJwYXRoIjoiLzdlN2VlYTU1LWJlNDItNDNmYS1hMzgzLWRlMmFmM2E4YzcwMC8xODBlYmU1MS05YjEwLTRlODEtOWU1Zi1jYWYzOTA0ZWEwY2QvODcwNTY3NGItYjE1ZC00NWRiLTg4NzYtN2I1NjcyNjJjNWJmIiwiaWF0IjoxNzk2MzcxNDQ1LCJleHAiOjE3OTYzNzE3NDV9.BbyZcJDJV6f6wFf0E33yQF7ZghhOAVMm9jJ6FxbPwL0","alt":"Original Griffin-Chat-final"}}</linear-image>

### iso preset

Clean iOS base layout before conversation content: Menu, Search, Message Griffin composer and the five-icon navigation row. Use this for spacing, not as a replacement for the final chat header.

<linear-image>{"type":"image","attrs":{"src":"https://uploads.linear.app/7e7eea55-be42-43fa-a383-de2af3a8c700/dab7131b-a123-4baa-bbee-75a4470f1291/20bee717-c2d5-4808-a1d6-b466013db72a?signature=eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJwYXRoIjoiLzdlN2VlYTU1LWJlNDItNDNmYS1hMzgzLWRlMmFmM2E4YzcwMC9kYWI3MTMxYi1hMTIzLTRiYWEtYmJlZS03NWE0NDcwZjEyOTEvMjBiZWU3MTctYzJkNS00ODA4LWExZDYtYjQ2NjAxM2RiNzJhIiwiaWF0IjoxNzk2MzcxNDQ1LCJleHAiOjE3OTYzNzE3NDV9.kjv79dfOCKzSD1uTaOmWhC6uoYV5ExktAbo92sEen_4","alt":"Original iso preset"}}</linear-image>

### Griffin-Agent-Chat-Polished(2).png

Final Agent Chat reference: renamed-agent control with pencil, translucent header, enlarged Browser icon, and Message Griffin composer.

<linear-image>{"type":"image","attrs":{"src":"https://uploads.linear.app/7e7eea55-be42-43fa-a383-de2af3a8c700/9fdddaed-a782-48f7-bb32-9dac66b400bc/223ff4e8-e106-4bdc-a0e4-9800f052db82?signature=eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJwYXRoIjoiLzdlN2VlYTU1LWJlNDItNDNmYS1hMzgzLWRlMmFmM2E4YzcwMC85ZmRkZGFlZC1hNzgyLTQ4ZjctYmIzMi05ZGFjNjZiNDAwYmMvMjIzZmY0ZTgtZTEwNi00YmRjLWEwZTQtOTgwMGYwNTJkYjgyIiwiaWF0IjoxNzk2MzcxNDQ1LCJleHAiOjE3OTYzNzE3NDV9.CESJQnH-tYRSbHG2WmybO_wS0RUHOfq0Bisf6O6g6pA","alt":"Original Griffin-Agent-Chat-Polished(2).png"}}</linear-image>

### Griffin demo chat: empty state, colors, and follow behavior

* A brand-new Griffin chat starts with an empty transcript. Do not seed, replay, or save sample conversation bubbles. Existing saved conversations still show their actual history when reopened. Optional starter suggestions are outside the transcript and can prefill the composer; they never appear as sent messages until the user sends one.
* Draw the user’s real message right-aligned in the approved bright cyan bubble with neutral white text. Draw Griffin’s actual reply left-aligned in the approved dark navy bubble with pale blue text. Use the original Griffin chat screenshot for colors; its words are examples only. Do not substitute the Agent Chat charcoal palette.
* After Send, show the user message immediately. If Griffin is genuinely generating a reply, show the approved [Thinking Orb](<https://framer.com/m/Thinking-Orb-Nm9AlJ.js@u6HnPqeXzJRXlXpXm1br>) as the chat-only **Thinking…** indicator in the reply position, never on idle and never as a saved message. Replace it with the real response when available. Do not invent a reply on failure. Do not use the component’s Listening variant; **Hearing…** belongs to the separate voice interface.
* Keep the composer anchored and the app viewport still. Messages flow upward as new ones arrive. No always-visible scrollbar and no page scroll; once the thread overflows, only the transcript scrolls internally. Follow incoming content when already at the latest message. If the user scrolls up, leave them there and offer a jump to the latest message.
* Demo check: open a fresh chat, see no fake history, send a real message, verify both bubble colors and reply behavior, then reopen the saved conversation and see only the actual messages.

### Griffin reply actions and emoji reactions

Below each completed Griffin reply, outside the bubble, use the approved five-icon order: **Copy, Thumbs down, Share, Read aloud, …**. Match the muted rounded outline style to Griffin’s theme. Tapping **…** opens an emoji reaction picker for that specific reply, not a generic menu and not the Thinking animation. Choosing an emoji attaches it as a reaction to the reply; it does not send a new chat message. The reply actions are separate from the chat activity indicator and the voice Hearing state.