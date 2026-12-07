# 8C2 evidence: Phase 3 (K14–K18), 24 Nov 2026

RUNBOOK Part K, Phase 3. Done by the owner in one window (17:00 WIB, 10:00 London), each command approved in chat. Role lists and tables only: no `user:` lines, no addresses except service accounts written `name@…`, the project number as `<NUM>`. The full outputs stayed in chat.

Baseline before the first change: System OK, Scan now Succeeded (11:02–11:04 London).

## K14: snapshot and reads
- `~/iam-before-p3.txt`: 34 lines (kept in Cloud Shell, not in the repo).
- C43, the deployer's roles: exactly 7: `cloudfunctions.developer`, `cloudscheduler.admin`, `datastore.indexAdmin`, `firebase.viewer`, `firebasehosting.admin`, `firebaserules.admin`, `serviceusage.serviceUsageConsumer`. No custom role left from K6b; no `eventarc.developer` (C38b was not needed).
- C51, the compute account: `roles/editor` only.
- C48, user-managed keys: six service accounts (the deployer, the billing guard, the compute account, the Firebase Admin SDK account, the App Engine default account, `hireframe-fns`), 0 keys each.
- Read A, principals holding `serviceusage.services.enable`: `roles/owner` (the owner account); `roles/editor` on the compute account (removed at K24), the Google APIs service agent and the App Engine default account; Google-managed service agents (`gcf-admin-robot`, Firebase management, Firebase mods). `github-deployer` does not hold it directly.
- Read B, who can act as the App Engine default account: `github-deployer` holds `roles/iam.serviceAccountUser` on it. The account is an Editor, so a deploy that runs as it could enable the Compute Engine API. The deployer is reachable only through GitHub OIDC from the protected repository, and a deploy needs the manual approval (Part C step 27). Settled at v1.0.1.

