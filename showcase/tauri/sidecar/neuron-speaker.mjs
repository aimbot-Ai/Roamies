// The Workforce's Speaker and Griffin's side of it (Milestone 3): one permanent Speaker supervising one temporary,
// OS-sandboxed evidence worker, under the Neuron Core (neuron-core.mjs), which stays the only authority.
//
// - The Speaker registers with the Core once and stays the Speaker (no election per job). It has no permissions of its
//   own: every step it takes is a request the Core checks (speakerRequest), and none can widen the worker's files,
//   candidate answers, time or capabilities. It acts as the worker's PM: it briefs the worker with the approved goal,
//   the approved files and explicit steps, receives the worker's reports (the worker reports to it only, through the
//   Core), reviews them, and alone reports to Griffin.
// - Review: deterministic fixed checks, no live model (REVIEW_MODE). A real file and line is not enough: each cited line
//   is re-read through the Core and must actually support the claimed answer (claimSupport: same clause, not negated or
//   qualified), must appear in the worker's checkpointed task history, and must not be outweighed by conflicting
//   support for another answer. "Unsupported" and "unclear" are accepted as honest reports, never turned into answers.
// - Escalation: when a problem can't be resolved inside the approved scope (one in-scope recheck first, for a rejected
//   answer), the Speaker escalates Speaker -> Griffin -> user, and the user's decision comes back down Griffin ->
//   Speaker -> Core -> worker (narrow, clarify, abort, accept as unresolved). A decision that would widen access is
//   refused by the Core and the user is asked again.
// - Handoff: the Speaker saves the approved report and notes (through the Core, into store.mjs under the data folder)
//   and only then accepts the handoff, after which the Core kills the worker and wipes its workspace. If the Core ends
//   the worker first (expiry, emergency stop), the Speaker reviews the captured result afterwards and closes the record.
// - Live review (Milestone 4): for a 'reasoning' assignment the Speaker reviews with the local model, through the Core
//   ('judge'). Quote verification is not claim proof: the Core has already checked that every cited line is real and
//   exact, and the Speaker re-reads them, but it approves only when the live review says the quoted lines actually prove
//   the answer. Otherwise it escalates straight to Griffin and the user (a recheck of the same files by the same model
//   at temperature 0 would only repeat itself), and never turns a rejected answer into anything but "unresolved".
import { claimSupport, excerptOf } from './neuron-evidence.mjs';

export const REVIEW_MODE = 'fixed-checks'; // Milestone 3: deterministic fixed checks, no model
export const LIVE_REVIEW_MODE = 'live-model'; // Milestone 4: the Speaker's review uses the Core-brokered local model
const modeOf = (packet) => (packet?.kind === 'reasoning' ? LIVE_REVIEW_MODE : REVIEW_MODE);
const MAX_ASKS = 3;

/** A queue of the Core's deliveries to the Speaker: worker reports and worker_ended notices. */
function inbox() {
  const items = [];
  const waiters = [];
  return {
    push(item) { const w = waiters.shift(); if (w) w(item); else items.push(item); },
    next() { return items.length ? Promise.resolve(items.shift()) : new Promise((r) => waiters.push(r)); },
  };
}

/**
 * Griffin's side of the Workforce: it delegates to the Speaker, takes Workforce reports from the Speaker only, and
 * carries escalations to the user and the user's decisions back. `askUser(escalation)` resolves to the user's decision.
 */
