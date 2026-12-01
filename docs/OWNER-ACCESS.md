# Owner access

An owner's install has no limits: unlimited usage (the 5-hour window reports `unlimited: true` and counts nothing),
Regular Chat, Work Mode, Projects, unlimited storage (`storageAllowanceBytes: null`) and every Central Core project
permission. It does not depend on which model answers.

## Turn it on

Start the app once (so its data folder exists), quit it, then, from `showcase/tauri/sidecar`:

```sh
node owner-config.mjs enable --account mike
```

Start the app again. Other commands:

```sh
node owner-config.mjs status
node owner-config.mjs simulate free    # or paid; off to stop
node owner-config.mjs disable
```

`--file <absolute path>` works on another file.

## Where it comes from

The backend reads two sources, once, when it starts. Either can make an owner.

1. The launch environment: `GRIFFIN_ACCOUNT_ID` is in `GRIFFIN_OWNER_IDS` (comma separated).
2. `owner.json`, next to `settings.json` in `~/Roamies/Data` (`GRIFFIN_OWNER_FILE`, an absolute path, replaces it, for tests):

```json
{ "version": 1, "ownerIds": ["mike"], "accountId": "mike", "simulate": null }
```

The account is `GRIFFIN_ACCOUNT_ID`, else the file's `accountId`, else `local`. It is an owner when either list has it.
A file that isn't exactly this shape (unknown fields, another version, not a regular file, not JSON) is ignored as a
whole and the log says why, never what was in it.

## Previewing a customer's plan

`simulate` (or `GRIFFIN_SIMULATE_TIER`, which wins) set to `free` or `paid` gives an owner that plan's rights and
limits. `entitlements_get` then reports `{ tier: "free", owner: true, simulatedTier: "free", … }`. It does nothing for
anyone who isn't an owner. `tier` and the rights decide what is allowed; `owner` and `simulatedTier` are only labels.

## What can't change it

Chat text, model replies, tool results, requests from the app's windows, `settings.json`, memory and sessions: none of
them is read. `entitlements_get` only reads, and no request writes. Tools may not read or write `owner.json`, or run a
command that names it, `owner-config.mjs` or the variables above (`safety.mjs`).

The limit: the file is protected by your user account, nothing stronger. A program that you allow to run as you (a script
you approve, or any command when Allow prompts are skipped) could write it without naming it. These rights cover limits
in this local app only; a paid service must check ownership on its own server.
