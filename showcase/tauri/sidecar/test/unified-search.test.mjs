import assert from 'node:assert/strict';
import { createUnifiedSearch } from '../unified-search.mjs';

let saved, writes = 0;
let records = [{
  id: 'pp_1', type: 'pinpoint', kind: 'decision', title: 'Ship on Friday', content: 'Ship on Friday after review.',
  regionId: 'frontal_lobe', anchor: { x: 290, y: 10, z: 210 }, projectIds: ['p1'], sources: [], relatedIds: ['pp_2'],
}];
const open = () => createUnifiedSearch({
  sources: () => records,
  read: () => saved,
  write: async (data) => { saved = structuredClone(data); writes++; },
  remove: async () => { saved = undefined; },
});
const search = open();
const query = { query: 'Friday review', projectId: 'p1', relatedTo: 'pp_2' };
assert.deepEqual((await search.search(query)).items[0].anchor, records[0].anchor);
assert.equal((await search.search({ ...query, type: 'fact' })).items.length, 0);
assert.equal((await open().search(query)).items.length, 1);
assert.equal(writes, 1);
saved.rows[0].text = 'corrupt';
assert.equal((await open().search(query)).items.length, 1);
assert.equal(writes, 2);
records = [];
await search.purge();
assert.equal(saved, undefined);
assert.deepEqual(await search.search(query), { items: [] });