export function createGriffin({ core, askUser, log = () => {} }) {
  const reports = [];
  const rejected = [];
  const chain = []; // every hop of every report, escalation and decision, in order
  let speaker = null;
  const userDecisions = new WeakMap();
  function verifyUserDecision(escalationId, decision) {
    if (userDecisions.get(decision) !== escalationId) return false;
    userDecisions.delete(decision);
    return true;
  }
  const hop = (from, to, what, extra = {}) => { const h = { at: new Date().toISOString(), from, to, what, ...extra }; chain.push(h); log(h); return h; };

  /** Only the Core's own Speaker principal gets through; a worker's principal or any lookalike is refused. */
  function fromSpeaker(sender, what) {
    if (core.isSpeakerPrincipal(sender)) return true;
    const who = sender && core.principalOf(sender.neuronId) === sender ? 'worker' : 'unknown';
    rejected.push({ at: new Date().toISOString(), what, from: who, reason: 'reporting_boundary' });
    hop(who, 'griffin', `${what} REJECTED (reporting_boundary: only the Speaker reports to Griffin)`);
    return false;
  }

  return {
    chain,
    reports,
    rejected,
    attach(s) { speaker = s; },
    /** Griffin -> Speaker: the Core issues the assignment for the approved scope, and the Speaker runs it. */
    async delegate(neuronId, task) {
      const { assignment } = core.delegate(neuronId, task, verifyUserDecision);
      hop('griffin', 'speaker', 'delegate', { assignmentId: assignment.assignmentId });
      return speaker.supervise(assignment.assignmentId);
    },
    /** A Workforce report. Accepted only from the Speaker. */
    receiveReport(sender, report) {
      if (!fromSpeaker(sender, 'report')) return { ok: false, error: 'reporting_boundary' };
      reports.push(structuredClone(report));
      hop('speaker', 'griffin', `workforce report: ${report.outcome}`, { assignmentId: report.assignmentId });
      return { ok: true };
    },
    /** Speaker -> Griffin -> user, and the user's decision back to the Speaker. */
    async escalate(sender, escalation, signal) {
      if (!fromSpeaker(sender, 'escalation')) return { ok: false, error: 'reporting_boundary' };
      hop('speaker', 'griffin', 'escalation', { escalationId: escalation.escalationId });
      hop('griffin', 'user', `asks: ${escalation.issue}`, { options: escalation.options });
      const decision = await askUser(structuredClone(escalation), { signal });
      if (signal.aborted) return { ok: false, error: 'assignment_ended' };
      hop('user', 'griffin', `decides: ${decision?.type}`);
      hop('griffin', 'speaker', `decision: ${decision?.type}`);
      const approved = Object.freeze({ ...structuredClone(decision), escalationId: escalation.escalationId });
      userDecisions.set(approved, escalation.escalationId);
      return { ok: true, decision: approved };
    },
    /** Griffin tells the user something the Speaker reported (a refused decision, a Core-ended run). */
    notifyUser(sender, message) {
      if (!fromSpeaker(sender, 'notice')) return { ok: false, error: 'reporting_boundary' };
      hop('speaker', 'griffin', 'notice');
      hop('griffin', 'user', message);
      return { ok: true };
    },
  };
}

