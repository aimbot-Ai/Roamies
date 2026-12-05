# PASS 3 addendum (N7.2a): no visible scrollbars anywhere + Workforce roster star/pins + onboarding 3D logo

Mike's added requirement for pass 3. It applies on top of everything in PASS3.md, and pass 3's work is kept as is.

## Requirement
- **No visible scrollbar in the chat transcript, or anywhere else in the app.** That covers the transcript, sidebar lists (Recents/Pinned), Settings / Usage & storage, Connections screens, Workforce panes (Group Chat, Personal, Output, Activity/Terminal/Library), the Virtual Monitor panels, the composer textarea and any popover.
- The specific element Mike means is in `docs/design/framer-port/pass3/scrollbar-to-remove.png`: a thin dark-gray vertical scrollbar thumb on the right edge of the black chat transcript, next to the blue user bubbles. It must be gone entirely, with no thumb, no track and no reserved gutter.
- Scrolling must **still work** with the mouse wheel, trackpad and keyboard (PageUp/PageDown/arrows when focused). Hide the bar only; do not use `overflow: hidden` on scroll areas.
- Implement it globally, plus per scroll container where needed, covering Chromium/WebView2, Firefox and legacy Edge:
  ```css
  * { scrollbar-width: none; -ms-overflow-style: none; }
  *::-webkit-scrollbar { display: none; width: 0; height: 0; }
  ```
  Remove any existing `scrollbar-color`, `scrollbar-gutter: stable`, or custom `::-webkit-scrollbar-thumb` styling that brings it back. Check every CSS file under `showcase/griffin/` (home.css, workforce.css, monitor.css, side-panels.css, etc.) and inline styles in the JS.
- **Auto-scroll:** the transcript scrolls to the newest message when a message is sent or a reply arrives, including streamed growth and the Thinking Orb appearing or disappearing. The exception is a user who has scrolled up to read older messages: then don't yank them down. Treat "near bottom" as within ~80 px. Once they scroll back to the bottom, auto-follow resumes. Opening or restoring a chat lands at the newest message. Optionally keep or add a subtle "jump to latest" affordance if one exists; don't add a visible scrollbar substitute.
- Only the transcript scrolls; the window never does (unchanged).

## Verification (add to the pass 3 results)
- In the real built Griffin.exe, with a temp data dir, create a **long chat** that overflows the transcript (many messages). Screenshot the transcript's right edge and the full window, proving no scrollbar is visible: save as `docs/design/framer-port/verify-pass3/no-scrollbar-long-chat.png` (plus a close crop if helpful).
- Confirm wheel scrolling moves the transcript (scrollTop changes) while no bar shows.
- Scroll up, trigger a new message or reply, and confirm the position is kept. Scroll to the bottom, send another, and confirm it auto-follows.
- Spot-check that the sidebar, Settings/Usage, Connections, Workforce and Monitor panels show no scrollbar.
- Programmatic check through CDP: for scroll containers, `el.offsetWidth - el.clientWidth === 0` where they overflow, and the computed `scrollbar-width` is `none`.
- Add this to the REPORT.md Pass 3 section and `C:\Users\amanu\griffin-pass3-final.txt`.


---

# Part B: Workforce roster, Speaker star and pins/edit on every other row

Reference: `docs/design/framer-port/pass3/workforce-roster-pins.png`, Mike's crop of the current left Workforce list. It shows Speaker "Pinned · perm…" with a small pin icon, then Neuron 1–4 "No assignment", then Browser Neuron 1–2 "Research only · no…".

