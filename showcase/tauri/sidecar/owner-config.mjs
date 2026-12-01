#!/usr/bin/env node
// Makes this install its owner's (docs/OWNER-ACCESS.md). Run by a person, never by the app: nothing imports this file,
// and it isn't in the app bundle. A change takes effect the next time the app starts.
import { rmSync } from 'node:fs';
import { parseArgs } from 'node:util';
import { isAccountId, isSimulatedTier, ownerFile, readOwnerConfig, writeOwnerConfig } from './owner-file.mjs';

const USAGE = `Usage: node owner-config.mjs <command> [--file <absolute path>]
  enable --account <id>        this install runs as that owner
  simulate free|paid|off       preview a customer's plan (only ever takes rights away)
  status                       what the file says
  disable                      remove the file: back to the default account`;

function run() {
  const { values, positionals: [command, tier, ...rest] } = parseArgs({ allowPositionals: true, options: { account: { type: 'string' }, file: { type: 'string' } } });
  const file = values.file ?? ownerFile();
  if (rest.length || (tier !== undefined && command !== 'simulate')) throw new Error(USAGE);
  if (command === 'enable') {
    if (!isAccountId(values.account)) throw new Error('--account needs an id: letters, digits and . _ @ + -, up to 64, starting with a letter or digit.');
    writeOwnerConfig({ version: 1, ownerIds: [values.account], accountId: values.account, simulate: null }, file);
    return `Owner access is on in ${file}. Restart the app.`;
  }
  if (command === 'simulate') {
    if (tier !== 'off' && !isSimulatedTier(tier)) throw new Error(USAGE);
    const config = readOwnerConfig({ file });
    if (!config) throw new Error('There is no valid owner file; run enable first.');
    writeOwnerConfig({ ...config, simulate: tier === 'off' ? null : tier }, file);
    return `Simulation is ${tier} in ${file}. Restart the app.`;
  }
  if (command === 'status') {
    const config = readOwnerConfig({ file });
    if (!config) return `Not set up in ${file}.`;
    const who = config.ownerIds.includes(config.accountId) ? `Owner: ${config.accountId}` : `Not an owner: ${config.accountId} is not in ownerIds`;
    return `${who}${config.simulate ? `, simulating ${config.simulate}` : ''} (${file}).`;
  }
  if (command === 'disable') {
    rmSync(file, { force: true });
    return `Owner access is off (removed ${file}). Restart the app.`;
  }
  throw new Error(USAGE);
}

try { console.log(run()); } catch (e) { console.error(e.message); process.exitCode = 1; }
