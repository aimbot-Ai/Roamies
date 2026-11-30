import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createContext, runInContext } from 'node:vm';
import { createPlayback } from '../playback.mjs';

const page = (file) => readFileSync(new URL(`../../../roamies/${file}`, import.meta.url), 'utf8');
const plain = (value) => JSON.parse(JSON.stringify(value));
{
  let time = 0, tick, audioDone = false, typing = false, blocked = false;
  const window = {}, sent = [], audio = [];
  runInContext(page('turn-controller.js'), createContext({ window, setInterval, clearInterval }));
  const controller = window.createGriffinTurnController({
    send: (m) => sent.push(m), audio: () => ({ handle: (m) => audio.push(m), finished: () => audioDone }),
    typing: () => typing, blocked: () => blocked,
    clock: () => time, schedule: (fn) => { tick = fn; return 1; }, cancel: () => { tick = null; },
  });
  controller.start('a');
  const packet = { turnId: 'a', playbackId: 's1', chunkSeq: 1 };
  controller.packet(packet);
  controller.packet(packet);
  controller.packet({ ...packet, playbackId: 'stale', chunkSeq: 2 });
  assert.equal(audio.length, 1, 'duplicates and another playback are dropped');
  controller.packet({ ...packet, chunkSeq: 3 });
  assert.equal(audio.length, 2, 'a missed chunk never silences the rest');
  controller.packet({ stop: true });
  controller.packet({ id: 'tour', pcm: 'x' });
  assert.equal(audio.length, 4, 'stop and audio outside a turn always go through');

  controller.finish({ turnId: 'a', speech: 's1', listen: { turn: 7 } });
  tick();
  assert.equal(sent.length, 0, 'still sounding');
  audioDone = true; typing = true;
  tick();
  assert.equal(sent.length, 0, 'still being typed out');
  typing = false; time = 500;
  tick();
  assert.deepEqual(plain(sent), [{ type: 'reply_presented', turnId: 'a', playbackId: 's1', outcome: 'ok' }]);
  time = 900;
  tick();
  assert.deepEqual(plain(sent[1]), { type: 'auto_listen', turn: 7 });
  controller.finish({ turnId: 'a', speech: 's1' });
  assert.equal(tick, null, 'reported once');

  controller.start('b');
  controller.packet({ ...packet, chunkSeq: 9 });
  assert.equal(audio.length, 4, "the last turn's late audio is dropped");
  controller.finish({ turnId: 'a' });
  controller.packet({ turnId: 'b', playbackId: 's2', chunkSeq: 1 });
  assert.equal(audio.length, 5, "a late end of the last turn doesn't take this one over");
  controller.finish({ turnId: 'b', error: true });
  tick();
  assert.equal(sent.at(-1).outcome, 'error');

  // Something the user does first drops the listen, but the reply is still reported.
  for (const [id, drop] of [['c', () => controller.cancelListen()], ['d', () => { blocked = true; }]]) {
    controller.start(id);
    controller.finish({ turnId: id, listen: { turn: 8 } });
    drop(); tick?.(); time += 900; tick?.();
    assert.equal(sent.at(-1).type, 'reply_presented');
    assert.equal(sent.at(-1).turnId, id);
    blocked = false;
  }
  // Voice that never finishes: let go after 90 s, without opening the mic.
  audioDone = false;
  controller.start('e');
  controller.finish({ turnId: 'e', speech: 's3', listen: { turn: 9 } });
  time += 89_000; tick();
  assert.equal(sent.at(-1).turnId, 'd');
  time += 1000; tick();
  assert.equal(sent.at(-1).outcome, 'timeout');
  assert.equal(tick, null);
  // A page that came up mid-turn: text only, reported all the same. A new turn drops the wait of the one before.
  audioDone = true;
  controller.finish({ turnId: 'f', speech: null });
  tick();
  assert.deepEqual(plain(sent.at(-1)), { type: 'reply_presented', turnId: 'f', outcome: 'ok' });
  const count = sent.length;
  controller.start('g');
  controller.finish({ turnId: 'g' });
  controller.start('h');
  assert.equal(tick, null);
  assert.equal(sent.length, count);
}

