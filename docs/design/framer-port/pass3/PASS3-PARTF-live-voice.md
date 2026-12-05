# PASS 3 Part F (N7.2d): Live Voice mode, one session and two views (not dictation)

Mike wants a **live voice mode**: a full-window conversational voice view. It is **not** microphone dictation. Everything else from pass 3 (N7.2, N7.2a, and Part E, the onboarding companion) stays.

## Reference
Also `docs/design/framer-port/pass3/live-voice-dock-bar.jpg`, the docked in-chat bar (see 4).

Mike's clip: `docs/design/framer-port/pass3/live-voice-reference.mp4` (7.8 s, 1672×940). Stills are in `docs/design/framer-port/pass3/live-voice/` (`live-voice-0.5.png` waiting, `-2.5` hearing, `-5.0`/`-6.0` replying with captions, `-7.5` waiting again).

The clip shows a full-window live voice view, already open. It has no entry click and no End call, Mute or close button.
- **Background:** solid black. The chat transcript is **not** visible in this view.
- **Header:** the existing Griffin shell header (menu, search, "G.R.I.F.F.I.N" centred, monitor pill and ⋯ on the right). **Reuse the existing Home header and shell; don't invent a new one.**
- **Centre:** a large glowing blue/cyan orb (glass sphere with a bright cyan rim) and a bright horizontal line across its equator. A small bright highlight slowly travels around the outer rim.
- **States**, each with small dim gray status text under the orb:
  - **Waiting** (0–1 s): the rim highlight orbits; the equator line is straight and still.
  - **Hearing you** (2–3 s): a fainter outer blue ring pulses and expands; the equator stays mostly straight. Ideally it is subtly reactive to mic level.
  - **Replying** (4–6 s): the equator becomes a **live waveform** that moves with Griffin's speech (a soft glowing filled wave around the line). Large white **serif captions** appear under the status ("How" → "How can I help you?"), word by word, from the real reply text.
  - **Waiting again** (7 s): the waveform collapses to a straight line and the captions disappear.
- **Bottom:** the existing pill composer (+ on the left, "Message Griffin" placeholder, mic on the right). It stays usable for typing.

## Wiring
1. **Home's existing Voice control** (find it in `index.html` / `home.js`; Home has a "Voice" control today) must open this Live Voice view instead of starting mic dictation.
2. **In the chat composer, keep the existing microphone for dictation unchanged.** Add a **separate live-voice control** right next to it (e.g. a small waveform/orb glyph, with aria-label and title "Live voice"). It opens the same Live Voice view. Chats don't have this today; only Home's Voice does.
3. **Native only.** Use HTML, CSS and canvas/SVG for the orb and waveform. No Framer embed, no new packages, no cloud or paid APIs.
   - Drive Waiting, Hearing you and Replying from the **real voice state** the app already has. Look at the voice helper (`showcase/tauri/src-tauri/src/voice.rs`, `voice-win/`), the sidecar voice and TTS paths (`sidekick.mjs`, wake/autolisten settings, Fish Audio / VoiceStudio TTS mentioned in onboarding), and how the existing Home Voice and dictation work.
   - The flow should be: start listening on open → Hearing you while speech is detected → send the transcript as a real message in the **current chat's conversation** through the existing send path → Replying while TTS plays, with the waveform driven by the TTS audio level if available (otherwise by speaking on/off with a synthetic envelope, and say so) → captions from the real reply text in sync with speech → Waiting → listen again.
   - **Show captions only from real speech or reply text.** No canned lines.
   - If a state can't be truly wired (e.g. no mic level, no TTS available, no speech recognizer configured in this build), show an honest state and **don't label it as working**. For example, use "Voice isn't set up" plus the existing route to set it up. Report exactly what is live and what is mock.
   - Respect `prefers-reduced-motion` (no orbiting highlight or pulsing; a static orb with a status change).
