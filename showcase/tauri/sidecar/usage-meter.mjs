// Where usage limits will be counted. Nothing is recorded, limited or billed yet: a real meter keeps this interface.
export const USAGE_WINDOW_MS = 5 * 3600_000; // rolling

export const noopUsageMeter = Object.freeze({
  /** event: { kind, at, mode, accountId, … } */
  record() {},
  windowStatus() {
    return { windowMs: USAGE_WINDOW_MS, startedAt: null, resetsAt: null, used: 0, limit: null, remaining: null, enforced: false };
  },
});