/** The permanent Speaker. Registers with the Core on creation (once per Core: a second one is refused). */
export function createSpeaker({ core, griffin, steps = DEFAULT_STEPS, stepDelayMs = 0, beforeHandoff = async () => {} }) {
  let active;
  const { speakerId, credential, principal } = core.registerSpeaker({ onReport(m) {
    if (active?.id !== m.assignmentId) return;
    if (m.type === 'worker_ended') active.end(m);
    active.box.push(m);
  } });
  const ask = (action, body) => core.speakerRequest({ speakerId, credential, action, ...body });
  griffin.attach?.(speaker());

  function speaker() {
    return { speakerId, principal, supervise, review };
  }

  /** The review. Returns { verdict: 'approved' | 'rejected' | 'unresolved', issues, checks }. Fixed rules for an
   *  evidence assignment; quote checks plus the live-model review for a reasoning one. */
  async function review(assignmentId) {
    const packet = (await ask('review_packet', { assignmentId })).data;
    const c = packet.captured;
    const checks = [];
    const check = (name, ok, detail = '') => { checks.push({ check: name, ok, detail }); return ok; };
    const out = (verdict) => ({ verdict, checks, issues: checks.filter((k) => !k.ok).map((k) => `${k.check}: ${k.detail}`), packet });
    if (!c) { check('result_present', false, 'the worker has not reported'); return out('unresolved'); }
    if (packet.kind === 'reasoning') return reviewReasoning(assignmentId, packet, check, out, checks);
    if (c.kind === 'core_rejected') {
      check('core_verification', false, `the Core refused the worker's result (${c.reason}) for claimed answer ${c.claimed ?? 'none'}`);
      return out('rejected');
    }
    if (c.kind === 'unsupported' || c.kind === 'unclear') {
      check('no_fabrication', c.answer === null && c.evidence.length === 0, 'no answer and no citations given');
      check('answer_supported', false, `the worker reported "${c.kind}": ${c.notes}`);
      return out('unresolved');
    }
    // An answer: the Core already checked each line exists, is in scope and names the answer with a cue. The Speaker
    // checks the line actually supports the claim, is in the task history, and isn't outweighed.
    check('core_verified', c.verified === true, 'every citation re-read by the Core');
    check('answer_in_claim', packet.claim.includes(c.answer), `answer ${c.answer}`);
    check('has_evidence', c.evidence.length > 0, `${c.evidence.length} citation(s)`);
    const history = packet.history?.sourceReferences ?? [];
    check('task_history_complete', packet.history?.completedWork.length === packet.scope.length, 'checkpoint covers the current scope');
    for (const ref of c.evidence) {
      const where = `${ref.file}:${ref.line}`;
      check('cited_in_task_history', history.some((h) => h.file === ref.file && h.line === ref.line && h.candidate === c.answer), where);
      const got = await ask('read_lines', { assignmentId, file: ref.file, line: ref.line, context: 0 });
      if (!check('cited_line_readable_in_scope', got.ok, got.ok ? where : `${where}: ${got.error}`)) continue;
      const text = got.data.lines.find((l) => l.line === ref.line)?.text ?? '';
      check('excerpt_is_the_line', excerptOf(text) === ref.excerpt, where);
      const why = claimSupport(c.answer, text, packet.cues);
      check('line_supports_claim', why === 'supports', why === 'supports' ? where : `${where} does not support "${c.answer}" (${why}): ${ref.excerpt}`);
    }
    const scopeReview = await ask('verify_claim', { assignmentId });
    check('scope_supports_answer', scopeReview.ok, scopeReview.ok ? 'one supported candidate across the approved scope' : scopeReview.error);
    return out(checks.every((k) => k.ok) ? 'approved' : 'rejected');
  }

  async function reviewReasoning(assignmentId, packet, check, out, checks) {
    const c = packet.captured;
    if (c.kind === 'core_rejected') {
      check('core_quote_verification', false, `the Core refused the worker's result (${c.reason})`);
      return out('rejected');
    }
    if (c.kind === 'unsupported' || c.kind === 'unclear') {
      check('no_fabrication', c.answer === null && c.evidence.length === 0, 'no answer and no citations given');
      check('answer_supported', false, `the worker reported "${c.kind}": ${c.notes}`);
      return out('unresolved');
    }
    // Deterministic part: the Core verified every citation; the Speaker re-reads each line through the Core.
    check('core_quote_verification', c.verified === true, `${c.evidence.length} citation(s): every file allowlisted, every line and excerpt verbatim`);
    check('has_evidence', c.evidence.length > 0, `${c.evidence.length} citation(s)`);
    for (const ref of c.evidence) {
      const where = `${ref.file}:${ref.line}`;
      const got = await ask('read_lines', { assignmentId, file: ref.file, line: ref.line, context: 0 });
      if (!check('cited_line_readable_in_scope', got.ok, got.ok ? where : `${where}: ${got.error}`)) continue;
      check('excerpt_is_the_line', excerptOf(got.data.lines.find((l) => l.line === ref.line)?.text ?? '') === ref.excerpt, where);
    }
    const files = new Set(c.evidence.map((e) => e.file));
    check('files_cited', true, `${files.size} of ${packet.scope.length} file(s) in scope cited`);
    // Live part: do these real, exact lines actually prove the answer? Only the model's clear "supported" approves.
    const judged = await ask('judge', { assignmentId });
    check('live_model_review', judged.ok && judged.data.verdict === 'supported',
      judged.ok ? `${judged.data.verdict} (${judged.data.model}): ${judged.data.reason}` : `no review: ${judged.error}`);
    return out(checks.every((k) => k.ok) ? 'approved' : 'rejected');
  }

  async function nextReport(assignmentId, kinds) {
    for (;;) {
      const m = await active.box.next();
      if (m.assignmentId !== assignmentId) continue;
      if (m.type === 'worker_ended') return m;
      if (m.type === 'worker_report' && kinds.includes(m.kind)) return m;
    }
  }

  async function finishWith(assignmentId, outcome, result, verdict, notes) {
    const mode = modeOf(verdict?.packet);
    const report = { outcome, ...(outcome === 'supported' ? { answer: result.answer, evidence: result.evidence } : {}), summary: notes[0] };
    const saved = await ask('save_report', { assignmentId, report, notes, review: { mode, checks: verdict?.checks ?? [] } });
    if (!saved.ok) return { outcome: 'error', error: saved.error };
    const ended = await Promise.race([
      active.ended,
      Promise.resolve(beforeHandoff({ assignmentId, saved: saved.data })).then(() => null),
    ]);
    if (ended) return endedByCore(assignmentId, ended);
    const accepted = await ask('accept_handoff', { assignmentId });
    if (!accepted.ok) return { outcome: 'error', error: accepted.error, saved: saved.data };
    const workforce = {
      assignmentId, outcome, answer: outcome === 'supported' ? result.answer : null, evidence: outcome === 'supported' ? result.evidence : [],
      reportPath: saved.data.path, reviewMode: mode, notes, ...(verdict?.packet?.model ? { model: verdict.packet.model } : {}),
    };
    griffin.receiveReport(principal, workforce);
    return { ...workforce, savedAt: saved.data.savedAt, acceptedAt: accepted.data.acceptedAt, timeline: accepted.data.timeline, review: verdict };
  }

  async function endedByCore(assignmentId, ended) {
    const verdict = await review(assignmentId); // the captured result, reviewed after the worker is gone
    const note = `The Core ended the worker (${ended.reason}) before the handoff; captured result reviewed afterwards: ${verdict.verdict}.`;
    const closed = await ask('close', { assignmentId, note });
    griffin.notifyUser(principal, note);
    const workforce = { assignmentId, outcome: 'ended_by_core', endedBy: ended.reason, answer: null, evidence: [], reportPath: closed.data?.path ?? null, reviewMode: modeOf(verdict.packet), notes: [note] };
    griffin.receiveReport(principal, workforce);
    return { ...workforce, review: verdict, timeline: core.timeline(assignmentId) };
  }

  /** The whole job, as PM: brief, wait, review, recheck or escalate, save, hand off, report to Griffin. */
  async function supervise(assignmentId) {
    if (active || core.speaker().assignmentId !== assignmentId) throw new Error('Speaker assignment mismatch');
    const stop = Promise.withResolvers();
    active = { id: assignmentId, box: inbox(), end: stop.resolve, ended: stop.promise };
    try {
      const result = await runAssignment(assignmentId);
      if (result.outcome !== 'error' || core.speaker().idle) return result;
      const packet = (await ask('review_packet', { assignmentId })).data;
      if (packet.phase === 'closed') return await endedByCore(assignmentId, { reason: packet.closedReason });
      await core.emergencyStop(assignmentId, result.error);
      return { ...await endedByCore(assignmentId, { reason: result.error }), ...result };
    } catch (error) {
      await core.emergencyStop(assignmentId, 'speaker_failed');
      await endedByCore(assignmentId, { reason: 'speaker_failed' });
      throw error;
    } finally {
      active = null;
    }
  }

  async function runAssignment(assignmentId) {
    const packet = (await ask('review_packet', { assignmentId })).data;
    const briefed = await ask('brief', { assignmentId, goal: packet.goal, files: packet.approvedFiles, steps, stepDelayMs });
    if (!briefed.ok) {
      await ask('close', { assignmentId, note: briefed.error });
      return { outcome: 'error', error: briefed.error };
    }
    let rechecked = false;
    let asks = 0;
    let verdict = null;
    let awaiting = ['result'];
    for (;;) {
      const m = await nextReport(assignmentId, awaiting);
      if (m.type === 'worker_ended') return endedByCore(assignmentId, m);
      if (m.kind === 'ack') {
        const outcome = m.decision === 'abort' ? 'aborted' : 'unresolved';
        const issues = verdict?.issues ?? [];
        const notes = [
          outcome === 'aborted' ? 'Aborted by the user after escalation; no answer was given.' : 'Accepted as unresolved by the user after escalation; no answer was given.',
          ...issues.map((i) => ('Unresolved finding: ' + i).slice(0, 500)),
        ].slice(0, 20);
        return finishWith(assignmentId, outcome, null, verdict, notes);
      }
      verdict = await review(assignmentId);
      const result = verdict.packet.captured;
      const reasoning = verdict.packet.kind === 'reasoning';
      if (verdict.verdict === 'approved' && reasoning) {
        const m = verdict.packet.model;
        return finishWith(assignmentId, 'supported', result, verdict, [
          `Supported: ${result.answer}`.slice(0, 500),
          `Citations: ${result.evidence.length} line(s) from ${new Set(result.evidence.map((e) => e.file)).size} approved file(s), every quote verified verbatim by the Core.`,
          `Speaker review: live-model, ${m.id} - ${m.label}. ${m.disclaimer}`.slice(0, 500),
        ]);
      }
      if (verdict.verdict === 'approved') {
        return finishWith(assignmentId, 'supported', result, verdict, [
          `Supported: ${result.answer}, by ${result.evidence.length} Core-verified citation(s), each reviewed as supporting the claim.`,
          `Scope: ${verdict.packet.scope.length} of ${verdict.packet.approvedFiles.length} approved file(s).`,
        ]);
      }
      // One in-scope attempt for a rejected answer: ask the worker to recheck the same files.
      if (verdict.verdict === 'rejected' && !rechecked && !reasoning) {
        rechecked = true;
        const r = await ask('instruct', { assignmentId, decision: { type: 'recheck', note: verdict.issues.join('; ').slice(0, 300) } });
        if (r.ok) { awaiting = ['result']; continue; }
      }
      // Can't be resolved inside the approved scope: escalate Speaker -> Griffin -> user.
      const esc = await ask('escalate', { assignmentId, issue: `${verdict.packet.activeQuestion ?? verdict.packet.question} - ${verdict.issues.join('; ')}`.slice(0, 1000) });
      if (!esc.ok) return { outcome: 'error', error: esc.error };
      let decided = null;
      while (!decided) {
        if (asks++ >= MAX_ASKS) return { outcome: 'error', error: 'decision_limit' };
        const controller = new AbortController();
        const up = await Promise.race([
          active.ended.then((ended) => ({ ended })),
          griffin.escalate(principal, {
            escalationId: esc.data.escalationId, assignmentId, question: verdict.packet.activeQuestion ?? verdict.packet.question, issue: verdict.issues.join('; '),
            options: reasoning ? ['accept_unresolved', 'clarify', 'narrow', 'abort'] : ['narrow', 'clarify', 'abort', 'accept_unresolved'],
            scope: verdict.packet.scope, approvedFiles: verdict.packet.approvedFiles, candidates: verdict.packet.claim, kind: verdict.packet.kind,
            captured: structuredClone(result), reviewMode: modeOf(verdict.packet),
          }, controller.signal),
        ]);
        controller.abort();
        if (up.ended) return endedByCore(assignmentId, up.ended);
        const d = up.decision ?? {};
        // Speaker -> Core -> worker. Only the decision's own fields go down; the Core decides whether they fit.
        const { type } = d;
        const down = await ask('instruct', { assignmentId, decision: d });
        if (down.ok) { decided = d; break; }
        // The Core refused it (e.g. it would widen access): the escalation stays open, access is unchanged; ask again.
        griffin.notifyUser(principal, `Decision "${type}" was refused by the Core (${down.error}); the worker's access is unchanged. Please decide again.`);
      }
      awaiting = ['narrow', 'clarify'].includes(decided.type) ? ['result'] : ['ack'];
    }
  }

  return speaker();
}

export const DEFAULT_STEPS = Object.freeze([
  'Read each approved file through the Core, in order.',
  'Count only lines where a candidate and a cue share a clause that is not negated or qualified.',
  'Checkpoint after each file.',
  'Report to the Speaker: the sole supported answer with its lines, or "unsupported"/"unclear" with no answer. Never guess.',
]);