4. **One session, two views (Mike's final spec; it replaces any earlier "no End Call" note).**
   - Implement **one Live Voice session object** (state machine: mic, recognizer, TTS playback, captions, conversation binding) shared by both views. The views only render it; they never own it.
   - **FULL SCREEN view:** as specced above. Black, centred orb with Waiting / Hearing you / Replying, captions while Griffin speaks.
   - **IN-CHAT (minimized) view:** minimizing returns to the **same Griffin chat** (same conversation ID, history and unsent composer draft). A **compact voice bar docks at the bottom**, matching `docs/design/framer-port/pass3/live-voice-dock-bar.jpg`. On black, from left to right:
     - a round dark-gray **+** button;
     - a round dark-gray **camera/video-frame** icon button;
     - a central **rounded pill with a soft blue glow rising from the bottom**, the live voice indicator, which can react subtly to Hearing/Replying;
     - a round dark-gray **microphone** button;
     - a round dark-gray **X** button.
     Griffin keeps talking, and its words (and the user's spoken turns) appear as normal messages in the conversation above the bar, each **exactly once**. **Tapping the blue pill expands back to full screen.** Decide sensibly whether the regular composer stays visible above or below the bar; the draft must be preserved either way.
   - **KEY RULE:** minimizing or expanding **only changes the view**. It must not stop the mic or audio, restart the session, create a new chat, duplicate messages, or clear the unsent draft.
   - **Back or Escape from full screen minimizes** to the docked bar in the same chat, with the draft intact. It does not end the session.
   - **The bar's X ends Live Voice:** stop listening, stop TTS, release the mic, remove the bar and return to the plain chat (same ID, draft intact). That is the only end action; don't add a separate Mute or End Call elsewhere.
   - **The bar's + and camera buttons:** reuse the existing attach behaviour for **+** only if it already exists and is safe (the composer's existing + menu or attachments). Otherwise make it visual-only (inert, with a "Not available yet" title). **The camera is visual-only.** Build no new camera, video or screen capture.
   - **The bar's mic button:** if the app already has a real mic mute/pause for the voice helper, wire it as a toggle. Otherwise make it visual-only and flag it in the report.
   - The regular composer mic still does **dictation**. The Live Voice button (in chat) and Home's Voice open or attach to the session. If a session is already running, they just switch to the full-screen view and don't start a second one.
5. Don't touch Home's brain placement, the Workforce, Monitor, Settings or Connections work, or the companion.

## Verification (real built Griffin.exe, temp data dir)
Save screenshots to `docs/design/framer-port/verify-pass3/` as `live-voice-*.png`.
1. Home → Voice opens Live Voice (`live-voice-from-home.png`).
2. In an existing chat, type an unsent draft, click the new live-voice button beside the mic → Live Voice opens (`live-voice-from-chat.png`). Press **Escape** → minimized: the same chat with the same ID, history and draft, and the docked bar visible (`live-voice-docked-bar.png`). Tap the blue pill → full screen again. Repeat using the Back control. Then press the bar's **X** → the session ends, the mic is released, the bar is gone, and the draft is intact (`live-voice-ended.png`). No new chat is created at any point (check the store or Recents count).
2b. **Mid-reply switch test:** while Griffin is mid-reply (TTS speaking), switch full screen → chat → full screen. Confirm the audio continues uninterrupted (session state and TTS playback stay unbroken, no restart), the transcript of that turn appears **exactly once** in the same chat, and the draft is still there (`live-voice-midreply-chat.png`, `live-voice-midreply-full.png`). If real TTS/voice isn't available, use whatever the app has (e.g. the existing TTS/voiceout path or a text reply) and state exactly what was and wasn't live. Don't fake it.
3. The chat mic still **dictates** (starts dictation, not Live Voice), as before.
4. The three orb states: Waiting (`live-voice-waiting.png`), Hearing you (`live-voice-hearing.png`), Replying with captions (`live-voice-replying.png`).
   - Use real mic and TTS if available on this PC. If not testable live (no mic or TTS in the test session), you may force states through a debug hook for the screenshots, but **say so explicitly** and report which states are live-wired and which are display-only.
5. Reduced motion screenshot. Confirm the only end action is the bar's X; the + / camera / mic bar buttons are either real (existing behaviour) or inert, as reported.
6. Regression: Home, the composer send/reply, and clean exit (close the main window → no Griffin.exe / roamies-node.exe).
7. Rerun sidecar `unset ROAMIES_DATA_DIR && npm test`, `cargo test --release`, and `build.sh exe`.

## Finish
- Update the REPORT.md Pass 3 section and `C:\Users\amanu\griffin-pass3-final.txt` with Part F: live vs mock, the exit control used, and verification with screenshot paths.
- Commit locally: `N7.2d: Live Voice: one session, full-screen orb + docked in-chat bar`. Same hard rules: no push, no `--no-verify`, no new packages or crates, no cloud or paid APIs, don't weaken the sandbox or safety, and leave no Griffin.exe / roamies-node.exe running.