## K15: secrets (C34)
Five secrets (`ADZUNA_APP_ID`, `ADZUNA_APP_KEY`, `ANTHROPIC_API_KEY`, `INGEST_HMAC_SECRET`, `REED_API_KEY`). Each has exactly two bindings: `secretmanager.secretAccessor` for `hireframe-fns@…` and `secretmanager.viewer` for the deployer. No `allUsers` or `allAuthenticatedUsers`. The last `main` CI run (`a2bcd86`, 4 Nov) has a green `gitleaks` job (the job's scan step log was not opened; the job exits non-zero on a finding).

## K16: invoker audit (C49)
14 services. `allUsers`: `addfact`, `application`, `deletealldata`, `lookup`, `parsecv`, `rescore`, `resetprofile`, `scannow` (the 8 callables), plus `getdigest` and `ingestemailjobs`. `hireframe-fns@…`: `scheduledscan`, `generatecvs`, `purgeolddata`. The billing guard: `billingguard`. Nothing else.

## K17: unused APIs (C32, C33)
Proposed from the C32 list (54 enabled APIs), in the owner's order, each alone, no `--force`. Before `bigquery`: billing export off (FOCUS, standard, detailed, pricing and CUD all disabled), `bq ls` empty, log sinks only `_Required` and `_Default`.

| API | Result |
|---|---|
| `deploymentmanager` | refused: depended on by `firebaseextensions` |
| `analyticshub` | refused: depended on by `cloudapis` |
| `dataform` | refused: depended on by `cloudapis` |
| `dataplex` | refused: depended on by `cloudapis` |
| `bigquery` | refused: depended on by `bigquerystorage` and `cloudapis` |

No API was disabled and nothing changed, so no post-disable checks were due. The five stay enabled and carry to the v1.0.1 review (the blocker is the `cloudapis` umbrella service, which is on the never-disable list).

## K18: quotas (C53)
The Compute Engine API is not enabled (`gcloud compute project-info describe` answers "API [compute.googleapis.com] not enabled"), so C53 is not applicable. Residual risk accepted until v1.0.1 arms the kill switch (`dry_run` today). Other limits: the virtual card's monthly limit and the passkey. The wording and the principals that could enable the API are in the SECURITY checklist.

IAM diff, `~/iam-before-p3.txt` against `~/iam-after-p3.txt`: empty (`no IAM change`).

# 8C2 evidence: Phase 4 (K21–K28), v1.0.0, 2–4 Dec 2026

Role lists only; members as `$VAR`.

## K21–K24: reads and the build-role change (2 Dec, weekday window)
- K1 and K21 reads clean: three scheduler jobs ENABLED, `scheduledScan` invoker only `hireframe-fns`; the deployer held exactly the 7 baseline roles; `$COMPUTE` held only `roles/editor`; no trigger or function used `$COMPUTE`; the only `billing-guard` publisher was the budget alert publisher. Snapshot: 34 lines.
- K22: both source buckets match the `gcf-v2-` prefix.
- K23 (Path F): `roles/logging.logWriter` (project), `roles/storage.objectViewer` (project, condition `gcf-sources`, `startsWith("projects/_/buckets/gcf-v2-")`) and `roles/artifactregistry.writer` on the **`gcf-artifacts` repository** (repository-level, so it is absent from the project-level diff) were granted to `$COMPUTE` before the deploy. The project policy became version 3.
- K24: `roles/editor` removed from `$COMPUTE` only; the App Engine default account and the `cloudservices` account keep it (v1.0.1 Decision 3).
- K25: `v1.0.0` deployed 2 Dec 13:30Z in 6 minutes; 3 builds SUCCESS as `$COMPUTE`. The RUNBOOK K25 count ("14 functions updated, none Skipped") was **not** seen at the deploy; K27's C14 table (all 14 functions present, settings unchanged) is the evidence that all 14 exist and run as the right accounts.

## K26: IAM diff (4 Dec)
`diff -u` of the snapshots (34 → 35 lines): exactly `-roles/editor` and `+roles/logging.logWriter`, `+roles/storage.objectViewer` for `$COMPUTE`. The deployer still holds the 7 baseline roles.

## K27: live checks (4 Dec)
K1 clean; C51 exactly `logWriter` and `objectViewer` with the `gcf-sources` condition; C39a/b no `$COMPUTE`; C49 as K16 (`allUsers` on 10 services, `hireframe-fns` on the 3 scheduled, the guard on `billingguard`); the C14 table matches `EXPECTED` for all 14 functions (`maxInstanceCount` 1); the topic's only publisher is the budget alert publisher (for the v1.0.1 arming check). C35: no `BILLING_GUARD_MODE`, a below-threshold publish logged `billing_guard.below` with `mode: dry_run` within seconds, billing still `True`.

## K28: checks (4 Dec; deviation)
- **Accepted deviation:** the "within 24 h" window lapsed. The checks ran 4 Dec, two days after the deploy, with log windows widened to 3 days.
- Scheduled scans 2 Dec 17:30 to 4 Dec 07:30 Succeeded. **4 Dec 17:30 was Partial**: Lever refused with "robots.txt does not allow it" while `api.lever.co/robots.txt` and `api.eu.lever.co/robots.txt` both answer allow-all today. Read of the code: a robots fetch that fails (5xx, timeout, network) becomes disallow-all for the whole run (RFC 9309 §2.3.1, correct) and is logged as a block. Logs (Tab B, 5 Dec): five `http.robots_blocked` rows for `api.lever.co` at 2026-12-04T17:30:14Z within 1 ms (the cached verdict, five boards), carrying no status or code, and no retry or failure logged for the robots fetch itself. The day before, 2026-12-03T17:30:28Z, `http.retry` for `api.lever.co` with `code=timeout` in the same slot. The 3 Dec Greenhouse 404 is unrelated (a gone board). Likely a robots fetch timeout; unconfirmed, because `robots_blocked` carries no status or code.
- Digests and Apps Script `run` OK. `generateCvs` last attempt OK (empty status). `retention.done` `full`: 2 Dec false, 3 Dec true, 4 Dec true; `full: true` means the page hit `maxJobsPerRun` (500), so a backlog may exist. Code in `functions/src/retention/` unchanged since 16 Oct. Payload read 5 Dec: 1–2 Dec read 0 / purged 0 / `full` false; 3 and 4 Dec read 500 / purged 500 / `skippedKept` 0 / `timedOut` false / `full` true. An early-Oct cohort crossed the 60-day cutoff on 3 Dec and is draining at 500 per run: not the deploy.
- Step 89 (DevTools live metrics): LCP 4.99 s (`span.text-sm.text-muted-foreground`), **CLS 0.96 (5 shifts)**. Recorded as the baseline for #45 + #44.

## Open items carried
- Lever robots fault: one retry with backoff on a robots fetch failure, `status` and `code` on the blocked log row, a separate `http.robots_unreachable` event, and an error text saying "robots.txt unreachable (status/code)"; keep disallow after the retry fails. Needs a plan, after the v1.0.1 tag.
- `purgeOldData` throughput review (page size and schedule), after the v1.0.1 tag. Trigger: `read` still 500 after a week of drain.
- v1.0.1 D12 now counts a Partial run as clean only for the same pre-window-A source fault, recorded with its cause, with no other source degraded.