// The sidecar's side: one owner, one report a turn, and nothing replayed or waited for on a replacement page.
{
  const p = createPlayback();
  assert.equal(p.ready('panel', 'x'), false);
  assert.equal(p.owns('panel'), false);
  assert.equal(p.ready('overlay-sidekick', 'p1'), false);
  assert.equal(p.ready('overlay-sidekick', 'p1'), false, 'the character arriving late is the same page');
  p.begin('t1', 's1');
  assert.deepEqual(p.stamp({ kind: 'speech', id: 's1', pcm: 'x' }), { kind: 'speech', id: 's1', pcm: 'x', turnId: 't1', playbackId: 's1', chunkSeq: 1 });
  assert.equal(p.stamp({ id: 's1', end: true }).chunkSeq, 2);
  assert.deepEqual(p.stamp({ id: 'tour', pcm: 'x' }), { id: 'tour', pcm: 'x' });
  assert.deepEqual(p.stamp({ stop: true }), { stop: true });
  assert.equal(p.presented('panel', { turnId: 't1' }), false, 'not the owner');
  assert.equal(p.presented('overlay-sidekick', { turnId: 't0' }), false, 'a stale turn');
  assert.equal(p.presented('overlay-sidekick', { turnId: 't1', playbackId: 's0' }), false, 'a stale playback');
  assert.equal(p.presented('overlay-sidekick', { turnId: 't1', playbackId: 's1' }), true);
  assert.equal(p.presented('overlay-sidekick', { turnId: 't1', playbackId: 's1' }), false, 'once');
  p.begin('t2', 's2');
  assert.equal(p.speech('s2'), 's2');
  assert.equal(p.ready('gtk-overlay', 'p2'), true, 'a fallback overlay takes over');
  assert.equal(p.speech('s2'), null, 'text only from here');
  assert.equal(p.stamp({ id: 's2', pcm: 'x' }).turnId, undefined);
  assert.equal(p.presented('overlay-sidekick', { turnId: 't2' }), false);
  assert.equal(p.presented('gtk-overlay', { turnId: 't2' }), true);
  const restarted = createPlayback();
  restarted.begin('t3');
  assert.equal(restarted.presented('overlay-sidekick', { turnId: 't3' }), true, 'a restarted sidecar takes the overlay already there');
}

