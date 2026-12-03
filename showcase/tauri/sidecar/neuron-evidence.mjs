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

// Words that turn "X is licensed under Y" into something that doesn't say it is now: "is not", "was", "no longer",
// "instead of" and so on. A clause carrying one of them never counts as support for a claim.
const QUALIFIERS = /\b(not|no longer|never|neither|nor|isn't|aren't|wasn't|weren't|formerly|previously|used to|was|were|except|instead of|unlike|rather than|until|if|unless|could|might|may)\b/i;
const CLAUSES = /[;!?]\s+|\.\s+|\s+(?:but|whereas|although|though|however)\s+/i;

/**
 * Whether a line genuinely supports the claim "the answer is <candidate>", beyond merely mentioning it: the candidate
 * and one of the cues must sit in the same clause, and that clause must not be negated or qualified ("is not licensed
 * under MIT", "was licensed under MIT", "instead of MIT"). Returns 'supports' or the reason it doesn't. Deterministic
 * fixed checks, no model: the worker uses it so it never counts a line like that, and the Speaker re-runs it on every
 * citation the worker returns, so a worker that cites a real line that doesn't support its claim is caught.
 */
export function claimSupport(candidate, line, cues) {
  if (typeof candidate !== 'string' || !candidate || !mentions(candidate, String(line))) return 'candidate_not_mentioned';
  const clauses = String(line).split(CLAUSES).filter((c) => mentions(candidate, c));
  const cued = clauses.filter((c) => cues.some((cue) => c.toLowerCase().includes(cue.toLowerCase())));
  if (!cued.length) return 'cue_not_in_same_clause';
  const value = new RegExp('^[\\s"\\[\x27]*' + escapeRe(candidate) + '(?![A-Za-z0-9])', 'i');
  return cued.some((clause) => !QUALIFIERS.test(clause) && cues.some((cue) => {
    const index = clause.toLowerCase().indexOf(cue.toLowerCase());
    return index >= 0 && value.test(clause.slice(index + cue.length));
  })) ? 'supports' : 'no_unqualified_candidate_value';
}

/** One file's findings: how often each candidate is genuinely supported, and the first few references for each. */
export function scanFile(file, text, { candidates, cues }) {
  const hits = Object.fromEntries(candidates.map((c) => [c, 0]));
  const refs = [];
  linesOf(text).forEach((line, i) => {
    for (const candidate of candidates) {
      if (!supports(candidate, line, cues) || claimSupport(candidate, line, cues) !== 'supports') continue;
      hits[candidate] += 1;
      if (refs.filter((r) => r.candidate === candidate).length < REFS_PER_CANDIDATE) refs.push({ file, line: i + 1, excerpt: excerptOf(line), candidate });
    }
  });
  return { hits, refs };
}

/**
 * The answer (the most supported candidate) and its evidence, in file then line order. Never a guess: with no support
 * at all the answer is null and the status 'unsupported'; when several candidates are supported it is null and
 * 'unclear' (conflicting evidence), and the notes say why.
 */
export function decide(completedWork, sourceReferences, candidates) {
  const totals = Object.fromEntries(candidates.map((c) => [c, 0]));
  for (const { hits } of completedWork) for (const c of candidates) totals[c] += hits[c] ?? 0;
  const ranked = [...candidates].sort((a, b) => totals[b] - totals[a]);
  const best = ranked[0];
  if (!totals[best]) return { answer: null, evidence: [], status: 'unsupported', notes: 'No line in the approved files supports any of the candidate answers.' };
  const tied = ranked.filter((c) => totals[c] > 0);
  if (tied.length > 1) return { answer: null, evidence: [], status: 'unclear', notes: `Conflicting evidence: ${tied.join(' and ')} each have supporting lines.` };
  const evidence = sourceReferences.filter((r) => r.candidate === best).slice(0, MAX_EVIDENCE).map(({ file, line, excerpt }) => ({ file, line, excerpt }));
  return { answer: best, evidence, status: 'supported', notes: `${totals[best]} supporting line(s) for ${best}.` };
}