## Requirement
1. **Speaker is always fixed at the top** as the priority agent. Replace the pin icon next to the Speaker with a **star** icon (outline or filled white/light star at the same size and spot, with an aria-label like "Priority agent · always first"). The Speaker can't be unpinned, moved or reordered, and the star is not a toggle (no unpin action). Keep the Speaker subtitle as it is today, or adjust it to match the star.
2. **Every other row** (Neuron 1–4, Browser Neuron 1–2) gets two small controls on the right: a **pin** toggle and a **pencil** edit. They can show on hover/focus and always when pinned, or always if that reads better, but they must stay keyboard reachable.
   - **Pin:** pinned rows sort to the top **just under the Speaker**, in the order they were pinned (or their natural order; pick one and keep it consistent). Unpinned rows stay in their normal order: Neuron 1–4, then Browser Neuron 1–2. Show the pin as filled or active when pinned, and outline when not. Unpinning returns the row to its natural slot.
   - **Pencil:** opens the row's edit action. Use inline rename like the Speaker's existing pencil (Enter saves, Esc cancels, maxlength as Speaker), or whatever row-edit the app already supports. Renaming changes only the display name shown in roster, header and Group Chat labels. **Don't invent new agent permissions** or change roles: Browser Neurons stay browser roles, regular Neurons stay regular workers, and no direct chat or voice is added.
   - Clicking the row body still selects the agent (Personal tab), as before. The pin and pencil clicks must not also select or deselect the row.
3. **Persistence:** keep pin state and display names in the existing local store Workforce already uses. The Speaker name is in `localStorage` key `griffin.speakerName`, so use a similar `griffin.*` key (e.g. `griffin.workforcePins`, `griffin.workforceNames`), or the app's store if a better one exists. They survive restart. Don't touch `~/Roamies/Data` logic.
4. Also fix the roster text truncation visible in the crop ("Pinned · perm…", "Research only · no…") if the rail width allows, by matching the draft's rail width (20.84%, min 204px) and ellipsis rules. Don't widen the rail beyond the draft.
5. Keep the avatars (Speaker art, Worker/Browser loops) in each row.

## Verification (add to the pass 3 results)
- Screenshot the roster default: Speaker with a star at top, and the others with pin/pencil (`verify-pass3/roster-default.png`).
- Click Speaker's star and confirm nothing toggles and Speaker stays first.
- Pin Browser Neuron 2, then Neuron 3. Confirm the order is Speaker, then the pinned rows, then the rest in natural order (`verify-pass3/roster-pinned.png`). Unpin one and confirm it returns to its slot.
- Pencil on Neuron 1, rename to "Research Lead", Enter. Confirm the roster, header and Group Chat label update; Esc cancels on a second try.
- Relaunch the app (same temp data dir/profile) and confirm the pins and rename persisted (`verify-pass3/roster-after-restart.png`).
- Confirm row click still selects the agent, and that pin and pencil clicks don't.

---

# Part C: Onboarding/Welcome screen, live 3D Griffin logo model

Mike wants the flat Griffin logo on the onboarding/Welcome screen (`showcase/onboarding/index.html`, opened by `main.rs` as `onboarding/index.html`, window title "Welcome to G.R.I.F.F.I.N.") replaced by his **3D model of the logo**, rendered as a **live 3D model**, not a video or animation clip.

## Asset (already prepared; don't regenerate)
- `docs/design/framer-port/pass3/griffin-logo.glb` is the reference copy. The **app copy** is `showcase/onboarding/assets/griffin-logo.glb`, bundled because `build.sh` copies `../onboarding` into `dist/`.
- 3.6 MB. Converted on the box from Mike's 201 MB OBJ (1.2M verts / 401k tris, unindexed). Vertices were welded, then simplified by per-layer vertex clustering at 0.04 units on a ~10-unit-wide model, keeping the silhouette. The result has 122,619 verts and 191,456 tris.
  - It is an extruded, bevelled logo: a circuit-style brain outline with a "P" in the middle. Front faces at z = +0.416, back at z = −0.416, with bevel rings.
  - Cap vertices are split with flat normals (crisp faces); side and bevel walls have smooth normals.
- Format: glTF 2.0 binary, single mesh/primitive, **uncompressed** (no Draco or meshopt, so no decoder needed), with `KHR_mesh_quantization`:
  - POSITION is normalized int16 VEC3 (byteStride 8), dequantized by the node's `scale` [5.0236, 4.9232, 0.416];
  - NORMAL is normalized int8 VEC3 (byteStride 4);
  - indices are uint32;
  - one material "GriffinBlue" with baseColor ≈ (0.02, 0.42, 0.86), metallic 0.35, roughness 0.35.
  The model is centred at the origin and faces +Z.
