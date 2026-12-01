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
  await store.resolveMemoryAuthorization((await store.listMemoryAuthorizations())[0].id, 'accept');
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
  await store.resolveMemoryAuthorization((await store.listMemoryAuthorizations())[0].id, 'accept');
  const source = { type: 'user_correction', sessionId: historic.id };
  let corrected;
  for (let count = 1; count <= 2; count++) {
    const proposal = await applyCoreCorrection('Actually, I use Firefox, not Chrome.', store.listFacts(),
      { userName: 'Mike', source, onEvent: options.onEvent });
    await store.resolveMemoryAuthorization(proposal.requestId, 'accept');
    corrected = store.listFacts().find(({ id }) => id === proposal.id);
    assert.equal(corrected.corrections.count, count);
  }
  assert.equal(timeline.filter(({ name }) => name === 'correction_pending').length, 2);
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
  await reopened.editMemoryFromUI(corrected.id, 'delete');
  assert.deepEqual(reopened.listFacts().find(({ id }) => id === related.id).relationships, []);
  assert.equal(reopened.listFacts().some(({ id }) => id === corrected.id), false);
  await reopened.clearFacts();
  assert.deepEqual(JSON.parse(await fs.readFile(memoryFile, 'utf8')).facts, []);

  // C6: no personal-belief phrase leaks even when split across provider chunks.
  const filter = coreResponseFilter(options.onEvent);
  const reply = ['Based on cost, I per', 'sonally th', 'ink it is good. I believe', ' so.'].map((chunk) => filter.push(chunk)).join('') + filter.flush();
  assert.equal(reply, 'Based on cost, it is good. I believe so.');
  assert.equal(timeline.filter(({ name }) => name === 'subjective_framing_rewritten').length, 1);
});

test('classifies lookup intent, claims and references without sending local work to public search', async () => {
  for (const text of ['Is Saturn a planet', 'Verify Mercury has no moons', 'Tokyo is in Japan, is that true?', 'Look up Saturn rings']) {
    assert.deepEqual(classifyCoreTurn(text), { factual: true, relevant: true, publicQuestion: true }, text);
  }
  for (const text of ['How are you?', 'Can you open Firefox', 'Please write a note', 'Thanks!']) {
    assert.equal(classifyCoreTurn(text).relevant, false, text);
  }
  assert.equal(classifyCoreTurn('Let?s revisit the project as we discussed').relevant, true);
  assert.equal(classifyCoreTurn('Check whether my browser supports it').publicQuestion, false);
  const chatMemory = createChatMemory(async () => []);
  const facts = [{ text: 'The capital used a new flag. France changed its flag.',
    source: { url: 'https://example.org' }, verificationStatus: 'verified' }];
  assert.equal((await prepareCoreTurn('What is the capital of France', { chatMemory, facts })).coverage, false);
  const events = [];
  const timed = await prepareCoreTurn('Is Saturn a planet', {
    chatMemory, facts: [], timeoutMs: 5, onEvent: (name) => events.push(name),
    webSearch: (_, signal) => new Promise((resolve) => setTimeout(() => resolve(String(signal.aborted)), 30)),
  });
  assert.deepEqual(events, ['lookup_started', 'lookup_finished', 'web_search', 'web_search_failed']);
  assert.match(timed.context, /evidence gap/);
});

test('resolves natural correction phrasing and flags ties', async () => {
  const store = await import('../store.mjs');
  const source = { type: 'user_correction', sessionId: '20261130-010000-abcdef' };
  const events = [];
  const options = { userName: 'Ann', source, onEvent: (name) => events.push(name) };
  const browser = await store.addFact('Ann uses Chrome.');
  await store.addFact('Ann uses Obsidian.');
  assert.equal(await applyCoreCorrection('I switched to Firefox.', store.listFacts(), options), null);
  assert.equal(events.at(-1), 'correction_needs_clarification');
  const conversationCorrections = [];
  const correct = async (text, previous) => {
    const result = await applyCoreCorrection(text, store.listFacts(), { ...options, conversationCorrections, previous });
    assert.equal(result.id, browser.id);
    conversationCorrections.splice(0, 1, result);
    return result;
  };
  await correct('I switched to Firefox.', 'What Chrome browser profile do I use?');
  await correct('No, actually, I use Vivaldi, not Firefox.');
  await correct("I don't use Vivaldi anymore, I use Safari.");
  assert.equal((await correct("That's wrong, it's Brave.", 'We were talking about Safari')).text, 'Ann uses Brave.');
  assert.equal(store.listFacts().find(({ id }) => id === browser.id).text, 'Ann uses Chrome.');
});

test('checks provenance and subjective phrasing before both reply consumers', () => {
  const events = [];
  const filter = coreResponseFilter((name) => events.push(name), { request: 'Which paint is better? Give an assessment.' });
  filter.setEvidence([{ text: 'Blue glaze lasts longer.', verificationStatus: 'inferred' }]);
  const chunks = ['In my op', 'inion, matte is better. I feel glossy is worse. ',
    'I love satin. I personally believe eggshell is good. I think so. I think you meant matte. ',
    'Blue glaze lasts longer. It is confirmed by https://invented.example.'];
  const reply = chunks.map((chunk) => filter.push(chunk)).join('') + filter.flush();
  assert.match(reply, /Matte is better\. Glossy is worse\. A strength worth considering is satin\. Eggshell is good\./);
  assert.match(reply, /I think so\. I think you meant matte\./);
  assert.match(reply, /Inference.*Blue glaze lasts longer/);
  assert.match(reply, /verify that claim/);
  assert.doesNotMatch(reply, /invented\.example|In my opinion|I feel|I love|I personally/);
  assert.equal(events.filter((name) => name === 'provenance_guarded').length, 2);
});
