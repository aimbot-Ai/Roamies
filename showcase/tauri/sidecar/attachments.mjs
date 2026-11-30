import { randomUUID } from 'node:crypto';
import { constants } from 'node:fs';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { SAFE, checkRead } from './safety.mjs';

export const MAX_ATTACHMENT_BYTES = 10 * 1024 * 1024;
export const MAX_ATTACHMENTS = 4;
const EXPIRES_MS = 5 * 60_000;
const MAX_PENDING_BYTES = 4 * MAX_ATTACHMENT_BYTES;
const textTypes = new Map([['.txt', 'text/plain'], ['.md', 'text/markdown'], ['.csv', 'text/csv']]);
const images = new Map([
  ['.png', ['image/png', (b) => b.subarray(0, 8).equals(Buffer.from('89504e470d0a1a0a', 'hex'))]],
  ['.jpg', ['image/jpeg', (b) => b.subarray(0, 3).equals(Buffer.from('ffd8ff', 'hex'))]],
]);
images.set('.jpeg', images.get('.jpg'));

function contentOf(ext, bytes) {
  const image = images.get(ext);
  if (image && image[1](bytes)) {
    return { mime: image[0], part: { type: 'image', data: bytes.toString('base64'), mediaType: image[0] } };
  }
  if (!textTypes.has(ext)) throw new Error('unsupported_type');
  let text;
  try { text = new TextDecoder('utf-8', { fatal: true }).decode(bytes); } catch { throw new Error('unsupported_type'); }
  if (/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/.test(text)) throw new Error('unsupported_type');
  const limit = 24_000;
  return { mime: textTypes.get(ext), part: { type: 'text', text: text.length > limit ? text.slice(0, limit) + '\n[Attachment text truncated to fit the prompt.]' : text } };
}

export async function snapshotFile(file, home = os.homedir()) {
  if (typeof file !== 'string' || !path.isAbsolute(file) || /^[/\\]{2}/.test(file)) throw new Error('invalid_path');
  const ext = path.extname(file).toLowerCase();
  if (!images.has(ext) && !textTypes.has(ext)) throw new Error('unsupported_type');
  if (checkRead(file, home).level !== SAFE) throw new Error('blocked_path');
  const real = await fs.realpath(file);
  const same = (a, b) => process.platform === 'win32' ? a.toLowerCase() === b.toLowerCase() : a === b;
  if (!same(path.resolve(file), real) || checkRead(real, home).level !== SAFE) throw new Error('blocked_path');
  const handle = await fs.open(real, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0) | (constants.O_NONBLOCK ?? 0));
  try {
    const before = await handle.stat();
    const located = await fs.lstat(real);
    if (!before.isFile() || !located.isFile() || before.dev !== located.dev || before.ino !== located.ino || !same(await fs.realpath(real), real)) {
      throw new Error('invalid_path');
    }
    if (before.size > MAX_ATTACHMENT_BYTES) throw new Error('too_large');
    const bytes = Buffer.alloc(before.size);
    let offset = 0;
    while (offset < bytes.length) {
      const { bytesRead } = await handle.read(bytes, offset, bytes.length - offset, offset);
      if (!bytesRead) break;
      offset += bytesRead;
    }
    const after = await handle.stat();
    if (offset !== bytes.length || after.size !== before.size || after.mtimeMs !== before.mtimeMs) throw new Error('file_changed');
    return { ...contentOf(ext, bytes), size: bytes.length, name: path.basename(file) };
  } finally {
    await handle.close();
  }
}

const selectionErrors = new Set(['invalid_path', 'blocked_path', 'unsupported_type', 'too_large', 'file_changed', 'capacity']);

export function createAttachments({ now = Date.now, read = snapshotFile } = {}) {
  const pending = new Map();
  let bytes = 0, selecting = false;
  const release = (id, item) => { pending.delete(id); bytes -= item.size; };
  const prune = () => {
    for (const [id, item] of pending) if (item.expires <= now()) release(id, item);
  };
  async function select(source, paths) {
    if (!Array.isArray(paths) || paths.length > MAX_ATTACHMENTS) return { status: 'error', errorCode: 'too_many_files' };
    if (!paths.length) return { status: 'cancelled', files: [] };
    if (selecting) return { status: 'busy', files: [] };
    selecting = true;
    try {
      prune();
      const files = [];
      for (const file of paths) files.push(await read(file));
      const added = files.reduce((total, file) => total + file.size, 0);
      if (bytes + added > MAX_PENDING_BYTES || pending.size + files.length > 32) throw new Error('capacity');
      const expires = now() + EXPIRES_MS;
      const metadata = files.map((file) => {
        const attachmentId = randomUUID();
        pending.set(attachmentId, { ...file, source, expires });
        return { attachmentId, mime: file.mime, size: file.size, name: file.name };
      });
      bytes += added;
      return { status: 'ok', files: metadata };
    } catch (e) {
      return { status: 'error', errorCode: selectionErrors.has(e.message) ? e.message : 'unreadable_file' };
    } finally {
      selecting = false;
    }
  }
  function take(source, ids) {
    prune();
    if (!Array.isArray(ids) || ids.length > MAX_ATTACHMENTS || new Set(ids).size !== ids.length) return null;
    const items = ids.map((id) => pending.get(id));
    if (items.some((file) => !file || file.source !== source)) return null;
    for (const [i, id] of ids.entries()) release(id, items[i]);
    return items.map(({ name, part }) => ({ name, part }));
  }
  return { select, take };
}