// The overlay page: with no character at all, then with one.
{
  const noop = () => {}, timers = [], waits = [], sent = [];
  const el = () => ({ style: {}, setAttribute: noop, getAttribute: noop, addEventListener: noop, focus: noop, blur: noop });
  const played = [], drawn = [], steps = [], hatched = [];
  let over = false;
  const window = {
    __TAURI__: { core: { invoke: async (cmd, args) => { if (cmd === 'sidecar_send') sent.push(plain(args.msg)); return true; } } },
    Roamie: {
      ptr: () => over,
      voiceOut: { handle: (m) => played.push(m), finished: () => true, playing: () => false, stop: noop, warm: noop },
      ink: { play: (e) => drawn.push(e), playing: false }, agentHome: { event: (e) => hatched.push(e) },
    },
  };
  const context = createContext({
    window, Roamie: window.Roamie, navigator: { platform: 'Win32' }, performance, dispatchEvent: noop, Event: class {}, crypto,
    document: { createElement: el, addEventListener: noop, body: { appendChild: noop }, hidden: false },
    addEventListener: noop, setTimeout: (fn) => waits.push(fn), clearTimeout: noop, setInterval: (fn, ms) => timers.push([fn, ms]), clearInterval: (id) => { if (id) timers[id - 1] = [noop, 0]; },
    requestAnimationFrame: noop, innerWidth: 1512, innerHeight: 982,
  });
  runInContext(page('turn-controller.js'), context);
  runInContext(page('host.js'), context);
  const host = (m) => window.__roamieHost(m), agent = (e) => host({ kind: 'agent', e });
  const run = () => { for (const [fn, ms] of [...timers]) if (ms === 100) fn(); };

  while (!sent.length && waits.length) waits.shift()();
  assert.equal(sent[0].type, 'ui_ready');
  assert.equal(sent[0].character, false, 'cold start without a character');
  host({ kind: 'voice', type: 'state', state: 'listening' });
  host({ kind: 'voice', type: 'final', text: 'hi' });
  host({ kind: 'voice', type: 'state', state: 'idle' });
  agent({ type: 'start', turnId: 'one' });
  agent({ type: 'thinking', text: 'hm' });
  host({ kind: 'speech', id: 's1', pcm: 'x', turnId: 'one', playbackId: 's1', chunkSeq: 1 });
  agent({ type: 'text', text: 'Hello' });
  agent({ type: 'tool', id: 't', anim: { tool: 'web' } });
  agent({ type: 'draw', id: 'd' });
  host({ kind: 'agents', e: { type: 'ask', agent: { id: 'a' } } });
  host({ kind: 'hands', on: true });
  host({ kind: 'hands', step: { bounds: [10, 10, 4, 4] } });
  host({ kind: 'hands', on: false });
  for (const m of [{ kind: 'say', text: 'x' }, { kind: 'greet' }, { kind: 'summon' }, { kind: 'esc' }, { kind: 'ask', id: 'q', choices: ['Allow', 'No'] }, { kind: 'cancel_ask', id: 'q' }, { kind: 'avatar_pin', corner: 'top' }]) host(m);
  agent({ type: 'done', turnId: 'one', speech: 's1' });
  run(); run();
  assert.equal(played.length, 1);
  assert.equal(drawn.length, 1, 'drawings still play');
  assert.equal(hatched.length, 1, 'agents still show');
  assert.deepEqual(sent.filter((m) => m.type === 'reply_presented'), [{ type: 'reply_presented', turnId: 'one', playbackId: 's1', outcome: 'ok' }]);
  agent({ type: 'start', turnId: 'bad' });
  agent({ type: 'error', turnId: 'bad', message: 'No.' });
  run();
  assert.equal(sent.at(-1).outcome, 'error');

  // The character arrives: it gets its own ui_ready from the same page, and the hand, bubbles and clicks work as before.
  let typing = true, said = '';
  const bubble = { append: (t) => { said += t; }, end: noop };
  window.Roamie.tiles = [{ creature: { agent: {
    visible: true, pos: { x: 1, y: 1, r: 1 }, setAuto: noop, hide: noop, typing: () => typing, working: noop, think: () => ({ append: noop, end: noop }), say: () => bubble,
    hand: { begin: () => steps.push('begin'), at: (x, y) => steps.push([x, y]), end: () => steps.push('end') },
  } } }];
  while (sent.filter((m) => m.type === 'ui_ready').length < 2 && waits.length) waits.shift()();
  const ready = sent.filter((m) => m.type === 'ui_ready');
  assert.equal(ready[1].character, true);
  assert.equal(ready[1].pageId, ready[0].pageId);
  host({ kind: 'hands', on: true });
  host({ kind: 'hands', step: { bounds: [10, 20, 4, 4] } });
  host({ kind: 'hands', on: false });
  assert.deepEqual(plain(steps), ['begin', [12, 22], 'end'], 'the hand goes where each step lands, and lets go');
  agent({ type: 'start', turnId: 'two' });
  agent({ type: 'text', text: 'Hello again' });
  agent({ type: 'done', turnId: 'two' });
  run();
  assert.equal(said, 'Hello again');
  assert.notEqual(sent.at(-1).turnId, 'two', 'waits for the bubble');
  typing = false;
  run();
  assert.equal(sent.at(-1).turnId, 'two');
}
console.log('turn controller tests: passed');