- Before/after preview: `docs/design/framer-port/pass3/griffin-logo-before-after.png` (left original OBJ, right the GLB, software render).

## Implementation
- Use the **same three.js the app already uses for the brain**: the vendored `showcase/griffin/vendor/three` (r170, `three.module.js`) through the same import-map approach `brain/brain.js` uses. **Do not add npm packages.** `GLTFLoader` is not vendored. Pick one:
  - (a) preferred: write a small purpose-built GLB reader (about 40–60 lines) for this exact file. Parse the 12-byte header, JSON chunk and BIN chunk, then build a `THREE.BufferGeometry` from the accessors: `Int16Array` positions with stride 8 as an `InterleavedBufferAttribute` or a copied `BufferAttribute`, normalized; `Int8Array` normals with stride 4, normalized; `Uint32Array` indices. Apply the node scale.
  - (b) vendor `examples/jsm/loaders/GLTFLoader.js` from **the same three r170** (plus its `utils/BufferGeometryUtils.js` import) into `vendor/three/examples/jsm/`. That is part of three, which is already in the repo, not a new package.
  Report which one you chose.
- Look: Griffin-blue on dark, consistent with the draft. Use a `MeshStandardMaterial` / `MeshPhysicalMaterial` in Griffin blue (#05ACEC/#1595f4 family, slight metal, a soft emissive or rim so it reads on black), a key and fill light plus an optional subtle bloom only if cheap (the brain already uses UnrealBloomPass), on a transparent or black background.
  - Place it where the flat logo was, at a similar visual size. Gentle **idle rotation**: slow yaw sway (e.g. ±20–25°) or a slow full turn, with a slight float. Respect `prefers-reduced-motion` (static pose).
  - No OrbitControls needed; optional subtle pointer parallax is fine.
- Load lazily and asynchronously, so onboarding text and controls render immediately. Show the old flat logo as a placeholder until the model is ready, then fade to 3D.
- **Static fallback:** if WebGL is unavailable or context creation fails, or the GLB fails to load or parse, keep the existing flat logo (or a static PNG render). There must be no blank space and no error UI.
- Dispose the renderer, geometry and RAF when the onboarding window closes or the page navigates (no leaked GPU contexts, and pass 2's clean exit still works).
- Don't touch `src-tauri/icons`, the app/tray icon, or the brain on Home.

## Verification
- Launch the real built Griffin.exe with a **fresh temp data dir** so onboarding shows ("Welcome to G.R.I.F.F.I.N." window). Screenshot it with the 3D logo visible: `verify-pass3/onboarding-3d-logo.png`. Take a second screenshot a few seconds later showing the idle rotation changed the pose (`onboarding-3d-logo-2.png`).
- **Measure load time**: from page start to the first rendered model frame, using `performance.now()` marks logged to the console or a `data-` attribute read over CDP. Report the ms value, and the GLB fetch+parse time separately.
- Test the fallback by forcing WebGL failure (e.g. a query flag that simulates no WebGL, or making the loader throw) and confirm the flat logo shows (`onboarding-fallback.png`).
- Confirm closing the onboarding window, and the app, leaves no Griffin.exe / roamies-node.exe.

## Finish (all parts)
- Rebuild (`showcase/tauri/build.sh exe`), rerun sidecar `npm test` (with `unset ROAMIES_DATA_DIR`) and `cargo test --release`, then re-run the pass 3 verification steps briefly to confirm no regressions.
- Commit locally: `N7.2a: Hide all scrollbars, smart auto-scroll; Speaker star + roster pins/rename; onboarding 3D logo`. Same hard rules as PASS3.md: no push, no `--no-verify`, no new packages, and leave no Griffin.exe / roamies-node.exe running.
