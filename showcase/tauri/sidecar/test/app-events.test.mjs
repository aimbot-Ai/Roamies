import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { createAppEvents, publishCoreEvent } from '../app-events.mjs';

const inbox = new Map();
const stream = createAppEvents((source, message) => {
  if (source === 'closed') throw new Error('window closed');
  const queue = inbox.get(source) ?? [];
  queue.push(message);
  inbox.set(source, queue);
}, { epoch: 'one' });
for (const source of ['panel', 'overlay', 'closed']) stream.subscribe(source, { requestId: source });
stream.publish('turn.started', { source: 'panel' }, 'turn');
stream.publish('reply.delta', { text: 'hello' }, 'turn');
stream.subscribe('gtk-overlay', { requestId: 'late' });
stream.publish('turn.finished', { outcome: 'ok' }, 'turn');
assert.deepEqual(inbox.get('panel').map((m) => m.seq ?? m.throughSeq), [0, 1, 2, 3]);
assert.deepEqual(inbox.get('overlay').slice(1), inbox.get('panel').slice(1));
assert.equal(inbox.get('gtk-overlay')[0].activeTurn.text, 'hello');
assert.equal(inbox.get('gtk-overlay')[1].seq, 3);

const replayed = [];
const bounded = createAppEvents((_, message) => replayed.push(message), { epoch: 'replay', replayCount: 2 });
for (let i = 0; i < 3; i++) bounded.publish('reply.delta', { text: String(i) }, 'turn');
bounded.subscribe('panel', { requestId: 'replay', epoch: 'replay', afterSeq: 1 });
assert.deepEqual(replayed.map((m) => m.seq ?? m.throughSeq), [2, 3, 3]);
assert.equal(replayed.at(-1).type, 'app_ready');
bounded.subscribe('panel', { requestId: 'wrap', epoch: 'replay', afterSeq: 0 });
assert.equal(replayed.at(-1).type, 'app_snapshot');

let now = 0, id = 0, heartbeat;
const subscriptions = [], delivered = [];
const window = {
  __TAURI__: { core: { invoke: async (_, args) => subscriptions.push(args.msg) } },
  dispatchEvent: ({ detail }) => delivered.push(detail),
};
runInNewContext(readFileSync(new URL('../../../roamies/app-events.js', import.meta.url), 'utf8'), {
  window, crypto: { randomUUID: () => String(++id) }, Date: { now: () => now },
  setInterval: (f) => { heartbeat = f; },
  CustomEvent: class { constructor(_, { detail }) { this.detail = detail; } },
});
const receive = window.__griffinAppEvent;
receive({ ...inbox.get('panel')[0], requestId: '1' });
receive(inbox.get('panel')[1]);
receive(inbox.get('panel')[1]);
now = 1000;
receive(inbox.get('panel')[3]);
assert.deepEqual(delivered.map((m) => m.seq ?? m.throughSeq), [0, 1]);
assert.equal(subscriptions.at(-1).afterSeq, 1);
heartbeat();
const restarted = createAppEvents((_, message) => receive(message), { epoch: 'two' });
restarted.subscribe('panel', subscriptions.at(-1));
restarted.publish('agent.state', { agentId: 'agent', status: 'working' });
assert.deepEqual(delivered.slice(-2).map((m) => m.epoch), ['two', 'two']);
console.log('app event stream tests: passed');

const coreMessages = [];
const coreStream = createAppEvents((_, event) => coreMessages.push(event));
coreStream.subscribe('overlay', { requestId: 'subscribe-core' });
publishCoreEvent(coreStream.publish, 'lookup_finished', { facts: 2, excerpts: 1, coverage: false, needsWeb: true, text: 'private' }, 'turn-core');
assert.equal(coreMessages.at(-1).kind, 'core.lookup_finished');
assert.equal(coreMessages.at(-1).turnId, 'turn-core');
assert.deepEqual(coreMessages.at(-1).payload, { facts: 2, excerpts: 1, coverage: false, needsWeb: true });
