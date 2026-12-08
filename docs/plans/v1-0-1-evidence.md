# v1.0.1 evidence (results only)

Redaction: no account IDs, no owner email, no `user:` lines, no budget email addresses; service accounts as `name@…`. Role lists and log tables only.

## G1.2 pre-flight, run 27 Nov 2026 (order change, plan section 4)

Branch `feat/v1-0-1-arming-plan-g1`, `origin/main` = `041788f`. Read-only; no prod access.

| # | Check | Result |
|---|---|---|
| 1 | `git log v1.0.0..origin/main` shows only the K28 docs PR | **Not yet checkable.** No `v1.0.0` tag on origin. Re-run after K28. |
| 2 | ADR-059 option-A addendum and ADR-060 on `main`; RUNBOOK Recovery entries "Billing was disabled" and "Rollback the Editor removal"; K14–K18 evidence copied | **Not yet checkable.** ADR-060 and both entries are not on `main` (they live on PR #41). Re-run after K28. |
| 3 | firebase-tools 15.34.1: `checkServiceAccountIam` called from `commands/deploy.js:83`; it throws without `iam.serviceAccounts.actAs` on `<project>@appspot…` (and only logs, then continues, if the IAM check itself errors); `cache/hash.js:11` hashes `environmentVariables`; `functions/env.js:179-190` loads `.env.<projectId>`, the alias file and the emulator file; `checkIam.js` `ensureServiceAgentRoles` returns early when there is no new event service | **Holds.** The emulator project is `demo-hireframe` (`scripts/dev.ts`), not the prod project. |
| 4 | `git diff 017d60c origin/main -- functions/src/billing functions/src/http/client.ts` | **Empty.** D10 needs no re-test from history. |
| 5 | Gate, build, smoke, `check:bundle`, `test:rules`, `audit` | All exit 0. Gate 2/2. Smoke: all 14 functions in europe-west2, `billingGuard` among them. Initial JS **298.2 kB gzip** (budget 300 kB: 1.8 kB of headroom). Audit: one high advisory, allowlisted (zod via `@google/clasp`). `functions/deploy/` holds no env file. |

## G1.2 items 1 and 2, re-run 8 Dec 2026

`v1.0.0..origin/main` at `47bb638`. Read-only.

| # | Check | Result |
|---|---|---|
| 1 | `git log v1.0.0..origin/main` shows only the K28 docs PR | **Differs, reported.** Besides #72 (docs) it holds #73 (lockfile fix and audit root fallback) and #75 (two more `tar` allowlist entries). #73 is the recorded exception to Decision 11A; #75 extends the same allowlist, approved by Beeb on 8 Dec. Outside docs: `package-lock.json`, `audit-allowlist.json` and `scripts/audit*`. No `functions/`, `web/` or `packages/` source changed. The lockfile bumps ship in the v1.0.1 deploy. |
| 2 | ADR-059 option-A addendum and ADR-060 on `main`; both Recovery entries; K14–K18 evidence copied | **Pass.** All four are on `main`; the evidence is below. |

**Carried from `m8c2-evidence.md` (K14–K18, 24 Nov):**
- **K17:** nothing was disabled. Each disable was refused for a dependency: `deploymentmanager` (`firebaseextensions`), `analyticshub`, `dataform`, `dataplex` (`cloudapis`), `bigquery` (`bigquerystorage` and `cloudapis`).
- **C53 (K18):** not applicable, because the Compute Engine API is not enabled.
- K14–K16 and the empty IAM diff: see `m8c2-evidence.md`.

## Finding: no real budget message is logged

The plan (G2.4, 1b item 9) says to take a fixture from "one real logged message". `billingGuard` never logs the message: `handler.ts` logs only `mode`, `cost` and `budget` (and `mode` alone for an invalid message). Neither `costIntervalStart`, the display name, the other payload fields nor the Pub/Sub attributes appear in Logging, so the log cannot supply the fixture or answer "does a budget ID exist". Decided by Beeb, 27 Nov: the first fixture is Google's documented example; a real message is captured with a temporary pull subscription in window A (step A7b); the `budgetId` requirement was later dropped (Beeb, 27 Nov), and the capture instead confirms the field names, the attributes and the Pacific period start hour.

## Results (G1.3 skeleton)

Redaction: role lists and log tables only. No `user:` lines, email addresses, project number, billing account ID or budget ID; write `<NUM>`, `<BILLING_ID>`. IAM snapshots and the A7b capture file stay in `~`, never in the repo. Commands and rollbacks are in RUNBOOK Part L.

### Reads before window A

| Step | Expected | Result (pasted by Beeb) | Start / end | Deviation |
|---|---|---|---|---|
| R1 | Expect `roles/editor`; record anything else. |  |  |  |
| R2 | Expect only the deployer's `serviceAccountUser`. |  |  |  |
| R3 | C39a/C39b and C3 show no `$APPSPOT`; record the `gcloud app describe` result or "no App Engine application". |  |  |  |
| R4 | Expect empty (Admin Activity only). |  |  |  |
| R5 | Expect only Google service agents plus `$APPSPOT` (Editor) before A2. Any other holder → record it and stop before A2. |  |  |  |
| R6 | Expect only `roles/pubsub.publisher` for `billing-budget-alert@system…`. |  |  |  |
| R7 | Expect exactly `hireframe-f6b03`. |  |  |  |
| R8 | Note `compute`, `monitoring` and the K17 list (the five refused disables: `deploymentmanager`, `analyticshub`, `dataform`, `dataplex`, `bigquery`). If `compute` is now enabled, K18's C53 applies again: stop and report. |  |  |  |
| R9 | C14b as recorded; no `BILLING_GUARD_MODE`; the `flat` grep for the guard prints nothing. |  |  |  |
| R10 | Note the services that carry function costs. |  |  |  |
| R11 | whether a spend cap is offered in GBP and can be scoped per service or exclude `billingGuard`; nothing saved. |  |  |  |
| R12 | Each prints one line. |  |  |  |
| R13 | the deployer's roles equal the post-v1.0.0 baseline (K26). |  |  |  |
| R14 | Expect every function on a dedicated account (`hireframe-fns@…`, `hireframe-billing-guard@…`) and none on `$APPSPOT` or the compute default. Any function with no explicit account runs as the App Engine default: record it and stop before A2. |  |  |  |
| R15 | record what it says about `roles/editor`. If it asks to enable an API, skip it (don't enable) and note "skipped". |  |  |  |
| R16 | Expect only `roles/run.invoker` for the Eventarc trigger account (the guard account, as C46 and the K16 loop). Anything else → stop. |  |  |  |
| R17 | Only `hireframe-kill` publishes to the `billing-guard` topic; the £2, £5 and £10 budgets are email only. (Console only: the Budget API stays disabled outside a K step.) |  |  |  |

### Window A

| Step | Expected | Result (pasted by Beeb) | Start / end | Deviation |
|---|---|---|---|---|
| A0 | as the reads; any surprise → stop before A1. |  |  |  |
| A1 | line count recorded. |  |  |  |
| A2 | R1 prints no `roles/editor`. |  |  |  |
| A3 | exactly `< roles/editor serviceAccount:<project>@appspot…`; any other line → stop. |  |  |  |
| A4 | ≥ 1 historic match; the policy is listed and enabled. |  |  |  |
| A4b | the policy is listed and enabled; the `below` check shows the field names. |  |  |  |
| A5 | scope shows the one project; refused → record the message, Decision 6 B. |  |  |  |
| A6 | per decision. |  |  |  |
| A7 | listed, spend cap, not enforced. |  |  |  |
| A7b | one message captured; field names match Google's schema; `costIntervalStart` is at 07:00Z (PDT) or 08:00Z (PST) on the 1st, which is consistent with a Pacific period (a winter capture, 08:00Z, can't tell DST from a fixed UTC-8 zone; Beeb accepted a gap of about 1 h, and the next message still kills); the `attributes` keys are recorded; the subscription is deleted (`gcloud pubsub subscriptions list` no longer shows it); the capture file is mode 600 and is deleted once the fixture is committed. |  |  |  |
| A8 | as RUNBOOK K10/K11. |  |  |  |

### Clean weekday (after window A)

| Step | Expected | Result (pasted by Beeb) | Start / end | Deviation |
|---|---|---|---|---|
| D12 | both scheduled runs Succeeded (a Partial run counts only as plan Decision 12 says); the digest arrived; `billing_guard.*` rows only `below`/`dry_run`, none WARNING+; three scheduler jobs ENABLED; IAM `flat` diff against the last snapshot empty |  |  |  |

### Window B

| Step | Expected | Result (pasted by Beeb) | Start / end | Deviation |
|---|---|---|---|---|
| B0 | as the reads; R5 = Google agents only (plus the user Owner, not pasted). |  |  |  |
| B1 | four merge commits only: the v1.0.0 closeout (#72), the two audit PRs (#73, #75) and the combined v1.0.1 PR (plan and G2). Before merging G2, `BILLING_GUARD.budgetId` is unset on purpose (the requirement was dropped, ADR-059 addendum) and A7b's capture was consistent with the Pacific period zone and recorded the field names; the second G2.4 fixture, made from that capture with fake IDs and amounts, and the window A evidence are committed on the PR, with CI green and one re-review of those commits. Do that on the clean weekday, not on window B day. If the captured start hour is not 07:00Z or 08:00Z on the 1st, **stop: do not merge**. |  |  |  |
| B2 | every function `Successful update operation`; no failure. |  |  |  |
| B3 | unchanged from v1.0.0. |  |  |  |
| B4 | `BILLING_GUARD_MODE: armed` on both (expected, harmless). |  |  |  |
| B5 | `billing_guard.below`, `mode: armed`, ≤ 2 min; `billingEnabled` `True`. |  |  |  |
| B6 | `flat \| grep "serviceAccount:$GUARD"` prints exactly the two. |  |  |  |
| B7 | exactly two `>` lines for `$GUARD`; deployer unchanged. |  |  |  |
| B8 | `below`, `mode: armed`; `True`. |  |  |  |
| B9 | as v0.9.1 steps 5–8. |  |  |  |
| B10 | the **first real message after B6** is `billing_guard.below`, `mode: armed` (the log has no separate decision field: the event name is the decision); all real messages `below`, `mode: armed`; no `invalid`/`failed`/`disabled`/WARNING+. |  |  |  |
| B11 | —. |  |  |  |
| B12 | —. |  |  |  |

### After release

| Step | Expected | Result (pasted by Beeb) | Start / end | Deviation |
|---|---|---|---|---|
| C47-armed | within 24 h of B6 a real budget message is logged as `billing_guard.below`, `mode: armed`; the 24 h per-severity read shows no `invalid`, `failed`, `disabled` or WARNING+ guard rows |  |  |  |
