# CANCELLED (7:55 PM) - do not implement. See UPDATE 2 at the end of PASS3.md.

# PASS 3 Part D (N7.2b): Onboarding uses the live Speaker brain, not the 3D logo (replaces Part C)

Mike changed the onboarding item. **This supersedes Part C of `PASS3-ADDENDUM-scrollbars.md`.** Everything else from pass 3 and the addendum (Parts A and B) stays.

## 1. Remove the 3D logo model from the app entirely
- Remove the 3D logo rendering from onboarding: `showcase/onboarding/logo3d.js`, its import, script tags, CSS and markup in `showcase/onboarding/index.html` / `onboarding.css`, any perf marks, and any GLB reader or vendored GLTFLoader added for it.
- **Delete `showcase/onboarding/assets/griffin-logo.glb`** (remove the `assets/` folder if it is then empty), so it is not bundled. After the build, confirm no `griffin-logo.glb` / `.obj` exists anywhere under `showcase/tauri/dist/` or next to `Griffin.exe`, and that no app code references it.
- Keep the GLB, the before/after preview and the docs only in `docs/design/framer-port/pass3/`. Note in REPORT.md that it is docs-only and not shipped.
- If a commit already contains the logo in app code, do this in a new commit; don't rewrite history.

## 2. Put the Speaker on the Welcome screen as the live 3D brain
- On the onboarding/Welcome screen (`showcase/onboarding/index.html`, the "Welcome to G.R.I.F.F.I.N." window), put the **Speaker**, rendered as the **live 3D brain element**, in the spot where the flat logo was (or the visually equivalent hero spot), at a size that fits the 780×540 window.
- **Reuse the exact same 3D setup and component as Home.** That is `showcase/griffin/home/home-brain.js` → `showcase/griffin/brain/brain.js` (vendored three r170, brain data from `brain-data`/`brain-assets`, the same shader, bloom and look). **Do not copy or fork that code.** Import or mount the same module from onboarding.
  - If it needs a small option (container element, camera distance, size, disable controls or labels, idle spin), add it as a parameter or option to the shared module with defaults that keep Home byte-for-byte the same in behaviour and placement.
  - Fix path resolution for the onboarding page (it sits at `dist/onboarding/`; the brain at `dist/griffin/brain/...`) using relative imports or the same import map. Check `build.sh` copies everything needed; the brain data may only be copied into `dist/griffin/brain-data`.
- **Don't change the Home brain placement**, camera, or behaviour. Re-check Home with a screenshot.

## 3. Make the Speaker "talk" during onboarding
- First check whether the brain already has a speaking or voice-reactive state. Look for it in `brain.js` (`uPulse`, `setRegionActivity(id, level)`, activity uniforms), in `home-brain.js`, and in any voice or TTS hooks (the app has a voice helper, `voice.rs` / `voice-win`, and the onboarding flow may narrate or use TTS through the sidecar: see `onboarding.js` and the `onboard` messages in `main.rs` / sidecar).
  - **If a speaking or voice-reactive state exists:** drive it from the onboarding narration or TTS when onboarding is speaking (amplitude or level if available, otherwise speaking on/off).
  - **If not:** add a gentle **speaking pulse** while onboarding text is being presented, e.g. while each line or step's text is typing in or shown, for a few seconds per step. Keep it calm: brightness or activity modulation at speech-like rhythm (a 3–6 Hz flicker envelope modulated slowly), not a bouncing animation.
  - In both cases keep the **slow idle spin**. Respect `prefers-reduced-motion` (no spin; pulse reduced to a subtle glow).
- Implement the speaking hook as a small public method on the shared brain or home-brain module (e.g. `setSpeaking(on | level)`), used by onboarding. Home doesn't call it, so Home is unchanged.

## 4. Static fallback
- If WebGL is unavailable, context creation fails, or brain data fails to load, show a static image instead: the existing flat logo, or a static brain/Speaker image already in the repo (the Speaker webp `showcase/griffin/assets/neurons/speaker.webp` is acceptable). No blank space, no error UI. The onboarding text and controls must work regardless.
- Lazy-mount so onboarding text and controls appear immediately; fade the brain in when ready.
- Dispose the renderer and RAF when the onboarding window closes or navigates. Pass 2's clean exit must still hold.

## Verification (real built Griffin.exe, fresh temp data dir so onboarding shows)
1. Screenshot the Welcome screen with the live Speaker brain: `verify-pass3/onboarding-speaker.png`.
2. A second screenshot while text is presented / narration plays, showing the speaking state, plus a short note of what drives it (TTS level, narration on/off, or the text-presentation pulse): `verify-pass3/onboarding-speaker-talking.png`. Optionally a third when idle.
3. Measure the time from page start to the first brain frame (`performance.now()` mark read over CDP) and report it in ms.
4. Force the WebGL failure path and screenshot the static fallback: `verify-pass3/onboarding-speaker-fallback.png`.
5. Confirm no logo GLB is in `dist/`, and no reference to it remains (`git grep griffin-logo -- showcase` shows nothing).
6. Home: screenshot showing the brain placement is unchanged (`verify-pass3/home-brain-unchanged.png`).
7. Close onboarding and then the app; confirm no Griffin.exe / roamies-node.exe remain.
8. Rerun sidecar `unset ROAMIES_DATA_DIR && npm test`, `cargo test --release`, and `build.sh exe`.

## Finish
- Update the REPORT.md Pass 3 section (Part C was replaced by Part D, and the logo is docs-only) and `C:\Users\amanu\griffin-pass3-final.txt`, with all pass 3 results including Parts A, B and D.
- Commit locally: `N7.2b: Onboarding shows the live Speaker brain (talking), remove 3D logo from app`. Same hard rules as PASS3.md: no push, no `--no-verify`, no new packages or crates, don't touch `src-tauri/icons` or the app icon, and leave no Griffin.exe / roamies-node.exe running.

