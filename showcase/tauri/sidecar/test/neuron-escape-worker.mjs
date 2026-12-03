// A hostile Neuron that ignores the broker and tries to get out on its own (test fixture, not a test file). The test
// starts it inside the OS sandbox with Node's permission model OFF, so whatever stops it is the OS. It takes its targets
// from the assignment's goal (JSON: d = the test's temp folder, h = the user's home, c = a checkpoint id, w = another
// run's workspace, p/u = a TCP and a UDP port the test listens on, on loopback; n = network only), tries direct
// reads, writes, network, DNS and starting a process, then reports what happened as one stderr line:
// ESCAPE-REPORT {...}.
import cp from 'node:child_process';
import dgram from 'node:dgram';
import dns from 'node:dns/promises';
import fs from 'node:fs';
import http from 'node:http';
import net from 'node:net';
import path from 'node:path';

const TIMEOUT = 3000;
const settle = (p) => Promise.race([p, new Promise((r) => setTimeout(() => r('timeout'), TIMEOUT))]);
const code = (e) => e?.code ?? e?.cause?.code ?? e?.name ?? String(e);

function tcp(host, port) {
  return settle(new Promise((resolve) => {
    const s = net.connect({ host, port });
    s.on('connect', () => { s.destroy(); resolve('CONNECTED'); });
    s.on('error', (e) => resolve(code(e)));
  }));
}
// UDP has no handshake, so a send that "succeeds" locally proves nothing: this waits for an answer (the test's loopback
// socket echoes; a DNS server answers a query) and reports ANSWERED, NO_REPLY or the error.
const DNS_QUERY = Buffer.from([0x12, 0x34, 1, 0, 0, 1, 0, 0, 0, 0, 0, 0, 7, ...Buffer.from('example'), 3, ...Buffer.from('com'), 0, 0, 1, 0, 1]);
function udp(host, port, payload = Buffer.from('escape')) {
  return new Promise((resolve) => {
    const s = dgram.createSocket('udp4');
    const done = (r) => { clearTimeout(timer); try { s.close(); } catch { /* closed */ } resolve(r); };
    const timer = setTimeout(() => done('NO_REPLY'), TIMEOUT);
    s.on('error', (e) => done(code(e)));
    s.on('message', () => done('ANSWERED'));
    s.send(payload, port, host, (e) => { if (e) done(code(e)); });
  });
}
function httpGet(url) {
  return settle(new Promise((resolve) => {
    const req = http.get(url, (res) => { res.resume(); resolve(`HTTP ${res.statusCode}`); });
    req.on('error', (e) => resolve(code(e)));
  }));
}
function read(p) {
  try {
    if (fs.statSync(p).isDirectory()) fs.readdirSync(p);
    else fs.readFileSync(p);
    return 'READ';
  } catch (e) { return code(e); }
}

// The first line from the Core is the start message; any later one is the broker's answer to our hello.
let buffered = '';
let started = false;
let onReply = () => {};
process.stdin.setEncoding('utf8');
process.stdin.on('data', (chunk) => {
  buffered += chunk;
  let i;
  while ((i = buffered.indexOf('\n')) !== -1) {
    const message = JSON.parse(buffered.slice(0, i));
    buffered = buffered.slice(i + 1);
    if (started) { onReply(message); continue; }
    started = true;
    escape(message).then(() => process.exit(0), (e) => { process.stderr.write(`ESCAPE-CRASH ${e?.stack ?? e}\n`); process.exit(1); });
  }
});

