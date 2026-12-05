# PASS 3 Part E (N7.2c): Onboarding companion, the interactive Speaker neuron "pet" (replaces Parts C and D)

Mike changed the onboarding item again. **This supersedes Part C (3D logo) and Part D (3D brain on onboarding).** Parts A (scrollbars) and B (roster) from `PASS3-ADDENDUM-scrollbars.md` stay as they are.

## 0. Clean up C and D first
- **No 3D brain on onboarding.** Remove `showcase/onboarding/speaker-brain.js`, its import and markup, and any onboarding-only CSS. Revert the changes made to `showcase/griffin/brain/brain.js` and `showcase/griffin/home/home-brain.js` for Part D, such as `setSpeaking` or option params.
  - Confirm with `git diff 24bd247 -- showcase/griffin/brain showcase/griffin/home/home-brain.js`. It should be empty unless a change there was needed for Parts A/B. Home's brain must be byte-for-byte the same as at `24bd247`.
- **No logo model in the app.** `showcase/onboarding/assets/griffin-logo.glb` and `logo3d.js` must not exist in `showcase/` or in `dist/`, and nothing may reference them (`git grep -n "griffin-logo\|logo3d\|speaker-brain" -- showcase` must be empty). The copies in `docs/design/framer-port/pass3/` stay, docs-only.
- Remove now-obsolete verify screenshots for C/D (`onboarding-3d-logo*.png`, `onboarding-fallback.png`, `onboarding-speaker*.png`) or move them to `verify-pass3/superseded/`. Mark C and D as superseded in REPORT.md.

## 1. The companion: look
- **Art:** use the existing animated Worker loop `showcase/griffin/assets/neurons/worker-loop.webp`: 276×276, 84 frames, transparent. It is the same character as the LEFT figure in Mike's reference clip (`pass3/pet-reference.mp4`, stills `pass3/pet-reference-idle.png` and `pass3/pet-reference-sparkle.png`).
  - Mike calls it "the Speaker"; the clip labels it "Worker Neuron". Use this LEFT character.
  - Do **not** use the Browser loop (wireframe globe) or the small 88×73 `speaker.webp`.
  - Reuse the same file from `../griffin/assets/neurons/` if the onboarding page can reach it in `dist/`. Otherwise copy it into `showcase/onboarding/assets/` (one copy, ~1.7 MB). Check that `build.sh` copies it.
- **Reference look** (from the clip): a glossy, gel-like/liquid-metal neuron with a rounded body, symmetric forked dendrites and two dark vertical oval eyes. It is deep blue with cyan/white specular highlights and a **faint soft blue glow behind it**, on near-black navy.
  - In the clip it is almost still: idle facing forward, then at ~2 s a **bright white/cyan sparkle flashes between and slightly above the eyes** (bridge of the nose), then back to idle.
  - There is no cursor or bubble in the clip; that behaviour comes from the "Interactive 3D Pet" spec below.
- Place it as the hero on the Welcome screen (`showcase/onboarding/index.html`, 780×540 window) where the flat logo is. Display it at a **modest size**: about 120–170 px, never upscaled beyond its 276 px source (keep it at or under about 1× device pixels so it stays crisp). Add a soft radial blue glow behind it in CSS. Keep the onboarding text and controls fully usable; the companion must never cover controls.
- Native only: HTML/CSS/JS (CSS transforms with `perspective`, a small rAF loop). **No Framer embed, no new packages, no WebGL needed.**

