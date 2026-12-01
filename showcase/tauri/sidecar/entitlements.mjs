// Who this app runs as and what they may use. Both come from the backend's own environment, read once at start: never
// from a message, a tool result, a setting a tool could write, or anything a model says.
export const TIERS = Object.freeze(['free', 'paid', 'owner']);

// Placeholders until plans are decided: nothing is limited or billed yet. null means no limit.
export const placeholderPlans = Object.freeze({
  free: Object.freeze({ workMode: true, storageAllowanceBytes: null, unlimited: false }),
  paid: Object.freeze({ workMode: true, storageAllowanceBytes: null, unlimited: false }),
  owner: Object.freeze({ workMode: true, storageAllowanceBytes: null, unlimited: true }),
});

// Accounts made here, with their tier. An object that only looks like one (parsed from a message, say) isn't in it.
const accounts = new WeakMap();
export const isAccount = (account) => accounts.has(account);

/** GRIFFIN_ACCOUNT_ID: this account (default "local"). GRIFFIN_OWNER_IDS: the owners, comma separated.
 *  GRIFFIN_ACCOUNT_TIER: "paid", else free. */
export function resolveAccount(env = process.env) {
  const id = env.GRIFFIN_ACCOUNT_ID?.trim() || 'local';
  const owners = (env.GRIFFIN_OWNER_IDS ?? '').split(',').map((owner) => owner.trim()).filter(Boolean);
  const account = Object.freeze({ id });
  accounts.set(account, owners.includes(id) ? 'owner' : env.GRIFFIN_ACCOUNT_TIER?.trim() === 'paid' ? 'paid' : 'free');
  return account;
}

export function createEntitlements({ plans = placeholderPlans } = {}) {
  return {
    /** Anything that isn't an account from resolveAccount gets the free plan. */
    getEntitlements(account) {
      const tier = accounts.get(account) ?? 'free';
      // An owner is never limited, whatever the plans say.
      return { ...plans[tier], ...(tier === 'owner' && placeholderPlans.owner), tier };
    },
  };
}
export const { getEntitlements } = createEntitlements();
