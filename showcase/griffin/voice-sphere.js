(() => {
  const R = window.Roamie;
  const PI2 = Math.PI * 2;
  // Drawn at both the desktop scale and in the notch capsule.
  R.drawVoiceSphere = (ctx, x, y, radius, state, level, time) => {
    const energy = Math.max(0, Math.min(1, level || 0));
    const active = state === 'listening' || state === 'speaking';
    const r = radius * (.95 + .035 * Math.sin(time * 2) + energy * .10);
    ctx.clearRect(x - radius * 1.65, y - radius * 1.65, radius * 3.3, radius * 3.3);
    const halo = ctx.createRadialGradient(x, y, r * .45, x, y, r * 1.54);
    halo.addColorStop(0, '#025ec400');
    halo.addColorStop(.48, active ? '#0ecced60' : '#1679f238');
    halo.addColorStop(1, '#0ecced00');
    ctx.fillStyle = halo;
    ctx.fillRect(x - r * 1.55, y - r * 1.55, r * 3.1, r * 3.1);
    const glass = ctx.createRadialGradient(x - r * .26, y - r * .32, 0, x, y, r);
    glass.addColorStop(0, '#d6f7ffea');
    glass.addColorStop(.22, '#0eccedc8');
    glass.addColorStop(.59, '#025ec4a3');
    glass.addColorStop(.85, '#043780da');
    glass.addColorStop(1, '#1679f2e6');
    ctx.fillStyle = glass;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, PI2);
    ctx.fill();
    ctx.strokeStyle = active ? '#72e6ff' : '#389cff';
    ctx.lineWidth = Math.max(.6, r * .042);
    ctx.stroke();
    if (active) {
      ctx.beginPath();
      ctx.strokeStyle = '#72e6ffaa';
      ctx.arc(x, y, r + radius * (.12 + energy * .25), 0, PI2);
      ctx.stroke();
      ctx.beginPath();
      ctx.strokeStyle = '#d6f7ff';
      for (let i = 0; i <= 24; i++) {
        const u = i / 24, envelope = Math.sin(Math.PI * u);
        const px = x + (u - .5) * r * 1.55;
        const py = y + Math.sin(u * PI2 * 2.5 - time * 9) * envelope * r * (.08 + energy * .45);
        if (i) ctx.lineTo(px, py);
        else ctx.moveTo(px, py);
      }
      ctx.stroke();
    } else if (state === 'working') {
      ctx.beginPath();
      ctx.strokeStyle = '#d6f7ffa6';
      ctx.arc(x, y, r * .89, time * 2.5, time * 2.5 + PI2 * .38);
      ctx.stroke();
    }
  };

  window.createGriffinDesktopControls = ({ agent, state, send, onStop }) => {
    const root = document.getElementById('griffin-desktop-controls');
    if (!root) return null;
    const toggle = document.getElementById('griffin-orb');
    const surface = toggle.querySelector('canvas');
    const drawing = surface.getContext('2d');
    const menu = document.getElementById('griffin-float-menu');
    const mode = document.getElementById('griffin-work-mode');
    const note = document.getElementById('griffin-menu-note');
    const label = document.getElementById('griffin-state');
    const labelText = label.querySelector('span');
    const stopButton = document.getElementById('griffin-stop');
    const crosshair = document.getElementById('griffin-crosshair');
    const app = window.griffinApp;
    const reduced = matchMedia('(prefers-reduced-motion: reduce)');
    const PLACE = 'griffin-sphere-place';
    let anchor = null, dismiss = 0, mic = 0, currentMode = 'chat', revision = 0, phase, drawnAt = 0;
    let privacy = {}, resting = true, appFocused = false, reaching = false, lastGap = Infinity, drag = null, place = null;
    try { place = JSON.parse(localStorage.getItem(PLACE)); } catch { /* the default corner */ }
    const stop = () => {
      if (state().listening) send({ type: 'listen_cancel' });
      send({ type: 'menu', id: 'stop' });
      onStop();
    };
    const actions = {
      talk: () => send({ type: 'cli', action: 'talk' }),
      type: () => send({ type: 'menu', id: 'ask' }),
      look: () => window.ROAMIE_LINUX ? app?.submit('Look at my screen.') : send({ type: 'snap' }),
      open: () => send({ type: 'menu', id: 'open_griffin' }),
      settings: () => send({ type: 'menu', id: 'panel' }),
      stop,
    };
    function showMode(value) {
      currentMode = value;
      mode.setAttribute('aria-pressed', String(value === 'work'));
      mode.disabled = false;
    }
    async function updateMode(next) {
      if (!app) return;
      const request = ++revision;
      mode.disabled = true;
      const result = await app.request(next ? 'session_mode_set' : 'session_mode_get', next ? { mode: next } : {});
      if (request !== revision) return;
      note.textContent = result.mode ? '' : result.errorCode === 'not_entitled' ? 'Work Mode is unavailable for this account.' : 'Could not load the conversation mode.';
      showMode(result.mode ?? currentMode);
    }
    function open() {
      clearTimeout(dismiss);
      if (!menu.hidden || drag?.moved || state().controlling) return;
      menu.hidden = false;
      toggle.setAttribute('aria-expanded', 'true');
      updateMode();
    }
    function close() {
      clearTimeout(dismiss);
      menu.hidden = true;
      toggle.setAttribute('aria-expanded', 'false');
    }
    const leave = () => {
      clearTimeout(dismiss);
      dismiss = setTimeout(close, 350);
    };
    root.addEventListener('pointerenter', open);
    root.addEventListener('pointerleave', leave);
    toggle.addEventListener('click', open);
    stopButton.addEventListener('click', () => { close(); stop(); });
    root.addEventListener('keydown', (event) => { if (event.key === 'Escape') { stop(); close(); } });
    menu.addEventListener('click', (event) => {
      const action = event.target.closest('button')?.dataset.action;
      if (action === 'mode') updateMode(currentMode === 'work' ? 'chat' : 'work');
      else if (actions[action]) {
        close();
        actions[action]();
      }
    });
    // Dragging the sphere picks where it rests.
    toggle.addEventListener('pointerdown', (event) => {
      if (event.button !== 0 || !anchor) return;
      drag = { id: event.pointerId, x: event.clientX, y: event.clientY, from: [...anchor], moved: false };
      toggle.setPointerCapture(event.pointerId);
    });
    toggle.addEventListener('pointermove', (event) => {
      if (drag?.id !== event.pointerId) return;
      const dx = event.clientX - drag.x, dy = event.clientY - drag.y;
      if (!drag.moved && Math.hypot(dx, dy) < 5) return;
      drag.moved = true;
      close();
      root.classList.add('moving');
      anchor = clampSpot([drag.from[0] + dx, drag.from[1] + dy]);
    });
    const drop = (event) => {
      if (drag?.id !== event.pointerId) return;
      if (drag.moved) {
        place = [anchor[0] / innerWidth, anchor[1] / innerHeight];
        try { localStorage.setItem(PLACE, JSON.stringify(place)); } catch { /* kept until restart */ }
      }
      root.classList.remove('moving');
      drag = null;
    };
    for (const name of ['pointerup', 'pointercancel', 'lostpointercapture']) toggle.addEventListener(name, drop);
    window.addEventListener('griffin-app-message', ({ detail }) => {
      if (detail.type === 'app_snapshot') privacy = detail.state?.privacy ?? {};
      else if (detail.kind === 'privacy.changed') privacy = detail.payload ?? {};
      else if (detail.kind === 'mode.changed' && !menu.hidden) updateMode();
    });

    function clampSpot([x, y]) {
      const safe = R.safe || {};
      return [
        Math.min(innerWidth - (safe.right || 0) - 30, Math.max((safe.left || 0) + 30, x)),
        Math.min(innerHeight - (safe.bottom || 0) - 30, Math.max((safe.top || 0) + 30, y)),
      ];
    }
    // Where the sphere rests: the spot it was dragged to, else the bottom-right corner, and never under something
    // Griffin is about to click.
    function restSpot(tip) {
      const spot = clampSpot(Array.isArray(place) && place.every(Number.isFinite) ? [place[0] * innerWidth, place[1] * innerHeight] : [innerWidth, innerHeight]);
      if (!tip || Math.hypot(tip[0] - spot[0], tip[1] - spot[1]) > 150) return spot;
      return clampSpot([tip[0] > innerWidth / 2 ? 0 : innerWidth, spot[1]]);
    }
    function rects() {
      if (root.hidden) return [];
      // While Griffin has the mouse, only Stop takes clicks: everything else belongs to the app below.
      const shown = state().controlling ? [stopButton] : [toggle, ...(menu.hidden ? [] : [menu]), ...(label.hidden || stopButton.hidden ? [] : [label])];
      return shown.map((node) => {
        const { left, top, width, height } = node.getBoundingClientRect();
        return [left, top, width, height];
      });
    }
    function hit(x, y) {
      return !!drag || rects().some(([l, t, w, h]) => x >= l && y >= t && x <= l + w && y <= t + h);
    }
    function frame(now) {
      requestAnimationFrame(frame);
      const a = agent(), { listening, working, controlling, cursor, target, capsule } = state();
      const speaking = !!R.voiceOut?.playing?.();
      const busy = listening || working || speaking;
      const tip = a?.pen?.held ? a.pen.tip : controlling ? target : null;
      crosshair.hidden = !tip;
      if (tip) crosshair.style.transform = `translate(${tip[0]}px, ${tip[1]}px)`;
      // The capsule has its own sphere, so the two show together only for a permission indicator.
      const show = !R.game && (controlling || !menu.hidden || !!drag || privacy.eyes
        || !appFocused && !capsule && (resting || busy || a?.visible));
      root.hidden = !show;
      if (!show) {
        anchor = null;
        close();
        return;
      }
      // Beside the cursor while it's talking with the user there, else at rest. It holds still as the cursor reaches
      // for it, and while its menu is open.
      const beside = !tip && a?.visible && a.pos && cursor;
      if (beside && anchor) {
        const gap = Math.hypot(cursor[0] - anchor[0], cursor[1] - anchor[1]);
        reaching = gap < 110 && (reaching || gap < lastGap - 1);
        lastGap = gap;
      } else reaching = false;
      if (!drag && (!anchor || menu.hidden && !reaching)) {
        const spot = beside ? clampSpot([a.pos.x, a.pos.y]) : restSpot(tip);
        const ease = !anchor || reduced.matches ? 1 : .22;
        anchor = anchor ? anchor.map((v, i) => v + (spot[i] - v) * ease) : spot;
      }
      root.style.transform = `translate(${anchor[0]}px,${anchor[1]}px)`;
      root.classList.toggle('menu-left', anchor[0] + 235 > innerWidth);
      root.classList.toggle('menu-right', anchor[0] < 110);
      root.classList.toggle('menu-up', anchor[1] + (menu.hidden ? 60 : menu.offsetHeight) > innerHeight);
      const next = listening ? 'listening' : speaking ? 'speaking' : working ? 'working' : 'idle';
      if (next !== phase) {
        phase = next;
        root.dataset.phase = phase;
        toggle.setAttribute('aria-label', `Griffin controls · ${phase}`);
      }
      const words = [
        listening ? 'Listening' : speaking ? 'Speaking' : working && !controlling ? 'Working' : '',
        privacy.eyes ? 'Eyes on' : '', controlling ? 'Control on' : '',
      ].filter(Boolean).join(' · ');
      if (labelText.textContent !== words) labelText.textContent = words;
      label.hidden = !words || !menu.hidden;
      stopButton.hidden = !(controlling || privacy.eyes || working || speaking);
      // At rest it only breathes: a few frames a second is enough.
      if (phase === 'idle' && menu.hidden && now - drawnAt < 60) return;
      drawnAt = now;
      const ratio = Math.min(2, devicePixelRatio || 1);
      if (surface.width !== Math.round(60 * ratio)) {
        surface.width = surface.height = Math.round(60 * ratio);
        drawing.setTransform(ratio, 0, 0, ratio, 0, 0);
      }
      R.drawVoiceSphere(drawing, 30, 30, 17, phase, listening ? mic : speaking ? R.voiceOut.loudness() : 0, reduced.matches ? 0 : now / 1000);
    }
    requestAnimationFrame(frame);
    return {
      rects, hit, close,
      level(value) { mic = value; },
      rest(on) { resting = on; },
      focus(on) { appFocused = on; if (on) close(); },
    };
  };
})();
