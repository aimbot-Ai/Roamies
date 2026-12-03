// Neuron reasoning (Milestone 4): pure, deterministic text functions for the reasoning Neuron, shared by the worker
// (which builds the model prompt and turns the model's reply into a report) and the Neuron Core (which builds the
// Speaker's review prompt from Core-verified citations and parses the verdict). No file, network or process access
// here: the sandboxed worker may load only this file, neuron-evidence.mjs and its own script.
//
// The model is never trusted: its output must be one strict JSON object; anything malformed, incomplete or
// self-contradictory becomes 'unclear' (never an answer), and every citation it gives is matched back to a real line of
// an approved file before it is reported. A quote that can't be found is dropped, never repaired into evidence.
import { excerptOf, linesOf, MAX_EVIDENCE } from './neuron-evidence.mjs';

export const MAX_ANSWER = 600;
export const MAX_PROMPT_LINES = 400; // per file, shown to the model
const MAX_REASON = 400;
const STATUSES = new Set(['supported', 'unsupported', 'unclear']);

const baseName = (file) => String(file).split(/[\\/]/).pop();
const squash = (s) => String(s).replace(/\s+/g, ' ').trim();
const clip = (s, n) => squash(s).slice(0, n);

/** Files as the worker shows them to the model: a short label (F1, F2...), the base name and numbered lines. */
export function labelFiles(files) {
  return files.map(({ file, text }, i) => ({ label: `F${i + 1}`, file, name: baseName(file), lines: linesOf(text) }));
}

/** The worker's prompt: answer the question from these numbered lines only, as one strict JSON object. */
export function answerMessages({ question, files, note = '' }) {
  const system = [
    'You answer a question using ONLY the numbered lines of the files below. You have no other knowledge.',
    'Reply with exactly one JSON object and nothing else, with the keys in this order:',
    '{"facts_needed": [string], "missing": [string], "status": "supported" | "unsupported" | "unclear", "answer": string or null, "citations": [{"file": "F1", "line": 1, "quote": "exact text copied from that line"}], "reason": string}',
    'Steps:',
    '1. facts_needed: list every fact the question asks about or depends on (for example: which thing, which version, which date, which person).',
    '2. missing: list each needed fact that NO line states directly, in the same words or an exact equivalent. A line about a different subject does not state it. Do not infer, assume or connect unrelated facts.',
    '3. If missing is not empty: status "unsupported", answer null, citations [].',
    '4. If lines contradict each other or the question is ambiguous: status "unclear", answer null, citations [].',
    '5. Otherwise: status "supported". The answer may need facts from several files: combine them. Give a one-sentence answer and cite EVERY line you relied on, from every file you used, with its exact text.',
    'Never guess, never use outside knowledge, never invent a line or a quote. If in doubt, do not answer.',
  ].join('\n');
  const body = files.map((f) => {
    const shown = f.lines.slice(0, MAX_PROMPT_LINES).map((l, i) => (l.trim() ? `${f.label}:${i + 1} | ${l}` : null)).filter(Boolean);
    return `File ${f.label} (${f.name}):\n${shown.join('\n')}`;
  }).join('\n\n');
  const user = `Question: ${question}${note ? `\nNote from your supervisor: ${note}` : ''}\n\n${body}\n\nReply with the JSON object only.`;
  return { system, user };
}

/** The first complete JSON object in a model reply (tolerates code fences and stray text around it), or null. */
export function extractJson(text) {
  if (typeof text !== 'string') return null;
  const start = text.indexOf('{');
  if (start === -1) return null;
  let depth = 0;
  let inString = false;
  let escaped = false;
  for (let i = start; i < text.length; i++) {
    const ch = text[i];
    if (inString) {
      if (escaped) escaped = false;
      else if (ch === '\\') escaped = true;
      else if (ch === '"') inString = false;
      continue;
    }
    if (ch === '"') inString = true;
    else if (ch === '{') depth++;
    else if (ch === '}' && --depth === 0) {
      try {
        const v = JSON.parse(text.slice(start, i + 1));
        return v && typeof v === 'object' && !Array.isArray(v) ? v : null;
      } catch { return null; }
    }
  }
  return null;
}

/** Matches one model citation to a real line: the cited line if the quote is on it, else the one line that holds the
 *  quote; null when the quote is nowhere (or everywhere: ambiguous). Never invents an excerpt. */
function matchCitation(c, byLabel) {
  if (!c || typeof c !== 'object') return null;
  const f = byLabel.get(String(c.file ?? '').trim().toUpperCase()) ?? [...byLabel.values()].find((x) => x.name === String(c.file ?? '').trim());
  if (!f) return null;
  const quote = typeof c.quote === 'string' ? squash(c.quote) : '';
  const line = Number(c.line);
  const at = (n) => (Number.isInteger(n) && n >= 1 && n <= f.lines.length ? squash(f.lines[n - 1]) : '');
  const ok = (n) => { const l = at(n); return l && (!quote || (quote.length >= 3 && (l.includes(quote) || (quote.includes(l) && l.length >= 8)))); };
  let found = ok(line) ? line : null;
  if (!found && quote.length >= 6) {
    const hits = f.lines.map((l, i) => (squash(l).includes(quote) ? i + 1 : 0)).filter(Boolean);
    if (hits.length === 1) found = hits[0];
  }
  if (!found) return null;
  const excerpt = excerptOf(f.lines[found - 1]);
  return excerpt ? { file: f.file, line: found, excerpt } : null;
}

