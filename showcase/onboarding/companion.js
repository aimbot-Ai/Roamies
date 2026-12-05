// Onboarding companion: the Worker Neuron (Mike's "Speaker") as a small interactive pet on the setup guide's stage.
// It leans and tilts toward the pointer on a damped spring, breathes, flashes a sparkle between its eyes now and then,
// falls asleep after a while with no pointer or keyboard input, and wakes with a sparkle and a greeting. Its speech
// bubble is the guide's own quip bubble (onboarding.js routes quip() through here); this file draws no text itself.
// Plain DOM + CSS transforms and one small rAF loop that only runs while it's awake, visible and motion is allowed.
// The still (asleep / reduced motion) is worker-still.webp: frame 0 of the loop, exported once (lossless, 39 KB).
// Debug (tests): ?sleepAfter=<s> and ?idleAfter=<s> shorten the timers; window.__companion exposes state and sparkle().
(() => {
  'use strict';
  const ART = '../griffin/assets/neurons/worker-loop.webp'; // 276×276, 84 frames, transparent
  const FALLBACKS = [['speaker', '../griffin/assets/neurons/speaker.webp'], ['logo', '../griffin/assets/precision-ai-complete.png']];
  const SRC_PX = 276;

  window.OnboardingCompanion = function create(opts = {}) {
    const root = document.getElementById('companion');
    if (!root) return null;
    const $q = (s) => root.querySelector(s);
    const tilt = $q('.cmp-tilt'), art = $q('.cmp-art'), still = $q('.cmp-still'), shine = $q('.cmp-shine'), spark = $q('.cmp-spark');
    const q = new URLSearchParams(location.search);
    const secs = (k, d) => { const v = Number(q.get(k)); return v > 0 ? v : d; };
    const SLEEP_AFTER = secs('sleepAfter', 25) * 1000; // no pointer or keyboard input for this long → asleep
    const IDLE_AFTER = secs('idleAfter', 8) * 1000;    // nothing said and no input → an idle line, attention drifts back
    const reduced = matchMedia('(prefers-reduced-motion: reduce)');
    const ac = new AbortController(), on = { signal: ac.signal };

    // ---- size: modest, and never past the art's own pixels (≤ 1 source px per device px) ----
    function size() {
      const dpr = devicePixelRatio || 1;
      const px = Math.round(Math.max(120, Math.min(160, SRC_PX / dpr)));
      document.documentElement.style.setProperty('--cmp', `${px}px`);
      root.dataset.size = `${px}css@${dpr}x`;
    }
    size();
    addEventListener('resize', size, on);

    // ---- art: the animated loop and its still first frame, with fallbacks if the loop won't load ----
    // The chain: the loop, then the small Speaker still, then the flat logo; each one only if the one before fails.
    const chain = [['loop', q.get('noart') === '1' ? 'missing-companion-art.webp' : ART], ...FALLBACKS];
    let artAt = 0, artKind = 'loop';
    root.dataset.art = 'loading';
    art.addEventListener('load', () => {
      root.dataset.art = artKind;
      if (artKind !== 'loop') root.classList.add('cmp-fallback');
      apply();
    }, on);
    art.addEventListener('error', () => {
      if (++artAt >= chain.length) { root.dataset.art = 'none'; root.classList.add('cmp-fallback', 'cmp-noart'); return; }
      [artKind] = chain[artAt]; art.src = chain[artAt][1];
    }, on);
    art.src = chain[0][1];
    const stillOk = () => { root.dataset.still = 'frame0'; apply(); };
    if (still.complete && still.naturalWidth) root.dataset.still = 'frame0';
    else { still.addEventListener('load', stillOk, on); still.addEventListener('error', () => { root.dataset.still = 'none'; apply(); }, on); }

    // ---- state ----
    let asleep = false, lastInput = performance.now(), lastSaid = performance.now(), idleSaid = -Infinity;
    let pointer = null; // {x, y} in window px while it's in the window and recently moved
    const sp = { x: 0, y: 0, vx: 0, vy: 0 };          // spring position (−1..1 each axis)
    let breath = 0, breathAmp = 1, raf = 0, prev = 0, sparkTimer = 0, tickTimer = 0;

    function setState() {
      root.dataset.state = asleep ? 'asleep' : (performance.now() - Math.max(lastInput, lastSaid) > IDLE_AFTER ? 'idle' : 'active');
      root.classList.toggle('asleep', asleep);
    }

    // ---- the loop: spring toward the pointer (or centre), breathing, a highlight that follows the gaze ----
    const K = 150, C = 17; // stiffness, damping (slightly under critical: settles with a hint of overshoot)
    function frame(now) {
      raf = 0;
      const dt = Math.min(1 / 30, (now - (prev || now)) / 1000); prev = now;
      const cr = root.getBoundingClientRect(), cx = cr.left + cr.width / 2, cy = cr.top + cr.height / 2;
      const attend = pointer && !asleep && now - lastInput < IDLE_AFTER;
      const tx = attend ? Math.max(-1, Math.min(1, (pointer.x - cx) / 300)) : 0;
      const ty = attend ? Math.max(-1, Math.min(1, (pointer.y - cy) / 240)) : 0;
      sp.vx += (K * (tx - sp.x) - C * sp.vx) * dt; sp.x += sp.vx * dt;
      sp.vy += (K * (ty - sp.y) - C * sp.vy) * dt; sp.y += sp.vy * dt;
      // Breathing on top of the loop's own motion: ~2% over 4 s. Falling asleep it fades out; CSS takes the slow
      // deep sleep breath from there, so this loop can stop.
      breathAmp += ((asleep ? 0 : 1) - breathAmp) * Math.min(1, dt * 3);
      breath += dt * (2 * Math.PI / 4);
      const b = Math.sin(breath) * breathAmp;
      tilt.style.transform =
        `translate(${(sp.x * 9).toFixed(2)}px, ${(sp.y * 7 - b * 2).toFixed(2)}px) ` +
        `rotateY(${(sp.x * 14).toFixed(2)}deg) rotateX(${(-sp.y * 12).toFixed(2)}deg) scale(${(1 + b * 0.02).toFixed(4)})`;
      shine.style.transform = `translate(${(sp.x * 5).toFixed(2)}px, ${(sp.y * 4).toFixed(2)}px)`;
      const settled = Math.abs(sp.x) + Math.abs(sp.y) + Math.abs(sp.vx) + Math.abs(sp.vy) < 0.002 && breathAmp < 0.01;
      if (asleep && settled) { tilt.style.transform = ''; shine.style.transform = ''; prev = 0; return; }
      raf = requestAnimationFrame(frame);
    }
    const moving = () => !reduced.matches && !document.hidden;
    function start() { if (!raf && moving()) { prev = 0; raf = requestAnimationFrame(frame); } }
    function stop() { if (raf) cancelAnimationFrame(raf); raf = 0; prev = 0; }

    // ---- sparkle between and just above the eyes (plus a halo flicker) ----
    function sparkle() {
      if (reduced.matches || artKind !== 'loop') return false;
      root.classList.remove('sparkle'); void spark.offsetWidth; root.classList.add('sparkle');
      root.dataset.sparkles = String(Number(root.dataset.sparkles || 0) + 1);
      clearTimeout(sparkle.t); sparkle.t = setTimeout(() => root.classList.remove('sparkle'), 650);
      return true;
    }
    function scheduleSparkle() {
      clearTimeout(sparkTimer);
      if (asleep || !moving()) return;
      sparkTimer = setTimeout(() => { sparkle(); scheduleSparkle(); }, 6000 + Math.random() * 4000);
    }

    // ---- sleep / wake ----
    function sleep() {
      if (asleep) return;
      asleep = true; pointer = null;
      opts.hush?.();             // the bubble goes; "z z z" floats instead
      clearTimeout(sparkTimer);
      setState(); apply();
    }
    function wake(greet = true) {
      if (!asleep) return;
      asleep = false; idleSaid = -Infinity;
      setState(); apply();
      sparkle(); scheduleSparkle();
      if (greet) opts.say?.('Hi there!', 2.4);
    }
    // Swap the moving art for its still first frame while asleep or under reduced motion (the loop then stops painting).
    function apply() {
      const still_ = asleep || reduced.matches;
      root.classList.toggle('still', still_ && artKind === 'loop' && root.dataset.still === 'frame0');
      root.classList.toggle('reduced', reduced.matches);
      if (reduced.matches) { stop(); tilt.style.transform = ''; shine.style.transform = ''; }
      else start(); // awake: follow and breathe; asleep: ease to rest, and frame() stops itself once settled
    }

    // ---- input: any pointer or key wakes it and counts as activity ----
    const input = (e) => {
      lastInput = performance.now();
      if (e.type === 'pointermove' || e.type === 'pointerdown') pointer = { x: e.clientX, y: e.clientY };
      if (asleep) wake(); else { setState(); start(); }
    };
    for (const t of ['pointermove', 'pointerdown', 'keydown', 'wheel']) addEventListener(t, input, { passive: true, capture: true, signal: ac.signal });
    document.addEventListener('mouseleave', () => { pointer = null; }, on);
    addEventListener('blur', () => { pointer = null; }, on);

    // Timers: one slow tick decides idle lines and sleep (no per-frame work for that).
    function tick() {
      const now = performance.now();
      if (!asleep && now - lastInput > SLEEP_AFTER && now - lastSaid > 6000) sleep();
      else if (!asleep && now - Math.max(lastInput, lastSaid) > IDLE_AFTER && now - idleSaid > IDLE_AFTER + 4000) {
        const line = opts.idleLine?.();
        if (line) { idleSaid = now; opts.say?.(line, 3, { quiet: true, idle: true }); }
      }
      setState();
      tickTimer = setTimeout(tick, 500);
    }

    document.addEventListener('visibilitychange', () => {
      if (document.hidden) { stop(); clearTimeout(sparkTimer); }
      else { apply(); scheduleSparkle(); }
    }, on);
    reduced.addEventListener('change', () => { apply(); scheduleSparkle(); }, on);
    // Clean exit: closing or navigating the window stops the loop, the timers and every listener.
    addEventListener('pagehide', destroy, on);
    function destroy() { stop(); clearTimeout(sparkTimer); clearTimeout(tickTimer); clearTimeout(sparkle.t); ac.abort(); root.dataset.state = 'gone'; }

    setState(); apply(); tick(); scheduleSparkle();
    setTimeout(sparkle, 1200); // a first glint on arrival, like the reference clip

    const api = {
      // onboarding.js calls this for every line it shows: a line is "something happening", so it wakes the companion
      // (quietly: the line itself is the greeting).
      said(meta = {}) { if (!meta.idle) lastSaid = performance.now(); if (asleep && !meta.idle) wake(false); setState(); },
      get asleep() { return asleep; },
      sparkle, sleep, wake, destroy,
      get state() { return { ...root.dataset, spring: { x: +sp.x.toFixed(3), y: +sp.y.toFixed(3) }, transform: tilt.style.transform, looping: !!raf }; },
    };
    window.__companion = api;
    return api;
  };
})();
