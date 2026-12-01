// Who this app runs as and what they may use. Both come from the backend's own environment and owner.json
// (owner-file.mjs), read once at start: never from a message, a tool result, a setting a tool could write, or anything a
// model says.
import { checkOwnerConfig, isSimulatedTier } from './owner-file.mjs';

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

/** GRIFFIN_ACCOUNT_ID: this account (default owner.json's accountId, then "local"). GRIFFIN_OWNER_IDS: the owners, comma
 *  separated; owner.json's count too. GRIFFIN_ACCOUNT_TIER: "paid", else free. GRIFFIN_SIMULATE_TIER (or owner.json's
 *  simulate): "free" or "paid", and only for an owner. ownerConfig: what readOwnerConfig gave. */
export function resolveAccount(env = process.env, ownerConfig = null) {
  const file = checkOwnerConfig(ownerConfig).config;
  const id = env.GRIFFIN_ACCOUNT_ID?.trim() || file?.accountId || 'local';
  const owners = [...(env.GRIFFIN_OWNER_IDS ?? '').split(',').map((owner) => owner.trim()).filter(Boolean), ...(file?.ownerIds ?? [])];
  const account = Object.freeze({ id });
  if (owners.includes(id)) {
    const asked = env.GRIFFIN_SIMULATE_TIER?.trim();
    accounts.set(account, { tier: 'owner', simulate: isSimulatedTier(asked) ? asked : file?.simulate ?? null });
  } else {
    accounts.set(account, { tier: env.GRIFFIN_ACCOUNT_TIER?.trim() === 'paid' ? 'paid' : 'free', simulate: null });
  }
  return account;
}

export function createEntitlements({ plans = placeholderPlans } = {}) {
  return {
    /** Anything that isn't an account from resolveAccount gets the free plan. While an owner previews a customer's plan,
     *  tier and every right are that plan's; owner and simulatedTier only say so, and never allow anything. */
    getEntitlements(account) {
      const { tier, simulate } = accounts.get(account) ?? { tier: 'free', simulate: null };
      if (tier === 'owner' && simulate) return { ...plans[simulate], unlimited: false, tier: simulate, owner: true, simulatedTier: simulate };
      // An owner is never limited, whatever the plans say.
      return { ...plans[tier], ...(tier === 'owner' && placeholderPlans.owner), tier };
    },
  };
}
export const { getEntitlements } = createEntitlements();