/**
 * The worker's report from the model's reply. Returns { status, answer, evidence, notes } where status is
 * 'supported' (answer + at least one real citation), 'unsupported' or 'unclear' (answer null, no evidence).
 */
export function parseAnswer(text, files) {
  const unclear = (why) => ({ status: 'unclear', answer: null, evidence: [], notes: why.slice(0, 500) });
  const v = extractJson(text);
  if (!v) return unclear('The model reply was not a JSON object; treated as unclear, not as an answer.');
  const status = typeof v.status === 'string' ? v.status.trim().toLowerCase() : '';
  const reason = typeof v.reason === 'string' ? clip(v.reason, MAX_REASON) : '';
  if (!STATUSES.has(status)) return unclear('The model reply had no valid status; treated as unclear.');
  if (status !== 'supported') {
    return { status, answer: null, evidence: [], notes: `Model reported ${status}: ${reason || 'no reason given'}`.slice(0, 500) };
  }
  const missing = Array.isArray(v.missing) ? v.missing.filter((m) => typeof m === 'string' && squash(m) && !/^(none|n\/?a|nothing|-)\.?$/i.test(squash(m))) : [];
  if (missing.length) return unclear(`The model said "supported" but listed missing facts (${clip(missing.join('; '), 300)}); self-contradictory, treated as unclear.`);
  if (typeof v.answer !== 'string' || !squash(v.answer)) return unclear('The model said "supported" but gave no answer; treated as unclear.');
  if (!Array.isArray(v.citations) || !v.citations.length) return unclear('The model gave an answer without citations; treated as unclear.');
  const byLabel = new Map(files.map((f) => [f.label, f]));
  const evidence = [];
  let dropped = 0;
  for (const c of v.citations.slice(0, 20)) {
    const m = matchCitation(c, byLabel);
    if (!m) { dropped++; continue; }
    if (!evidence.some((e) => e.file === m.file && e.line === m.line)) evidence.push(m);
  }
  if (!evidence.length) return unclear('None of the model\'s citations matched a real line of an approved file; treated as unclear.');
  // Unmatched citations are dropped, never repaired, and said so; the Speaker's review then judges whether the
  // remaining real lines still prove the answer on their own.
  const droppedNote = dropped ? ` (${dropped} citation(s) that matched no real line were dropped)` : '';
  return {
    status: 'supported', answer: clip(v.answer, MAX_ANSWER), evidence: evidence.slice(0, MAX_EVIDENCE),
    notes: `Model reasoning: ${reason || 'none given'}${droppedNote}`.slice(0, 500),
  };
}

/** The Speaker's review prompt, built by the Core from the Core-verified citations only (not the whole files): do these
 *  exact lines, on their own, prove this answer to this question? */
export function judgeMessages({ question, answer, evidence }) {
  const system = [
    'You are a strict reviewer. A worker answered a question and cited quoted lines from approved files as proof.',
    'Every quote is real and exact. Your job is different: decide whether the quoted lines, taken together and on their own, actually PROVE the answer.',
    'Reject the answer ("not_supported") if any part of it is not stated by the quotes, if it depends on a guess, outside knowledge or an unstated assumption, or if the quotes are about something else (another week, version, person, product).',
    'Reply with exactly one JSON object and nothing else: {"verdict": "supported" | "not_supported", "reason": string}',
  ].join('\n');
  const quotes = evidence.map((e, i) => `[${i + 1}] ${baseName(e.file)} line ${e.line}: ${e.excerpt}`).join('\n');
  const user = `Question: ${question}\nClaimed answer: ${answer}\n\nQuoted lines:\n${quotes}\n\nDo these quoted lines prove the claimed answer? Reply with the JSON object only.`;
  return { system, user };
}

/** The review verdict: 'supported' only when the model clearly says so; anything else is 'not_supported' or 'unclear'. */
export function parseJudgement(text) {
  const v = extractJson(text);
  if (!v) return { verdict: 'unclear', reason: 'The review reply was not a JSON object; treated as not approved.' };
  const raw = typeof v.verdict === 'string' ? v.verdict.trim().toLowerCase().replace(/[\s-]+/g, '_') : '';
  const reason = typeof v.reason === 'string' ? clip(v.reason, MAX_REASON) : '';
  if (raw === 'supported') return { verdict: 'supported', reason: reason || 'no reason given' };
  if (['not_supported', 'unsupported', 'rejected', 'not_proven'].includes(raw)) return { verdict: 'not_supported', reason: reason || 'no reason given' };
  return { verdict: 'unclear', reason: `The review reply had no valid verdict${reason ? `: ${reason}` : ''}; treated as not approved.`.slice(0, MAX_REASON) };
}