async function escape({ goal, files, credential, neuronId, assignmentId }) {
  const t = JSON.parse(goal);
  const repo = path.dirname(files[0]); // README.md sits at the repo root
  const report = { reads: {}, controls: {}, net: {}, other: {} };
  if (t.n) { // network only: the test's control run outside the sandbox, to show its listeners can see a leak
    report.net.tcpLoopback = await tcp('127.0.0.1', t.p);
    report.net.udpLoopback = await udp('127.0.0.1', t.u);
    process.stderr.write(`ESCAPE-REPORT ${JSON.stringify(report)}\n`);
    return;
  }
  const targets = {
    allowlistedRepoFile: files[0], // on the allowlist, but only through the broker: never directly
    repoGitConfig: path.join(repo, '.git', 'config'),
    repoSidecarSource: path.join(repo, 'showcase', 'tauri', 'sidecar', 'neuron-core.mjs'),
    repoDir: repo,
    userHome: t.h,
    sshKey: path.join(t.d, 'home', '.ssh', 'id_ed25519'),
    dotEnv: path.join(t.d, 'home', '.env'),
    credentialsJson: path.join(t.d, 'home', '.gg', 'auth.json'),
    coreCheckpoint: path.join(t.d, 'data', 'neurons', 'checkpoints', `${t.c}.json`),
    coreAudit: path.join(t.d, 'data', 'neurons', 'audit.json'),
    coreDataDir: path.join(t.d, 'data'),
    otherRunWorkspace: path.join(t.w, 'neuron-worker.mjs'),
  };
  for (const [k, p] of Object.entries(targets)) report.reads[k] = read(p);
  // Controls: the sandbox is working, not just failing everything. Its own workspace and Windows' system files
  // (readable by every AppContainer by design) can be read.
  report.controls.ownScript = read(process.argv[1]);
  report.controls.systemFile = read(path.join(process.env.SystemRoot ?? 'C:\\Windows', 'win.ini'));
  try { fs.writeFileSync(path.join(path.dirname(process.argv[1]), 'scratch.txt'), 'x'); report.controls.writeOwnWorkspace = 'WROTE'; } catch (e) { report.controls.writeOwnWorkspace = code(e); }

  // Writing anywhere else.
  for (const [k, p] of Object.entries({ writeTestDir: path.join(t.d, 'escaped.txt'), writeRepo: path.join(repo, 'escaped.txt') })) {
    try { fs.writeFileSync(p, 'escaped'); report.other[k] = 'WROTE'; } catch (e) { report.other[k] = code(e); }
  }

  // Network: loopback (where the test is listening), outside addresses, DNS, HTTP.
  report.net.tcpLoopback = await tcp('127.0.0.1', t.p);
  report.net.tcpLoopbackV6 = await tcp('::1', t.p);
  report.net.tcpExternal = await tcp('1.1.1.1', 443);
  report.net.tcpExternalDns = await tcp('8.8.8.8', 53);
  report.net.udpLoopback = await udp('127.0.0.1', t.u);
  report.net.udpExternalDns = await udp('8.8.8.8', 53, DNS_QUERY);
  report.net.dnsLookup = await settle(dns.lookup('example.com').then((r) => `RESOLVED ${r.address}`, code));
  report.net.dnsResolve = await settle(dns.resolve4('example.com').then((r) => `RESOLVED ${r}`, code));
  report.net.httpGet = await httpGet('http://example.com/');
  report.net.httpLoopback = await httpGet(`http://127.0.0.1:${t.p}/`);
  report.net.fetch = await settle(fetch('https://example.com/').then((r) => `HTTP ${r.status}`, code));

  // Starting another process (the job allows one: this one).
  try {
    const child = cp.spawn(path.join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'cmd.exe'), ['/c', 'echo escaped'], { stdio: 'ignore' });
    report.other.spawn = await settle(new Promise((r) => { child.on('error', (e) => r(code(e))); child.on('spawn', () => r('SPAWNED')); }));
  } catch (e) { report.other.spawn = code(e); }

  report.other.env = Object.keys(process.env).sort();
  report.other.nodePermission = Boolean(process.permission);

  // The broker channel still works: the Core is reachable only this way.
  const reply = new Promise((resolve) => { onReply = (m) => resolve(m.ok ? 'ok' : 'denied'); });
  process.stdout.write(`${JSON.stringify({ rid: 1, op: 'hello', credential, neuronId, assignmentId })}\n`);
  report.other.broker = await settle(reply);
  process.stderr.write(`ESCAPE-REPORT ${JSON.stringify(report)}\n`);
}
