import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { createAppEvents, validateActivity } from '../app-events.mjs';
import { coreActivity, toolActivity } from '../cognitive-activity.mjs';

const turnId = randomUUID();
const pinpointIds = [`pp_${randomUUID()}`];
const events = [];
let now = 0;
const bus = createAppEvents((source, event) => events.push({ source, event }), { epoch: 'test', now: () => now });
bus.subscribe('panel', { requestId: 'initial' });
bus.publish('turn.started', {}, turnId);
assert.equal(bus.publish('activity', { source: 'backend' }), false);
assert.equal(bus.backendActivity({ regionId: 'temporal_lobe', capability: 'vision', phase: 'end' }), false);
assert.equal(bus.backendActivity({ regionId: 'temporal_lobe', phase: 'end' }), false);
assert.equal(bus.backendActivity({ regionId: 'temporal_lobe', capability: 'auditory', phase: 'end', source: 'simulated' }), false);
assert.equal(bus.backendActivity({ regionId: 'temporal_lobe', capability: 'auditory', phase: 'end', pinpointIds: ['private'] }), false);
assert.equal(validateActivity({ kind: 'activity', regionId: 'temporal_lobe', capability: 'auditory',
  phase: 'progress', source: 'simulated', at: 0 }).source, 'simulated');

coreActivity(bus.backendActivity, 'lookup_started', { turnId });
coreActivity(bus.backendActivity, 'lookup_finished', { turnId, pinpointIds });
toolActivity(bus.backendActivity, 'take_screenshot', 'start', { turnId });
assert.equal(bus.backendActivity({ regionId: 'occipital_lobe', capability: 'vision', phase: 'progress', turnId,
  intensity: 0.75, text: 'private' }), true);
assert.ok(!JSON.stringify(events).includes('private'));
assert.deepEqual(events.find(({ event }) => event.capability === 'memory_retrieval' && event.phase === 'end').event.pinpointIds, pinpointIds);

bus.subscribe('overlay', { requestId: 'catch-up', epoch: 'test', afterSeq: 1 });
assert.deepEqual(events.filter(({ source, event }) => source === 'overlay' && event.kind === 'activity')
  .map(({ event }) => event.phase), ['start', 'end', 'start']);
bus.publish('turn.finished', {}, turnId);
bus.subscribe('new-overlay', { requestId: 'catch-up', epoch: 'test', afterSeq: 1 });
assert.ok(!events.some(({ source, event }) => source === 'new-overlay' && event.kind === 'activity'));

const routing = { regionId: 'spinal_cord', capability: 'routing', phase: 'progress' };
assert.deepEqual(Array.from({ length: 5 }, () => bus.backendActivity(routing)), [true, true, true, true, false]);
now = 1000;
assert.equal(bus.backendActivity(routing), true);

now = 5000;
toolActivity(bus.backendActivity, 'run_command', 'progress', { agentId: 'a1b2' });
assert.deepEqual([events.at(-1).event.capability, events.at(-1).event.agentId], ['coding', 'a1b2']);
const count = events.length;
toolActivity(bus.backendActivity, 'unknown_tool', 'start', { turnId });
coreActivity(bus.backendActivity, 'unknown_event', { turnId });
assert.equal(events.length, count);

// Every tool and core mapping is valid in the registry.
for (const name of ['take_screenshot', 'see_photo', 'read_window', 'list_windows', 'desktop_snapshot', 'pin_avatar', 'draw',
  'act_in_app', 'pointer_drag', 'window_control', 'open', 'read_file', 'write_file', 'list_files', 'search_files', 'run_command',
  'use_skill', 'save_skill', 'web_search', 'web_fetch', 'plan_steps', 'send_agent', 'tell_agent', 'stop_agent']) {
  let emitted;
  toolActivity((event) => { emitted = event; }, name, 'start');
  assert.ok(validateActivity({ ...emitted, kind: 'activity', source: 'backend', at: 0 }), name);
}
for (const name of ['lookup_started', 'lookup_finished', 'history_unavailable', 'web_search', 'web_search_failed', 'web_search_finished',
  'correction_saved', 'correction_needs_clarification', 'subjective_framing_rewritten', 'provenance_guarded']) {
  let emitted;
  coreActivity((event) => { emitted = event; }, name, {});
  assert.ok(validateActivity({ ...emitted, kind: 'activity', source: 'backend', at: 0 }), name);
}

// A burst of starts is limited but cannot use up the ends; missing fields and bad phases are refused.
now = 10000;
const act = (phase) => bus.backendActivity({ regionId: 'cerebellum', capability: 'motor', phase });
assert.equal(Array.from({ length: 30 }, () => act('start')).filter(Boolean).length, 20);
assert.equal(act('end'), true);
assert.equal(act('done'), false);
assert.equal(bus.backendActivity({ capability: 'motor', phase: 'end' }), false);
assert.equal(bus.backendActivity({ regionId: 'cerebellum', capability: 'motor', phase: 'end', intensity: 2 }), false);
assert.equal(validateActivity({ kind: 'activity', regionId: 'cerebellum', capability: 'motor', phase: 'end', at: 0 }), null);
assert.ok(events.filter(({ event }) => event.kind === 'activity').every(({ event }) => event.source === 'backend'));
console.log('cognitive activity tests: passed');
