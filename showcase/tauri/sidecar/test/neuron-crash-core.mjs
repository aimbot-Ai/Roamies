// A Core process that dies mid-run (test fixture, not a test file): it starts a Neuron that never finishes inside the
// OS sandbox, prints the run's pids, profile and workspace as one JSON line, and waits to be killed. The test kills
// it without warning and checks that the sandbox died with it and that the next Core sweeps what was left.
//   node neuron-crash-core.mjs <core dir> <allowed file>
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createNeuronCore } from '../neuron-core.mjs';

const [dir, allowed] = process.argv.slice(2);
const core = createNeuronCore({
  dir,
  workerPath: fileURLToPath(new URL('./neuron-hang-worker.mjs', import.meta.url)),
  workerLibs: [],
  onEvent: (e) => {
    if (e.type === 'sandbox' && e.phase === 'started') {
      process.stdout.write(`${JSON.stringify({ pid: e.pid, launcherPid: e.launcherPid, profile: e.profile, sid: e.sid, workspace: e.workspace })}\n`);
    }
  },
});
const { neuronId } = core.register('evidence');
const { assignment } = core.assign(neuronId, {
  goal: 'Stay busy until the Core dies', question: 'Nothing', candidates: ['A'], cues: ['a'], allowedFiles: [path.resolve(allowed)],
});
core.run(assignment.assignmentId);
setInterval(() => {}, 1 << 30);
