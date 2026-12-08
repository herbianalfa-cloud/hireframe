# Hireframe: status & handoff

_Updated: 2026-12-08 · Playbook 3.0 · Kit 3.0.2_

The repo copy is the master. Spec: `docs/PROJECT.md`. Plans: `docs/plans/`. Older detail (Done before v0.9.1, older Lessons and Decisions, full Next and Parked text): `LEARNINGS.md`.

## Decisions
- **Security lockfile fix + tar allowlist** (7 Dec, Beeb): exception to Decision 11A; lockfile + allowlist only; tar entry reviewed by 2026-12-31 or at #44. **Audit gate: path-based root fallback** (ADR-013 addendum). `firebase-tools` is not bumped before the v1.0.1 tag. Ships in the v1.0.1 deploy.
- **Billing guard arming (v1.0.1): option A** (17 Oct). The prod guard gets `billing.projectManager` + `roles/browser`, the tested path. Recorded in the ADR-059 addendum (PR #41).
- **Release plan after v0.9.1** (24 Nov, Beeb): `main` is frozen from K20 to K28 (only #41 merges). Tags: v1.0.0 hardening (#41), v1.0.1 arming, v1.1.0 #42, v1.2.0 #43, v1.2.1 #45 + #44. Grouping: #43 alone; #45 + #44 together (one Hosting-only release). **#42 merges only after the v1.0.1 tag (arming).** Dependabot waits until the v1.0.1 tag (confirmed 5 Dec); #59 gets its own plan.
- **PR queue** (24 Nov): #42, #43, #45 (with the lazy-screens fix) and #44 (rebased on `main`) have CI green and are unmerged. Merge order: #41 at K20; then, only after the v1.0.1 tag, #42, #43, #45, #44 in that order (tags above).
- **v0.9.1 closeout** (19–24 Nov, Beeb): 8b closed on the 3 Nov Ready CV (`generateCvs` unchanged since 3 Nov 13:07Z); C7 accepted with one third-party reCAPTCHA console error; K13 deviations accepted (no separate £5 budget, scope "All projects (1)", done outside the window); K9's two Google service-agent lines accepted.
- **App Engine default account's Editor:** removed in v1.0.1 window A (ADR-060 addendum; never spiked). The deployer's `serviceAccountUser` on it is the real path to re-enabling Compute (C53 N/A, 24 Nov; GitHub OIDC plus approval needed).
- **v1.0.1 plan decisions** (27 Nov, Beeb; `docs/plans/v1-0-1-plan.md`, Approved; merges with G2 in one PR): arm through a committed one-line source file `functions/deploy-env/hireframe-f6b03.env` that the build copies to `functions/deploy/.env.hireframe-f6b03` (not a build-written constant; non-dot name because `.gitignore` and the kit guard block `.env*`); deploy armed code first, grant the two roles last; remove the App Engine account's Editor in window A; keep the deployer's `serviceAccountUser` on it (firebase-tools checks it on every deploy); one native functions cap above the £25 kill budget (about £40) so it can't pause billingGuard first (27 Nov second opinion); the guard acts only on a current-month `hireframe-kill` message (G2.4); a second log alert on `billing_guard.failed`; `hireframe-kill` scope: retry the console, else accept + one-project read; K17 APIs stay enabled with a reason each, no `--force`; log alert on any API enable; window A, one clean weekday, then window B; hold all other merges until the v1.0.1 tag. Rejected: plain `.env`, code default of armed, gcloud env edit, native caps instead of arming.
- **Second `tar` allowlist PR** (8 Dec, Beeb): #75 adds two extraction-only advisories under the same exception.
- **After v1.0.1** (8 Dec, Beeb): widening R5 to project-level `setIamPolicy` holders, and ignoring a `hireframe-kill` budget under £25.
- **Guard month** (8 Dec, Beeb): whether to also accept a UTC month start is decided after the A7b capture; no code change now.
- **D10 scope** (27 Nov, Beeb): pure decision-logic changes (`decide.ts`) don't need the throwaway armed kill test; changes to `client.ts`, the handler wiring, billing deps or the Node runtime do. The stale-message (costIntervalStart) month is compared in America/Los_Angeles (27 Nov, Beeb); a UTC comparison was not fail-safe (the last 7 to 8 h of a Pacific month could miss a real kill), closed if the period is Pacific, which A7b's captured start hour (07:00Z PDT, 08:00Z PST) must be consistent with before B1.
- **v1.0.1 order and fixture** (27 Nov, Beeb): G1.2 ran first (read-only; items 1–2 re-run after K28); G2 was built stacked on the plan branch; since 8 Dec the plan and G2 are one PR from `feat/v1-0-1-arming-g2` (Beeb). Nothing pushed without OK. The G2.4 fixture is Google's documented example now, plus a real message captured in window A (temporary pull subscription, 1-day expiry); the `budgetId` requirement is dropped (Beeb, 27 Nov: no real ID committed, display name stays the identity); identity and staleness checks run before below/over with distinct `ignored` events.
- **Speed-up policy:**
  1. Work while gates run. A gate blocks the release, not the building.
  2. **Scan-now proof** for minor releases: right after the deploy, Scan now → System shows Succeeded → `digestNow` → `gcloud scheduler jobs list --location=europe-west2`.
  3. **Full clean-weekday gate only** for releases that change scanning, scheduling, cost or IAM in a live way. v1.0.1 (arming) needs one full clean weekday on v1.0.0 first.
  4. Batch releases. Wave 2 ships in 2–3 releases.
  5. Scope filter for Waves 2–3: build only features that get interviews unless Beeb asks for more.

## Done
One line per milestone (older entries in `LEARNINGS.md`).
- **v0.9.1 released** (tag 3 Nov; `billingGuard` created by the Deploy re-run on 5 Nov, approved 12:35, done 12:42 London; evidence `docs/plans/v0-9-1-evidence.md`): K6 grants and the K6b custom role added, then removed (K9, 5 Nov; diff = only Google's `pubsub.serviceAgent` and `eventarc.serviceAgent` lines; deployer back to 7 roles; no C38b; no push grant live). K8, K10, K11 and the K12 dry run passed (`below`, `would_disable`; billing stayed on). K13 on 11 Nov. **C47 passed** 19 Nov (a budget message about every 22 min since 11 Nov, none invalid). Post-K13: 12/12 scans and 6 digests. **Scan-now proof passed** 19 Nov (scan, `digestNow`, three scheduler jobs). 8b closed. Step 8 (24 Nov): Today loads; one third-party reCAPTCHA console error accepted as C7.
- **v1.0.0 released** (K21–K25 on 2 Dec, K26–K28 on 4 Dec; K28's 24 h window lapsed: accepted deviation; C41 done 7 Dec). Compute account is build-only (Editor removed); IAM diff exactly as planned.
- **Phase 3 K14–K18 done** (24 Nov, per Beeb, in another session): no IAM change; K17's disables were all refused by cloudapis dependencies and carry to the v1.0.1 review; C53 N/A.
- **Kit and deps** (late Oct): kit 3.0.2 (#53) with `npm audit fix` (zod via clasp allowlisted to 2027-01-31); Dependabot #46 and #49 merged.
- **PR #45 built** (20–24 Oct, draft, ADR-066): initial JS 295.6 → 164.7 kB gzip; Firestore chunk lazy at 131.0 kB. Opus Medium review fixed; L7 bug (Try again cannot recover a failed chunk) fixed with a click-only full reload.

## Lessons (20 Oct onwards; older ones in `LEARNINGS.md`)
- [process] The restore drill is safe on a weekday, because it never touches `(default)`. RUNBOOK step 103 now says a weekday is fine.
- [tech] **A Part K deploy can fail midway** (3 Nov): Hosting, rules and the other functions were already released when the `billingGuard` create failed, and the tag exists. Plan for a partial release; K9 and K11 still apply.
- [process] **macOS grep has no `\s`:** the RUNBOOK K6 read uses `[[:space:]]`.
- [process] **RUNBOOK Part K runs fine in a laptop `bash` tab**: type `bash`, then paste the Part K setup block.
- [tech] **A new service account can return NOT_FOUND on `describe` for up to a minute** after `create`. Wait 60 s; never re-run the create.
- [process] Splitting Part K across days is safe up to K5. Never stop between K6 and K9: the K6 pre-grant stays on until K9.
- [process] A re-run of a failed deploy job asks for the `production` approval again.
- [tech] The first event function makes Google add `eventarc.serviceAgent` and `pubsub.serviceAgent` to the project policy: expect both lines in the next K9 diff.
- [tech] A re-run deploy skips unchanged functions (`generateCvs` kept its 3 Nov `updateTime`). Compare `updateTime` with a Ready time to prove which code rendered a CV.
- [product] On `main`, an `unsupported_text` retry is blind (codes only); #42 adds the failing path and removal clamps. A live CV can block on the word check (ADR-054), so a release check cannot assume a fresh Ready.
- [process] Read a log by per-day counts (`uniq -c`), not from a pasted summary, and write start and Ready times down during a live check.

## In progress
**v1.0.0 is tagged and deployed** (2 Dec, 13:30Z, 6 min; K21–K28 evidence in `docs/plans/m8c2-evidence.md`; closeout merged, #72). **Next: v1.0.1 (arming):** one clean weekday on v1.0.0 first (D12).
- **v1.0.1 G2 is built** on `feat/v1-0-1-arming-g2`, rebased onto `main` on 8 Dec, not merged: the deploy env file and build copy (G2.1), the smoke check (G2.2), RUNBOOK Part L, the ADR-059 addendum and the SECURITY, ARCHITECTURE and CHANGELOG updates (G2.3), and the current-month identity checks (G2.4). `BILLING_GUARD.budgetId` stays unset (requirement dropped, Beeb 27 Nov; the month is compared in America/Los_Angeles). The ADR-060 addendum and the K14–K18 cross-references are written. One combined PR (plan + G2). The evidence skeleton is built; window A has not run yet. G1.2 items 1–2 re-run on 8 Dec (`docs/plans/v1-0-1-evidence.md`). **Next: window A (RUNBOOK Part L), then the A7b fixture on the PR, one clean weekday, merge and window B.**
- **Open PRs:** #42 CV quality, #43 CV preview, #45 Firestore out of initial JS, #44 firebase 13 + Node 24: unmerged until the v1.0.1 tag. Dependabot waits too.

## Next
1. **Use it daily.** Morning: digest → Today → Pipeline → apply → 👍/👎. Daily LinkedIn sweep in Lookup. Read every CV before you send it.
2. **M8 releases:** v1.0.0 deployed and closed out (#72); v1.0.1 next: window A, the A7b fixture on the PR, one clean weekday, window B.
3. **v1.0.1: arm the guard (option A).** Approved separately. Needs one clean weekday on v1.0.0; prod guard granted `roles/browser` + `billing.projectManager`; `BILLING_GUARD_MODE=armed`; topic policy shows only the budget publisher; App Engine Editor removed or accepted with a reason; a project-level publisher read; the K17 disables reviewed; the planner has looked at native spend caps vs `billingGuard`.
4. **Queued PRs, after the v1.0.1 tag** (details in `LEARNINGS.md`, "Next §4–4d"): #42 (v1.1.0) → #43 (v1.2.0, Lighthouse a11y ≥ 95 + real-phone check) → #45 + #44 together (v1.2.1, Hosting-only; Lighthouse and cold `hf:usable` before, steps 89 and 97 after). Each rebases on the one before and gets one Opus Medium re-review.
5. **After Wave 1:** audit token spend across the funnel (Opus plans it). Plan a video walkthrough (Opus). Then Waves 2–3 with the scope filter, in batched releases.
6. **Housekeeping:** fill the TBDs in `docs/PROJECT.md` (kill criteria, learning goal, time-boxes, pre-mortem, C10 identity, preview deploys, Playwright live smoke test).
7. **Trim STATUS to one page** in a later PR, after the v1.0.1 tag (the Release recipes and old Lessons move to `LEARNINGS.md`; decided 5 Dec).

## Parked ideas
Full list in `LEARNINGS.md` ("Parked ideas (full list)") and `docs/ROADMAP.md`.
- Evidence documents parsed into cited facts; the system asks for evidence on a CV item; personal eval from an owner export.
- **Selling Hireframe to an organisation** (8 Oct). Not started. Needs GitHub Pro, per-user caps, the buyer's billing, a C10 identity, commercial tier.
- CV LIVE batch 2 (about 30p) and CV quality follow-ups (short cover notes, judge as a gate, filler bullets, tighter 7D gap questions).
- 7D / v0.7.4 nits (archived fact vs active fact, withdraw race, `a` shortcut flicker, badge listener recovery, and others).
- From 8A2: reCAPTCHA load (F), slimmer Today docs (G), persistent cache (H). From 8C2: App Engine Editor; a custom role narrowing `roles/browser`; a build account.
- **Native spend caps vs `billingGuard`** (11 Nov, Beeb): for the planner before v1.0.1 (arming the guard). Also re-check `hireframe-kill`'s scope ("All projects (1)" = `hireframe-f6b03` today) if another project ever joins this billing account. Not started.
- [tech] **#44 hand-pinned `@firebase/app` 0.16.3 in `package-lock.json`** (1fbf396). A regenerated lockfile hoists 0.16.7 and nests 0.16.3, which fails `scripts/toolchain.test.ts`, and `npm dedupe` doesn't fix it. Remove the pin when firebase 13.x resolves to one copy: regenerate the lockfile on Node 24, and if the test passes without the edit, the pin is gone.
- [tech] **Log alert on `serviceusage.services.enable` for `compute.googleapis.com`**, so you'd hear if someone enables it. Not built. Related: the App Engine default account's Editor is the real path (see Decisions).
- **reCAPTCHA Enterprise `pat` 401 in the console** (24 Nov): a Google script request, not our code; accepted for C7 on v0.9.1. Re-check on the next console review.

## Pending / known
- **R7 median `hf:usable`:** recorded date-only (20 Oct, passed). Take fresh numbers (5 reloads, median) at the #45 + #44 release (steps 89 and 97).
- **One application is blocked in Chosen since 19 Nov** (word check, twice). A Retry costs up to about 18p and may block again until #42 ships.
- **Audit allowlist:** zod via `@google/clasp` until 2027-01-31. Review it by then.
- **Dependabot alert #4 (moderate): leave it open.** `sprintf-js` via `mammoth`, no patch; owner-only upload.
- **Cap:** lease 52p kept. Re-check c₃ if S3 averages above 1.0p.
- **Retention backlog (read 5 Dec):** `retention.done` was read 0 / purged 0 / `full` false on 1–2 Dec, then read 500 / purged 500 / `skippedKept` 0 / `timedOut` false / `full` true on 3 and 4 Dec. An early-Oct cohort crossed the 60-day cutoff on 3 Dec and is draining at 500 per run; not the deploy. The `purgeOldData` throughput review stays queued after the v1.0.1 tag; trigger: `read` still 500 after a week.
- **Lever robots fault (4 Dec 17:30, Partial):** likely a robots fetch timeout (Lever timed out at the same slot on 3 Dec); unconfirmed, because `robots_blocked` carries no status or code. A failed robots fetch is logged as a block. Fix after v1.0.1 (needs a plan): one retry with backoff, `status`/`code` on `http.robots_blocked`, `http.robots_unreachable`, an "unreachable" error text; keep disallow after the retry fails.
- **Baseline for #45 + #44:** CLS 0.96 (5 shifts), LCP 4.99 s on 4 Dec (step 89, DevTools). Compare after the release.
- **M7 cost risk:** the daily caps (Lookup 25p, alerts 10p, applications 60p) could together pass the 800p manual share in a worst month; the monthly cap still holds. Each Retry or Regenerate buys 2 more `cvWrite` calls (3 with a revision once PR #42 ships).

## Working rules
- **Kit (Playbook 3.0):** Claude Code works through `/milestone`, `/build`, `/ship` and `/retro`. Models and effort are set per agent: Opus plans and reviews, Sonnet builds, no Haiku for building.
- Plans are saved to `docs/plans/` before building. Claude Code updates STATUS.md in every PR. Instructions to Beeb follow Playbook Part 5 (one step at a time).
- Show Beeb any `gh api`, force-push, tag, deploy or gcloud command, and wait for approval. Beeb runs every deploy, tag, IAM and console change.
- Only tag after the PR is merged (`git checkout main && git pull` first).
- **Cloud identity:** the owner's Google account (Owner of hireframe-f6b03), gcloud configuration `hireframe`, Firebase CLI pinned with `login:use` in this repo. Start every cloud step with `export CLOUDSDK_ACTIVE_CONFIG_NAME=hireframe` (it affects that shell only) and keep `--project=hireframe-f6b03` on every command.
- **Release windows are in London time** (weekday 10:00–16:00 London, as in the plan), wherever Beeb is working. Beeb converts to local time; Claude states every deadline in London time and reads the app's times as London unless the screen says otherwise.
- UI changes: check locally with `npm run dev` before merging, then on the live site after the deploy.
- No automated browsing or scraping of LinkedIn (CLAUDE.md hard rule, ADR-004).
- The master CV lives in the claude.ai Project. Upload it in the app; never commit it. No personal data or account emails in this repo (it is public).
- Never paste API keys or the HMAC secret into chat or Claude Code.
- Follow the speed-up policy in Decisions. Never relax a budget, threshold, cap or test without Beeb's decision.
- **Release recipes:**
  - **Every new callable:** after its first deploy, run `gcloud functions add-invoker-policy-binding <name> --region=europe-west2 --member=allUsers --project=hireframe-f6b03`, then re-run the failed deploy job.
  - **Every new non-callable HTTPS function:** the RUNBOOK step 91 pattern, then the same invoker binding.
  - **Every new scheduled function:** bind `hireframe-fns` as invoker, re-run the failed deploy, then run `gcloud scheduler jobs list --location=europe-west2`. If the job is missing, follow the RUNBOOK Recovery entry.
  - **Every new event (Pub/Sub) function:** bind its trigger SA as invoker by hand (RUNBOOK K8).
  - **Every new function of any kind:** set a literal `maxInstances: 1` and a `timeoutSeconds` key in code, and add a row to the `EXPECTED` table in `functions/src/index.test.ts`. The source scan fails otherwise.
  - **Every deploy that changes functions or rules:** RUNBOOK step 77 first (only `hireframe-fns` as invoker on `scheduledscan`). See the RUNBOOK "Every release" checklist (PR #41).
  - **Every new Firestore query:** add it to the query specs. After the deploy, wait for any new index to say Enabled.
  - **Apps Script changes** are not deployed by CI: run `npm run build:apps-script`, then `npm exec -w apps-script clasp -- push`.
