import { createHash } from 'node:crypto';

const idOf = (...parts) => `edge_${createHash('sha256').update(JSON.stringify(parts)).digest('hex').slice(0, 32)}`;
const provisionalTypes = new Set(['same_conversation', 'shared_topic', 'learned_from', 'corrected_in', 'related', 'supersedes']);
const relationshipMetadata = (link) => provisionalTypes.has(link?.type) ? { ...link, provisional: link.provisional ?? true } : link;

// A replacement provider supplies edges({ pinpoints, facts }) with the same edge schema.
// Existing fact and conversation links stay compatible with their original callers.
export const provisionalRelationshipProvider = Object.freeze({
  version: 1,
  provisional: true,
  legacy: relationshipMetadata,
  conversationPair(previous, node, sessionId) {
    previous.connections.push(relationshipMetadata({ type: 'same_conversation', nodeId: node.id, evidence: sessionId }));
    node.connections.push(relationshipMetadata({ type: 'same_conversation', nodeId: previous.id, evidence: sessionId }));
  },
  topicLinks(node, { nodes, topics }) {
    const sessionId = node.contextRefs[0].id;
    const scores = new Map();
    for (const term of nodes.get(node.id)?.terms ?? []) {
      const posting = topics.get(term);
      if (posting.size > 100) continue;
      for (const id of posting) {
        if (nodes.get(id).summary.contextRefs[0].id !== sessionId) scores.set(id, (scores.get(id) ?? 0) + 1);
      }
    }
    return [...scores].filter(([, score]) => score >= 2)
      .sort(([a, scoreA], [b, scoreB]) => scoreB - scoreA || a.localeCompare(b)).slice(0, 8)
      .map(([nodeId]) => relationshipMetadata({ type: 'shared_topic', nodeId, evidence: nodes.get(nodeId).summary.contextRefs[0].id }));
  },
  linkFact({ fact, facts, source, corrected, tokenize, add }) {
    if (source?.sessionId) add(fact, { type: corrected ? 'corrected_in' : 'learned_from', id: source.sessionId });
    const words = tokenize(fact.text);
    for (const other of facts) {
      if (other.id === fact.id || [...tokenize(other.text)].filter((word) => words.has(word)).length < 2) continue;
      add(fact, { type: 'related', id: other.id });
      add(other, { type: 'related', id: fact.id });
    }
  },
  edges({ pinpoints, facts, tokenize }) {
    const byFact = new Map();
    const bySession = new Map();
    const edges = new Map();
    for (const point of pinpoints) {
      for (const source of point.sources) {
        if (source.factId) byFact.set(source.factId, point);
        if (!source.sessionId) continue;
        if (!bySession.has(source.sessionId)) bySession.set(source.sessionId, new Map());
        bySession.get(source.sessionId).set(point.id, point);
      }
    }
    const connect = (from, to, type, evidence) => {
      if (from.id === to.id) return;
      const id = idOf(from.id, to.id, type);
      if (!edges.has(id)) edges.set(id, {
        id, from: from.id, to: to.id, type, evidence, weight: 1,
        createdAt: Math.max(from.createdAt, to.createdAt), provisional: true,
      });
    };
    for (const [sessionId, members] of bySession) {
      let previous;
      for (const point of [...members.values()].sort((a, b) => a.createdAt - b.createdAt || a.id.localeCompare(b.id))) {
        if (previous) connect(previous, point, 'same_conversation', { sessionId });
        previous = point;
      }
    }
    const topicPostings = new Map();
    for (const point of pinpoints) {
      for (const term of tokenize(point.content)) {
        if (term.length < 4) continue;
        if (!topicPostings.has(term)) topicPostings.set(term, []);
        topicPostings.get(term).push(point);
      }
    }
    for (const from of pinpoints) {
      const sessionIds = new Set(from.sources.map(({ sessionId }) => sessionId).filter(Boolean));
      if (!sessionIds.size) continue;
      const scores = new Map();
      for (const term of tokenize(from.content)) {
        const posting = topicPostings.get(term) ?? [];
        if (posting.length > 100) continue;
        for (const to of posting) {
          if (to.id === from.id || !to.sources.some(({ sessionId }) => sessionId) ||
              to.sources.some(({ sessionId }) => sessionIds.has(sessionId))) continue;
          scores.set(to, (scores.get(to) ?? 0) + 1);
        }
      }
      const shared = [...scores].filter(([, count]) => count >= 2)
        .sort(([a, countA], [b, countB]) => countB - countA || a.id.localeCompare(b.id)).slice(0, 8);
      for (const [to, count] of shared) connect(from, to, 'shared_topic', { sharedTerms: count });
    }
    for (const fact of facts) {
      const from = byFact.get(fact.id);
      if (!from) continue;
      for (const link of fact.relationships ?? []) {
        if (link.type === 'related' || link.type === 'supersedes') {
          const to = byFact.get(link.id);
          if (to) connect(from, to, link.type, { factId: fact.id, targetFactId: link.id });
        } else if (link.type === 'learned_from' || link.type === 'corrected_in') {
          for (const to of bySession.get(link.id)?.values() ?? []) {
            connect(from, to, link.type, { factId: fact.id, sessionId: link.id });
          }
        }
      }
    }
    return [...edges.values()];
  },
});

export function annotatePinpoints(pinpoints, edges) {
  const byId = new Map(pinpoints.map((point) => [point.id, { ...point, relationships: [], relatedIds: [] }]));
  for (const edge of edges) {
    const from = byId.get(edge.from), to = byId.get(edge.to);
    if (!from || !to) continue;
    from.relationships.push(edge.id);
    to.relationships.push(edge.id);
    from.relatedIds.push(to.id);
    to.relatedIds.push(from.id);
  }
  return [...byId.values()];
}
