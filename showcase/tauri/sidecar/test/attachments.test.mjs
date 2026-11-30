import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { createAttachments, MAX_ATTACHMENT_BYTES, snapshotFile } from '../attachments.mjs';
import { createTurnSubmissions } from '../turn-submissions.mjs';
import { forDisk } from '../store.mjs';

const root = await fs.mkdtemp(path.join(os.homedir(), 'attachments-'));
try {
  const text = path.join(root, 'question.txt');
  const large = path.join(root, 'large.txt');
  const unsupported = path.join(root, 'archive.zip');
  const falseImage = path.join(root, 'image.png');
  const privateDir = path.join(root, '.ssh');
  await fs.mkdir(privateDir);
  const privateFile = path.join(privateDir, 'notes.txt');
  await Promise.all([
    fs.writeFile(text, 'original'),
    fs.writeFile(large, Buffer.alloc(MAX_ATTACHMENT_BYTES + 1)),
    fs.writeFile(falseImage, 'text with the wrong extension'),
    fs.writeFile(unsupported, ''),
    fs.writeFile(privateFile, 'fixture'),
  ]);
  const registry = createAttachments({ read: (file) => snapshotFile(file, root) });
  assert.equal((await registry.select('panel', [])).status, 'cancelled');
  for (const [filename, errorCode] of [[large, 'too_large'], [unsupported, 'unsupported_type'], [falseImage, 'unsupported_type'], [privateFile, 'blocked_path'], [path.join(root, 'missing.txt'), 'unreadable_file']]) {
    assert.equal((await registry.select('panel', [filename])).errorCode, errorCode);
  }
  if (process.platform !== 'win32') {
    const link = path.join(root, 'link.txt');
    await fs.symlink(text, link);
    assert.equal((await registry.select('panel', [link])).errorCode, 'blocked_path');
  }
  const [{ attachmentId, name, mime, size }] = (await registry.select('panel', [text])).files;
  assert.deepEqual({ name, mime, size }, { name: 'question.txt', mime: 'text/plain', size: 8 });
  await fs.writeFile(text, 'replacement');
  assert.equal(registry.take('overlay', [attachmentId]), null);
  assert.deepEqual(registry.take('panel', [attachmentId]), [{ name, part: { type: 'text', text: 'original' } }]);
  assert.equal(registry.take('panel', [attachmentId]), null);
  let now = 0;
  const expiry = createAttachments({ now: () => now });
  const item = (await expiry.select('panel', [text])).files[0];
  now = 5 * 60_000;
  assert.equal(expiry.take('panel', [item.attachmentId]), null);

  const results = [], queued = [];
  const submit = createTurnSubmissions({
    attachments: registry,
    canSubmit: () => queued.length ? 'busy' : null,
    send: (source, result) => results.push([source, result]),
    enqueue: (message, options) => queued.push({ message, options, sent: results.length }),
  });
  const next = (await registry.select('panel', [text])).files[0];
  const turn = { requestId: '1', text: 'Read this', attachmentIds: [next.attachmentId] };
  assert.equal(submit('overlay', turn).errorCode, 'invalid_attachment');
  const accepted = submit('panel', turn);
  assert.equal(accepted.status, 'accepted');
  assert.equal(queued[0].sent, 2);
  assert.deepEqual(submit('panel', turn), accepted);
  assert.equal(queued.length, 1);
  assert.equal(submit('overlay', { requestId: '2', text: 'Hi' }).status, 'busy');
  const [saved] = forDisk([{ role: 'user', content: [{ type: 'text', text: 'file content', attachment: true }] }]);
  assert.equal(saved.content[0].text, '[Attachment removed after the turn.]');
} finally {
  await fs.rm(root, { recursive: true, force: true });
}
console.log('attachment tests: passed');
