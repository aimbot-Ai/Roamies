// owner.json: who owns this install, next to settings.json in ~/Roamies/Data. The backend reads it once, at start; only
// owner-config.mjs (a command a person runs) writes it. Nothing a window, tool or model can send reaches it, and
// safety.mjs keeps tools off it. Imports no datadir.mjs, whose first use can move data.
import { randomBytes } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

export const SIMULATED_TIERS = Object.freeze(['free', 'paid']);
export const isSimulatedTier = (tier) => SIMULATED_TIERS.includes(tier);
const MAX_BYTES = 16 * 1024, MAX_OWNERS = 20;
const KEYS = new Set(['version', 'ownerIds', 'accountId', 'simulate']);
export const isAccountId = (id) => typeof id === 'string' && /^[A-Za-z0-9][A-Za-z0-9._@+-]{0,63}$/.test(id);

/** GRIFFIN_OWNER_FILE (an absolute path) stands in for the real one in tests. */
export const ownerFile = (env = process.env) => env.GRIFFIN_OWNER_FILE?.trim()
  || path.join(env.ROAMIES_DATA_DIR || os.homedir(), 'Roamies', 'Data', 'owner.json');

/** { version: 1, ownerIds: [...], accountId, simulate?: "free" | "paid" | null } exactly, or it says why not. */
export function checkOwnerConfig(value) {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return { error: 'not an object' };
  if (Object.keys(value).some((key) => !KEYS.has(key))) return { error: 'unknown field' };
  if (value.version !== 1) return { error: 'unsupported version' };
  if (!Array.isArray(value.ownerIds) || !value.ownerIds.length || value.ownerIds.length > MAX_OWNERS || !value.ownerIds.every(isAccountId)) return { error: 'invalid ownerIds' };
  if (!isAccountId(value.accountId)) return { error: 'invalid accountId' };
  const simulate = value.simulate ?? null;
  if (simulate !== null && !isSimulatedTier(simulate)) return { error: 'invalid simulate' };
  return { config: Object.freeze({ version: 1, ownerIds: Object.freeze([...value.ownerIds]), accountId: value.accountId, simulate }) };
}

/** The checked config, or null: missing is quiet, anything wrong is logged (never what's in it) and grants nothing. */
export function readOwnerConfig({ file = ownerFile(), log = (message) => console.error(`[owner] ${message}`) } = {}) {
  const ignored = (why) => { log(`owner.json ignored: ${why}`); return null; };
  if (!path.isAbsolute(file)) return ignored('its path is not absolute');
  let text, value;
  try {
    const stat = fs.lstatSync(file);
    if (!stat.isFile()) return ignored('not a regular file');
    if (stat.size > MAX_BYTES) return ignored('too large');
    text = fs.readFileSync(file, 'utf8');
  } catch (e) {
    return e.code === 'ENOENT' ? null : ignored(`unreadable (${e.code ?? 'error'})`);
  }
  try { value = JSON.parse(text); } catch { return ignored('not valid JSON'); }
  const { config, error } = checkOwnerConfig(value);
  return config ?? ignored(error);
}

/** Atomic (temp file, fsync, rename) and private. The folder must be there already: making ~/Roamies/Data here would
 *  skip a data move that's still to come. */
export function writeOwnerConfig(value, file = ownerFile()) {
  const { config, error } = checkOwnerConfig(value);
  if (error) throw new Error(`owner config: ${error}`);
  if (!path.isAbsolute(file)) throw new Error('The owner file path must be absolute.');
  if (!fs.existsSync(path.dirname(file))) throw new Error(`${path.dirname(file)} doesn't exist yet; start the app once first.`);
  const tmp = `${file}.${process.pid}.${randomBytes(3).toString('hex')}.tmp`;
  try {
    const fd = fs.openSync(tmp, 'wx', 0o600);
    try { fs.writeFileSync(fd, JSON.stringify(config, null, 2) + '\n'); fs.fsyncSync(fd); } finally { fs.closeSync(fd); }
    fs.renameSync(tmp, file);
  } finally { fs.rmSync(tmp, { force: true }); }
  return config;
}
