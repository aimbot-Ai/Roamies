// Griffin's Connections page reads the owner's approval mode and their added MCP connections, and nothing else.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { connectionsSnapshot, permissionMode } from '../griffin-connections.mjs';

test('the approval mode follows the General page settings', () => {
  assert.equal(permissionMode({}).mode, 'off');
  assert.equal(permissionMode({ allowActions: false, skipAllow: true }).mode, 'off');
  assert.deepEqual(permissionMode({ allowActions: true }), { mode: 'ask', label: 'Ask before changes', detail: 'Griffin asks before risky steps.' });
  assert.equal(permissionMode({ allowActions: true, skipAllow: true }).mode, 'skip');
});

test('connections carry names and states only, never where they run or their errors', () => {
  const status = [
    { name: 'linear', remote: true, where: 'https://mcp.example/mcp', enabled: true, state: 'connected', toolCount: 3, error: null },
    { name: 'files', remote: false, where: 'npx files-server', enabled: false, state: 'off', toolCount: 0, error: 'x' },
    { name: 'odd', state: 'weird' },
    { nope: true },
  ];
  const s = connectionsSnapshot(status, { mcpTrust: { linear: 'always' }, allowActions: true });
  assert.equal(s.trustAll, false);
  assert.equal(s.permissions.mode, 'ask');
  assert.deepEqual(s.connections, [
    { name: 'linear', remote: true, enabled: true, state: 'connected', trust: 'always' },
    { name: 'files', remote: false, enabled: false, state: 'off', trust: 'ask' },
    { name: 'odd', remote: false, enabled: true, state: 'idle', trust: 'ask' },
  ]);
  assert.ok(!JSON.stringify(s).includes('example'));
});

test('no connections gives an empty list; trust-all marks every connection', () => {
  assert.deepEqual(connectionsSnapshot(undefined).connections, []);
  const s = connectionsSnapshot([{ name: 'a', state: 'idle' }], { mcpTrustAll: true });
  assert.equal(s.trustAll, true);
  assert.equal(s.connections[0].trust, 'always');
});
