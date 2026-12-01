import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { test } from 'node:test';
import { hashItem } from '../sync.mjs';
import { createChatMemory, loadChatSessions } from '../chat-memory.mjs';
import { applyCoreCorrection, classifyCoreTurn, coreResponseFilter, coreRules, formatCoreFact, prepareCoreTurn } from '../griffin-core.mjs';

test('Griffin Core C1-C6 with local memory and a mock search tool', async () => {
  const storeUrl = new URL('../store.mjs', import.meta.url);
  const store = await import(storeUrl);
  const memoryFile = path.join(store.DIR, 'memory.json');
  const legacy = { id: 'flegacy', text: 'Mike uses Chrome.', createdAt: 42, futureField: { kept: true } };
  const initial = { version: 1, commitments: [], facts: [legacy], futureTopLevel: true };
  await fs.mkdir(store.DIR, { recursive: true });
  await fs.writeFile(memoryFile, JSON.stringify(initial));
  const [original] = store.listFacts();
  assert.equal(original.verificationStatus, 'unverified');
  assert.equal(original.source, null);
  assert.equal(original.updatedAt, 42);
  assert.deepEqual(original.relationships, []);
  assert.deepEqual(original.corrections, { history: [], count: 0 });
  assert.deepEqual(JSON.parse(await fs.readFile(memoryFile, 'utf8')), initial);

  const historic = { ...store.newSession('qwen', 'griffin-qwen'), id: '20000101-000000-123456',
    messages: [{ role: 'user', content: 'The lighthouse project is called Northstar.', griffinTurnId: 'lighthouse' }] };
  await store.saveSession(historic);
  await store.saveSession({ ...store.newSession('qwen', 'griffin-qwen'), messages: [{ role: 'user', content: 'New session' }] });
  await store.pruneSessions({ activeSessions: 1 });
  const chatMemory = createChatMemory(() => loadChatSessions(store.DIR));
  const timeline = [];
  const options = {
    chatMemory, onEvent: (name, payload) => timeline.push({ name, ...payload }),
    webSearch: async (args) => { timeline.push({ name: 'tool', args }); return 'Fixture result with https://example.org/source'; },
  };

  // C1 and C2: a recall question reads archived evidence before the model gets its prompt.
  assert.deepEqual(classifyCoreTurn('Say hi'), { factual: false, relevant: false, publicQuestion: false });
  const recall = await prepareCoreTurn('What did we call the lighthouse project?', options);
  timeline.push({ name: 'answer' });
  assert.deepEqual(timeline.map(({ name }) => name), ['lookup_started', 'lookup_finished', 'answer']);
  assert.match(recall.context, /Northstar/);
  assert.equal(recall.needsWeb, false);

  // C3 and C5: inference does not count as verified coverage, and its source remains unknown.
  const inference = await store.addFact('The capital of France is Paris.', { verificationStatus: 'inferred' });
  assert.match(formatCoreFact(inference), /"verificationStatus":"inferred","source":null/);
  timeline.length = 0;
  const gap = await prepareCoreTurn('What is the capital of France?', options);
  assert.equal(gap.needsWeb, true);
  assert.deepEqual(timeline.map(({ name }) => name), ['lookup_started', 'lookup_finished', 'web_search', 'tool']);
  assert.match(gap.context, /example\.org\/source/);
  await store.addFact(inference.text, { verificationStatus: 'verified', source: { url: 'https://example.org/source' } });
  assert.equal((await prepareCoreTurn('What is the capital of France?', options)).needsWeb, false);
  assert.equal((await prepareCoreTurn('What is the latest population of France?', options)).needsWeb, true);
  assert.equal((await prepareCoreTurn('What is my private project?', options)).needsWeb, false);
  assert.match(coreRules, /Label inferences explicitly/);
  assert.match(coreRules, /never invent a citation/);

  // C4: recurring explicit corrections retain identity and all links across a disk reload.
  const related = await store.addFact('Mike develops desktop apps.', {
    relationships: [{ type: 'related_to', targetType: 'fact', targetId: legacy.id }],
  });
  const links = [{ type: 'mentioned_in', targetType: 'node', targetId: 'lighthouse' }, { type: 'uses', targetType: 'entity', targetId: 'firefox' }];
  await store.addFact(legacy.text, { relationships: links });
  const source = { type: 'user_correction', sessionId: historic.id };
  let corrected;
  for (let count = 1; count <= 2; count++) {
    corrected = await applyCoreCorrection('Actually, I use Firefox, not Chrome.', store.listFacts(),
      { userName: 'Mike', source, onEvent: options.onEvent });
    assert.equal(corrected.corrections.count, count);
  }
  assert.equal(timeline.filter(({ name }) => name === 'correction_saved').length, 2);
  assert.equal(corrected.id, legacy.id);
  assert.equal(corrected.text, 'Mike uses Firefox.');
  assert.equal(corrected.verificationStatus, 'verified');
  assert.equal(corrected.createdAt, 42);
  assert.deepEqual(corrected.relationships.slice(0, links.length), links);
  assert.ok(corrected.relationships.some(({ type, id }) => type === 'corrected_in' && id === historic.id));
  assert.equal((await store.addFact(legacy.text)).text, corrected.text);
  assert.notEqual(hashItem('f', corrected), hashItem('f', { ...corrected, corrections: { ...corrected.corrections, count: 1 } }));
  const reopened = await import(storeUrl.href + '?reopen');
  assert.deepEqual(reopened.listFacts().find(({ id }) => id === legacy.id), corrected);
  assert.deepEqual(reopened.listFacts().find(({ id }) => id === related.id).relationships, related.relationships);
  assert.equal(JSON.parse(await fs.readFile(memoryFile, 'utf8')).futureTopLevel, true);
  assert.deepEqual(corrected.futureField, legacy.futureField);
  await reopened.deleteSession(historic.id);
  assert.equal(reopened.listFacts().find(({ id }) => id === corrected.id).source.sessionId, undefined);
  await reopened.forgetFact(corrected.id);
  assert.deepEqual(reopened.listFacts().find(({ id }) => id === related.id).relationships, []);
  assert.equal(reopened.listFacts().some(({ id }) => id === corrected.id), false);
  await reopened.clearFacts();
  assert.deepEqual(JSON.parse(await fs.readFile(memoryFile, 'utf8')).facts, []);

  // C6: no personal-belief phrase leaks even when split across provider chunks.
  const filter = coreResponseFilter(options.onEvent);
  const reply = ['Based on cost, I per', 'sonally th', 'ink it is good. I believe', ' so.'].map((chunk) => filter.push(chunk)).join('') + filter.flush();
  assert.equal(reply, 'Based on cost, The assessment is it is good. The assessment is so.');
  assert.equal(timeline.filter(({ name }) => name === 'subjective_framing_rewritten').length, 2);
});