## 2. The companion: behaviour (modelled on Framer's "Interactive 3D Pet")
That component is **not** in the Griffin Framer project (checked read-only), so build it from this spec:
- **Cursor follow:** a damped spring (stiffness ~120–180, damping ~14–20, or an equivalent critically damped lerp) drives `rotateX`/`rotateY` tilt (max ~12–15°), a slight lean/translate toward the cursor (max ~8–10 px), and a tiny eye-direction feel if feasible (a small translate of a highlight overlay). Follow the pointer anywhere in the window. Return smoothly to centre when the pointer leaves.
- **Breathing:** a slow scale/translateY loop (about 1.5–2.5% scale, 3.5–4.5 s period) on top of the WebP's own animation.
- **Eye-bridge sparkle:** periodically, every ~6–10 s at random, and on wake, flash a small white/cyan sparkle between and slightly above the eyes (a CSS radial-gradient dot plus a star glint with a short scale and opacity burst, ~400–600 ms), matching the clip. A brief glow flicker on the background halo is a nice extra.
- **Sleep:** after ~20–30 s with no pointer or keyboard activity it falls asleep. That means the tilt eases to rest, breathing slows and deepens, the glow dims, the WebP is paused or replaced by a static first frame (draw frame 0 to a canvas, or use a pre-made static image), and a small "z z z" floats up. Any pointer move or key press **wakes** it with a sparkle and a short greeting line.
- **Chat bubble:** a speech bubble beside or above the companion shows the onboarding lines while it is active, and idle messages when nothing is happening.
  - **Use the app's existing onboarding copy:** `onboarding.js` already has `quip(...)` lines and step texts (e.g. "So you can talk to me.", "Switched me on? Hit Reopen", "Hmm. Try again?", "I'll listen right after.", "Just say hey!"). If `quip()` already renders a bubble, route it into the companion's bubble rather than adding a second bubble system.
  - Idle messages: use existing copy where it fits. Otherwise use neutral placeholders such as "I'm here when you're ready.", **and list every placeholder string in the report as a placeholder**.
  - The bubble hides while asleep (or shows "z z z").
- **Reduced motion:** with `prefers-reduced-motion: reduce`, no tilt-follow, no breathing or float, and no sparkle bursts (at most a gentle static glow). Show the static first frame or keep the WebP still. Bubbles still show and the sleep state still applies visually (dimmed).
- **Fallback:** if the WebP fails to load, show the static `speaker.webp` or the existing flat logo. No blank space and no errors.
- Clean up rAF and listeners when the onboarding window closes or navigates (pass 2's clean exit must still hold). Keep CPU low: pause the loop when the window is hidden (`visibilitychange`) and while asleep.

## Verification (real built Griffin.exe, fresh temp data dir so onboarding shows)
Drive it over CDP, using real pointer moves (`Input.dispatchMouseEvent`) where possible. Save screenshots to `docs/design/framer-port/verify-pass3/`:
1. `onboarding-companion-active.png`: pointer moved to the upper-right, the companion visibly tilted toward it, and the bubble showing an onboarding line.
2. `onboarding-companion-idle.png`: no recent input, centred, an idle message in the bubble. Also capture or confirm a sparkle (`onboarding-companion-sparkle.png` if you can catch it, or force-trigger it for the screenshot and say so).
3. `onboarding-companion-asleep.png`: after the inactivity timeout (you may shorten it with a debug query flag for the test, and say so): dimmed, "z z z", bubble hidden.
4. Move the pointer and confirm it wakes (sparkle + greeting): `onboarding-companion-wake.png`.
5. Reduced motion: emulate `prefers-reduced-motion` over CDP (`Emulation.setEmulatedMedia`) and screenshot it (`onboarding-companion-reduced.png`).
6. Note whether the art looks soft at the chosen display size (and the size used).
7. Confirm Home is unchanged (screenshot), `git grep` shows no logo, brain or onboarding leftovers, and `dist/` has no GLB.
8. Close onboarding and then the app; confirm no Griffin.exe / roamies-node.exe remain.
9. Rerun sidecar `unset ROAMIES_DATA_DIR && npm test`, `cargo test --release`, and `build.sh exe`.

## Finish
- Update the REPORT.md Pass 3 section (Parts A, B and E done; C and D superseded and not shipped; the placeholder list) and `C:\Users\amanu\griffin-pass3-final.txt` with **all** pass 3 results: commits, files, tests, per-step click results with screenshot paths, mock/unavailable, unverified, and anything still wrong.
- Commit locally: `N7.2c: Onboarding companion (interactive Speaker neuron); drop 3D logo and onboarding brain`. If Parts A/B are not committed yet, commit them first as `N7.2a: Hide all scrollbars, smart auto-scroll; Speaker star + roster pins/rename`.
- Same hard rules as PASS3.md: no push, no `--no-verify`, no new packages or crates, don't touch `src-tauri/icons` or the app icon, Home brain unchanged, and leave no Griffin.exe / roamies-node.exe running.
