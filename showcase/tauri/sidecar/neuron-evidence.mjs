// Neuron evidence search: pure, deterministic text functions shared by the evidence Neuron (which proposes evidence)
// and the Neuron Core (which re-checks every reference itself). No file, network or process access here: the worker
// process is only allowed to load this file and its own.

export const MAX_EXCERPT = 240;
export const REFS_PER_CANDIDATE = 3;
export const MAX_EVIDENCE = 10;

const escapeRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** Lines as the Core and the Neuron both count them: 1-based, split on LF or CRLF. */
export const linesOf = (text) => String(text).split(/\r?\n/);
export const excerptOf = (line) => String(line).trim().slice(0, MAX_EXCERPT);

/** Whether a line names this candidate as a whole token ("GPL-3.0" isn't inside "AGPL-3.0"; "AGPL-3.0-only" counts). */
export function mentions(candidate, line) {
  return new RegExp(`(?<![A-Za-z0-9-])${escapeRe(candidate)}(?![A-Za-z0-9])`, 'i').test(line);
}

/** A line is decision evidence when it names a candidate and carries one of the assignment's cues ("licensed under"). */
export const supports = (candidate, line, cues) => mentions(candidate, line) && cues.some((cue) => line.toLowerCase().includes(cue.toLowerCase()));

/** One file's findings: how often each candidate is supported, and the first few references for each. */
export function scanFile(file, text, { candidates, cues }) {
  const hits = Object.fromEntries(candidates.map((c) => [c, 0]));
  const refs = [];
  linesOf(text).forEach((line, i) => {
    for (const candidate of candidates) {
      if (!supports(candidate, line, cues)) continue;
      hits[candidate] += 1;
      if (refs.filter((r) => r.candidate === candidate).length < REFS_PER_CANDIDATE) refs.push({ file, line: i + 1, excerpt: excerptOf(line), candidate });
    }
  });
  return { hits, refs };
}

/** The answer (most supported candidate, ties to the earlier one) and its evidence, in file then line order. */
export function decide(completedWork, sourceReferences, candidates) {
  const totals = Object.fromEntries(candidates.map((c) => [c, 0]));
  for (const { hits } of completedWork) for (const c of candidates) totals[c] += hits[c] ?? 0;
  const best = candidates.reduce((a, c) => (totals[c] > totals[a] ? c : a), candidates[0]);
  if (!totals[best]) return { answer: null, evidence: [] };
  const evidence = sourceReferences.filter((r) => r.candidate === best).slice(0, MAX_EVIDENCE).map(({ file, line, excerpt }) => ({ file, line, excerpt }));
  return { answer: best, evidence };
}
