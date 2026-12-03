// Central Core's permission checks. Each one shows as central_core activity; what's decided never depends on a model.
import { getEntitlements, isAccount } from './entitlements.mjs';

export const PROJECT_ACTIONS = Object.freeze(['read', 'create', 'update', 'delete', 'link']);

// Provisional: projects live in one person's own app, so its account may do anything with them. A replacement decides
// from { account, entitlements, projectId (null for none yet), action }.
export const localProjectPolicy = () => true;

/** Any policy, with the owner (unless previewing a plan) always allowed. Anyone else is up to the policy. */
export const ownerMayAll = (policy) => (request) => request.entitlements.tier === 'owner' || policy(request);

// Neuron principals: made only by the Neuron Core (neuron-core.mjs) for the workers it registers. They are never accounts,
// so the permissive account policy above never reaches them; a Neuron gets project access only through `neuronGrants`,
// which denies everything unless the app explicitly grants it. An object that only looks like one isn't in the map.
const neuronPrincipals = new WeakMap();
export function neuronPrincipal(neuronId) {
  const principal = Object.freeze({ neuronId });
  neuronPrincipals.set(principal, neuronId);
  return principal;
}
export const isNeuronPrincipal = (principal) => neuronPrincipals.has(principal);
export const denyNeurons = () => false;

export function createCentralCore({ emit = () => {}, entitlementsOf = getEntitlements, policy = localProjectPolicy, neuronGrants = denyNeurons } = {}) {
  const mayAccess = (account, projectId, action) => {
    if (!PROJECT_ACTIONS.includes(action)) return false;
    if (isNeuronPrincipal(account)) {
      try { return neuronGrants({ neuronId: neuronPrincipals.get(account), projectId, action }) === true; }
      catch { return false; }
    }
    if (!isAccount(account)) return false;
    try { return policy({ account, entitlements: entitlementsOf(account), projectId, action }) === true; }
    catch { return false; } // a check that fails is a no
  };
  // Several at once (a conversation's projects, a list) are one check on the screen.
  const checked = (run) => {
    emit({ regionId: 'central_core', capability: 'permission', phase: 'start' });
    try { return run(); } finally { emit({ regionId: 'central_core', capability: 'permission', phase: 'end' }); }
  };
  return {
    // The caller selects a backend operation. Only the native IPC routes to user decisions or direct edits.
    canChangeMemory: (via) => checked(() => via === 'proposal' ? 'approval_required' : ['decision', 'ui', 'operational'].includes(via)),
    canAccessProject: (account, projectId, action) => checked(() => mayAccess(account, projectId, action)),
    canAccessProjects: (account, projectIds, action) => checked(() => projectIds.every((id) => mayAccess(account, id, action))),
    accessibleProjects: (account, projectIds, action) => checked(() => projectIds.filter((id) => mayAccess(account, id, action))),
  };
}
