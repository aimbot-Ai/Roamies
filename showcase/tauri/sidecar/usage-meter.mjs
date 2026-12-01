// Where usage limits will be counted. Nothing is recorded, limited or billed yet: a real meter keeps this interface.
import { getEntitlements } from './entitlements.mjs';

export const USAGE_WINDOW_MS = 5 * 3600_000; // rolling

export const noopUsageMeter = Object.freeze({
  /** event: { kind, at, mode, accountId, … } */
  record() {},
  windowStatus() {
    return { windowMs: USAGE_WINDOW_MS, startedAt: null, resetsAt: null, used: 0, limit: null, remaining: null, enforced: false };
  },
});

/** Any meter, with unlimited accounts (the owner, unless previewing a plan) left out: never counted, never limited. */
export const withUnlimitedAccounts = (meter, { entitlementsOf = getEntitlements } = {}) => Object.freeze({
  record(event, account) {
    if (!entitlementsOf(account).unlimited) meter.record(event, account);
  },
  windowStatus(account) {
    return entitlementsOf(account).unlimited ? { ...noopUsageMeter.windowStatus(), unlimited: true } : meter.windowStatus(account);
  },
});
