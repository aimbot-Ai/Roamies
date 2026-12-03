// A Neuron that stops cooperating (test fixture, not a test file): it says hello, then spins forever without ever
// yielding to its event loop, so it can't hear or answer anything. Only a stop that doesn't need its help ends it.
process.on('message', (m) => {
  if (m?.type !== 'start') return;
  process.send({ rid: 1, op: 'hello', credential: m.credential, neuronId: m.neuronId, assignmentId: m.assignmentId });
  setTimeout(() => { for (;;) { /* stuck */ } }, 50);
});
