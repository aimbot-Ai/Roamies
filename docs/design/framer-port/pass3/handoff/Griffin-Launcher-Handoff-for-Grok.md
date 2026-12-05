# Griffin Launcher Handoff for Grok
**Task:** Port the approved Griffin visuals and navigation into the existing Windows launcher. Framer is a design reference, not the launcher runtime. Use native components in the launcher's existing stack. Work in the correct existing checkout, preserve working data and behavior, and do not deploy or push live without a separate instruction.

## 1. Read these first

- [Griffin desktop Framer draft](https://framer.com/projects/SRrWuNRMjoucctVoPkeQ): primary reference for the existing shell, Home, Settings, Workforce, and Virtual Monitor. Unpublished. Use existing component and page structure as reference; don't embed Framer.
- [App Presets](https://linear.app/precision-aii/document/app-presets-8763b17f298b): visual and interaction references, including the original iOS chat assets.
- [Complete Conversation Handoff](https://linear.app/precision-aii/document/griffin-complete-conversation-handoff-design-workforce-and-virtual-0ac9ce871b56): overall designs and what is a mock versus a confirmed build.
- [Workforce Blueprint & Workplace Design](https://linear.app/precision-aii/document/griffin-workforce-blueprint-and-workplace-design-c5035cf95e00): agent views, role boundaries, and monitor behavior.
- [Knowledge, Research & Effort Modes](https://linear.app/precision-aii/document/griffin-master-spec-knowledge-research-and-effort-modes-2833f6d6feef) and [Master Architecture & Research](https://linear.app/precision-aii/document/griffin-master-architecture-and-research-document-2addeaee6935): reference for keeping effort modes, permissions, storage, and memory behavior separate. Not authorization to implement all pending backend proposals.

**Source priority:** Use the latest approved assets and notes below for the changes in this handoff. If an older screenshot or document differs, preserve the latest decision rather than silently combining conflicting designs. If access to the draft is blocked, use the supplied assets and report what you could not verify.

## Included visual references

- `Connections-Landing.png`: the latest screenshot supplied by the owner.
- `Griffin-API-and-MCP-Preview-v2.png`: the approved catalog and MCP form styling. Do not activate API setup.
- `Griffin-Usage-and-Storage.png`: final standalone Usage & storage visual, with three blue bars and no Preview subtitle.

## 2. Apply these latest changes

### Shared footer: New · Home · Monitor · Settings
- Add the white Home icon immediately beside Monitor in the existing glossy bar, keeping the account avatar separate. Match the same order in Griffin and Workforce. Keep the existing shell.
- **Home returns to the current Griffin conversation: same conversation ID, history, and unsent draft.** It must not create a chat, clear the composer, cancel a Workforce run, or reset the selected Workforce view just because the user navigates away. If there is no current conversation, show the ordinary Griffin Home.
- **New starts a fresh chat.** Keep the old conversation where the app normally stores it. An existing plus should do this only if it is the **New chat** control. Do not repurpose attachment or agent-add plus buttons.
- Monitor and Settings retain their existing actions. Settings remains an in-sidebar view, with a contextual Back control. If the launcher already supports persistence, use its existing active-chat store, not Framer's demo/session-only logic.
- **Framer status:** the new footer was saved and visually rendered in both Settings and Workforce. Interactive clicks were not verified in Framer Play. [Workforce render](https://framerusercontent.com/screenshots/on-demand/e349ce2c-6aa0-414f-bdc8-fc3c6ddb53d7.jpg).

### Settings → Usage & credits
- Clicking the gear opens Settings in the current sidebar. **Usage & credits** opens **Usage & storage** in that sidebar. **Storage** stays in the list as a shortcut to **Cloud storage** in the same screen, not a competing destination. Back goes to Settings.
- In order: **Agentic usage limit** (5-hour and weekly), **Cloud storage** (one total meter plus Documents/Images), **Usage resets**, **Credits**. All three meter fills are blue; tracks are neutral gray. No “Preview” or “Sample data” subtitle in the UI.
- The shown figures and reset date are design data. Wire real counters only if the existing app has authoritative values. Otherwise use an honest unavailable state for a live build, or keep fixture values explicitly scoped to a demo build. Do not implement a new billing, reset, or purchase flow here. The architecture notes distinguish the standard 10 GB cloud quota from a developer account; do not hard-code a 10 GB quota for everyone.
- **Framer status:** combined page saved and rendered; launcher behavior and live data are not verified. [Current Usage & storage render](https://framerusercontent.com/screenshots/on-demand/4b969b84-5740-4a75-83f3-9d7dcbc1fd5f.jpg). The packaged standalone image is the tighter mobile-style visual reference.

### Connections: use the attached mock, not just Framer
- **Connections was not applied to Framer.** Use the supplied screenshot as the landing page for the main sidebar’s Connections entry. It shows the centered Connections header and close X, **Permissions / Ask before changes**, a white-puzzle **Plugins** card, **Custom MCPs**, then **Added**, **Search connections**, and the empty state **No connections added**.
- Use that screenshot for the landing screen and the approved API/MCP preview for the next views. **Plugins → API plugins:** Figma, Framer, GitHub, Gmail, Google Drive, Linear are visual catalog entries only, labeled **Coming soon**, not connectable. Keep **+ Add API** in the design but inactive. No API setup screen in this pass.
- **Custom MCPs → MCPs:** use the same six entries for this personal catalog. Provider rows open a provider-named setup preview. **+ Add custom MCP** opens the same form blank. Include Name and transport (**Streamable HTTP** with server URL, or **STDIO** with command, arguments, environment variables, passthrough names, and working directory). Forms are visual only: no real endpoints or commands prefilled, no credentials, no execution, no persistent Save, no connection. These catalog entries are not a claim that each company offers an official MCP.
- Permissions and Added should reflect existing authorized app state where available. Do not change permission policy or place mock entries in Added. The main Connections page is not the Virtual Monitor’s separate Connections panel.

## 3. Carry forward the approved desktop behavior

- **Home/chat:** use the draft’s black shell and approved assets, preserving the intended live 3D brain placement in Home where available, not a pasted screenshot. New conversations start with no prerecorded history. User bubble is bright blue on the right; Griffin bubble is dark navy on the left (Framer colors: #05ACEC and #032236, Griffin text #A9DFFF). Keep existing real sessions, search, pin/unpin, model routing, and the message composer. Only the transcript scrolls when content overflows, not the entire window. Don't force-scroll users who are reading older messages.
- **Thinking indicator:** use the [approved Thinking Orb](https://framer.com/m/Thinking-Orb-Nm9AlJ.js@u6HnPqeXzJRXlXpXm1br) look in the chat response lifecycle, not its Listening variant. In the launcher, tie it to actual pending state and remove it when the reply resolves, errors, or is cancelled. Preserve the completed reply action row (copy, feedback, share, read aloud, emoji menu) and don't label unwired actions as working.
- **Workforce:** retain the pinned Speaker, four regular Neurons, and two Browser Neurons within one Workplace page. Preserve Group Chat, Personal, and Output, and the existing Activity / Terminal / Library rails. Group Chat identifies who sent a message and whom it was for; Personal shows the selected agent's work log; Output is the compact input/output history, not another chat composer. Keep the Speaker's command area and do not give regular Neurons direct chat/voice. Approved transparent, no-text animation references: [regular Neuron](https://framerusercontent.com/images/OaCmHDq2Dl8ymp2XD36WbcNrgqs.webp) and [Browser Neuron](https://framerusercontent.com/images/C2M3zHUXn0sqs6FywM6KhviZ4.webp). Bundle permitted assets locally rather than making the launcher depend on a live Framer embed.
- **Virtual Monitor:** keep the desktop icons linked to the correct virtual computer. Use the dark Windows Store desktop for regular Neurons, silver Chrome desktop for the two Browsers. Keep real controls outside the desktop artwork: expand hides the sidebars, restore brings them back, X minimizes rather than ending the session, and Watching / Take control show truthful state. Prototype desktop apps are decorative; use an existing authorized live monitor only if it is already available. Do not build or activate new remote control, terminal, network access, or permissions as part of this visual handoff.

## 4. Verify in the actual launcher before reporting done

1. Use the correct Windows checkout, inspect existing routes/state and back up or diff your changes. Preserve the existing working model and session store.
2. Open an existing Griffin chat, type an unsent draft, enter Workforce, then press Home. Confirm chat ID, messages, and draft are unchanged. Reopen Workforce and check the selection/run did not reset. Press **New** and confirm a different blank chat opens and the old one is still available.
3. Settings → Usage & credits, then Back → Storage: both land on the same screen; Storage takes you to Cloud storage. Three blue fills, no Preview subtitle, no real billing changes.
4. Connections → Plugins shows inactive API catalog entries. Connections → Custom MCPs opens the right named form; switching transport changes the fields; + opens a blank form; Back and close return correctly. Confirm nothing connects or executes.
5. Check Monitor routing, expansion/restoration, and return behavior without ending a session. Verify no regression on Home, the sidebar, the composer, or the existing send/reply path.
6. Report the checkout used, changed files, tests and actual click results, screenshots if useful, and which actions are still mock or unavailable. Do not claim Play, live provider connections, or Windows behavior passed if you didn't test them. No Framer publishing or live deployment in this pass.

