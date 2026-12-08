# Runbook

## One-time setup (user)
1. **GitHub:** create public repo `hireframe`, push this docs pack. Enable secret scanning + push protection, Dependabot, branch protection on `main` (PR required now; add required status checks after M0 CI has run once). *Done:* ruleset `protect-main` requires a PR, blocks force-push and deletion, and requires the `check`, `gitleaks` and `audit` CI jobs (plus `rules` from M1).
2. **Firebase:** new project → upgrade to Blaze → GCP Billing budget alerts at £5 and £10. Enable Google sign-in. Then follow **Firebase setup** below.
3. **Anthropic:** create API key at console.anthropic.com, set a monthly spend limit (e.g. £20).
4. **Reed:** free Jobseeker API key. **Adzuna:** free developer app_id + app_key.
5. **Gmail:** create labels `hireframe/alerts` and `hireframe/done` in the primary account; filters that label job-alert senders (LinkedIn, Wellfound, Work at a Startup, Escape the City, Welcome to the Jungle, Reed, Indeed alerts) `hireframe/alerts`. Keep the second account's filter that auto-forwards `from:jobalerts-noreply@linkedin.com` to the primary; Gmail keeps the original sender, so the primary's filter labels the forwarded copies too. Part G installs the bridge.
6. **Job alerts:** set up LinkedIn/Wellfound/WaaS/WTTJ alerts for the lane titles in `FUNNEL.md`, UK/London, daily.
7. Secrets go into Secret Manager via `firebase functions:secrets:set`. Never paste them into chat or code.

## Firebase setup
Project `hireframe-f6b03`, region **europe-west2 (London)**. Part A and Part B are M1; Part C adds Cloud Functions (M2); Part D adds the job sources (M3); Part E adds the funnel and the schedule (M4); Part F adds the dashboard data (M5); Part G adds the Gmail bridge (M6). Design: ADR-011 (owner allowlist), ADR-014 (deploy), ADR-017 (functions).

### Part A: before the first deploy
1. **Create Firestore.**
   1. Open the Firebase console → **Build → Firestore Database** → **Create database**.
   2. Pick the **Standard** edition and Database ID **(default)**.
   3. Location **europe-west2**. This can never be changed.
   4. Choose **production mode**.
2. **Create Storage.**
   1. Enable the Storage API. In the Google Cloud console, go to **APIs & Services → Library**, search for **Cloud Storage for Firebase API** (`firebasestorage.googleapis.com`) → **Enable**. The deploy service account can't enable APIs, by design.
   2. In the **Firebase** console, go to **Build → Storage** → **Get started** → location **europe-west2** → **production mode**.
   3. Create the bucket here, not in the Cloud Storage console. A bucket made there isn't linked to Firebase, and deploys fail with "Firebase Storage has not been set up".
3. **Register the web app.**
   1. Go to ⚙️ **Project settings → General → Your apps** → click the **</>** (Web) icon.
   2. Nickname `hireframe-web`, and **tick "Also set up Firebase Hosting"**. The app reads its config from Hosting's `/__/firebase/init.json`, so nothing needs copying.
4. **Check authorized domains and the OAuth client.**
   1. Go to **Authentication → Settings → Authorized domains**.
   2. Keep `hireframe-f6b03.web.app` and `hireframe-f6b03.firebaseapp.com`.
   3. Delete `localhost`: local dev uses the emulators.
   4. The app serves Google sign-in from its own host (ADR-012), so the Google OAuth client must also trust `web.app`. In the Google Cloud console, go to **APIs & Services → Credentials**, and under **OAuth 2.0 Client IDs** open **Web client (auto created by Google Service)**.
   5. Under **Authorized JavaScript origins**, add `https://hireframe-f6b03.web.app`.
   6. Under **Authorized redirect URIs**, add `https://hireframe-f6b03.web.app/__/auth/handler` → **Save**. It can take a few minutes to apply.
5. **Create the reCAPTCHA Enterprise key.**
   1. In the Google Cloud console, search for **reCAPTCHA** (enable the API if asked) → **Create key**.
   2. Name `hireframe-web`, platform **Website**.
   3. Domains: `hireframe-f6b03.web.app` and `hireframe-f6b03.firebaseapp.com`.
   4. Leave the **checkbox challenge off**.
   5. Copy the key ID. It's public, not a secret.
6. **Register App Check.** Go to **Build → App Check → Apps** → `hireframe-web` → **reCAPTCHA Enterprise** → paste the key ID → **Save**. **Don't enforce yet.**
7. **Run the deploy identity block in Cloud Shell.** Open Cloud Shell from the Cloud console (the **>_** icon) and paste the block below. It prints the WIF provider and deploy service account names; both are safe to share.
   ```bash
   PROJECT_ID=hireframe-f6b03
   REPO_ID=1396685327   # GitHub repo id for herbianalfa-cloud/hireframe (survives renames)
   gcloud config set project $PROJECT_ID
   PROJECT_NUMBER=$(gcloud projects describe $PROJECT_ID --format='value(projectNumber)')
   gcloud services enable iamcredentials.googleapis.com sts.googleapis.com
   gcloud iam service-accounts create github-deployer --display-name="GitHub Actions deployer"
   SA=github-deployer@$PROJECT_ID.iam.gserviceaccount.com
   for ROLE in roles/firebasehosting.admin roles/firebaserules.admin roles/datastore.indexAdmin \
               roles/firebase.viewer roles/serviceusage.serviceUsageConsumer; do
     gcloud projects add-iam-policy-binding $PROJECT_ID --member="serviceAccount:$SA" --role="$ROLE" --condition=None
   done
   gcloud iam workload-identity-pools create github --location=global --display-name="GitHub"
   gcloud iam workload-identity-pools providers create-oidc hireframe-repo --location=global \
     --workload-identity-pool=github --issuer-uri="https://token.actions.githubusercontent.com" \
     --attribute-mapping="google.subject=assertion.sub,attribute.repository_id=assertion.repository_id,attribute.ref=assertion.ref,attribute.environment=assertion.environment" \
     --attribute-condition="assertion.repository_id=='$REPO_ID' && assertion.ref.startsWith('refs/tags/v') && assertion.environment=='production'"
   gcloud iam service-accounts add-iam-policy-binding $SA --role=roles/iam.workloadIdentityUser \
     --member="principalSet://iam.googleapis.com/projects/$PROJECT_NUMBER/locations/global/workloadIdentityPools/github/attribute.repository_id/$REPO_ID"
   # Lets Storage rules read config/app (cross-service rules).
   gcloud projects add-iam-policy-binding $PROJECT_ID --condition=None \
     --member="serviceAccount:service-$PROJECT_NUMBER@gcp-sa-firebasestorage.iam.gserviceaccount.com" \
     --role="roles/firebaserules.firestoreServiceAgent"
   echo "WIF provider: projects/$PROJECT_NUMBER/locations/global/workloadIdentityPools/github/providers/hireframe-repo"
   echo "Deploy SA:    $SA"
   ```
8. **Set up the GitHub `production` environment.**
   - The owner is the required reviewer, and only `v*` tags may deploy.
   - Environment variables: `GCP_WIF_PROVIDER`, `GCP_DEPLOY_SA`, `VITE_RECAPTCHA_SITE_KEY`. None of these are secrets.

### Part B: first deploy and owner bootstrap
9. **Deploy.** Push tag `v0.1.0` → GitHub **Actions → Deploy → Review deployments → Approve**.
10. **Sign in.** Open `https://hireframe-f6b03.web.app` and sign in with Google. You'll see **"No access"**, which is expected: nobody has access until the next step.
11. **Copy your UID.** Go to **Authentication → Users**. There should be exactly one user, and it should be you. Copy the **User UID**.
12. **Create `config/app`.** Go to **Firestore → Data** → **Start collection** `config` → document ID `app` → add these fields, then save:

    | Field | Type | Value |
    |---|---|---|
    | `ownerUid` | string | your UID |
    | `schemaVersion` | number | `1` |
    | `createdAt` | timestamp | now |
    | `updatedAt` | timestamp | now |
13. **Check the owner view.** Reload the app: you should see the shell.
14. **Check a non-owner.** Sign in with a different Google account in a private window: it should show "No access" only. Then delete that user under **Authentication → Users**.
15. **Close sign-ups and account deletion.**
    1. Go to **Authentication → Settings → User actions**. On this project it's already there. On older projects it only appears after **Upgrade to Identity Platform**.
    2. Untick **Enable create (sign-up)** and **Enable deletion** → **Save**.
    3. A new account now gets "Sign-ups are closed". Deletion is off because the owner account couldn't be re-created while sign-ups are closed.
16. **Enforce App Check.**
    1. Go to **App Check → APIs**.
    2. When Cloud Firestore shows mostly *Verified* requests, **Enforce** it. Then do the same for Cloud Storage.
    3. Reload the app to confirm it still works.

### Part C: Functions (M2)
Before the first deploy with Cloud Functions (`v0.2.0`). Design: ADR-016 (`llm.call()`), ADR-017 (functions build and runtime), ADR-023 (Reset profile). Do these in **Cloud Shell** (the **>_** icon in the Google Cloud console). Every block is safe to paste as is; it prints nothing secret. The deploy account can't change IAM or enable APIs, by design, so everything here is done once by hand.

17. **Pick the project.** Run `gcloud config set project hireframe-f6b03`.
18. **Enable the Functions APIs.** The last three aren't used by the app, but the Firebase CLI checks them before a functions deploy and the deploy account can't enable them itself.
    ```bash
    gcloud services enable cloudfunctions.googleapis.com run.googleapis.com cloudbuild.googleapis.com \
      artifactregistry.googleapis.com secretmanager.googleapis.com firebaseappcheck.googleapis.com \
      eventarc.googleapis.com firebaseextensions.googleapis.com cloudbilling.googleapis.com
    ```
19. **Create the runtime account** the functions run as (instead of the default account, which has Editor):
    `gcloud iam service-accounts create hireframe-fns --display-name="Hireframe functions runtime"`
20. **Grant the runtime account its roles.** First find your bucket name: Firebase console → **Build → Storage**, the name after `gs://` (for example `hireframe-f6b03.firebasestorage.app`). Put it in the first line, then paste the block. `storage.objectUser` lets the functions read uploaded CVs and delete them for **Reset profile**. It's the narrowest built-in role that can delete (ADR-023).
    ```bash
    BUCKET=hireframe-f6b03.firebasestorage.app   # replace with the name from the console if different
    PROJECT_ID=hireframe-f6b03
    FNS=hireframe-fns@$PROJECT_ID.iam.gserviceaccount.com
    for ROLE in roles/datastore.user roles/firebaseappcheck.tokenVerifier; do
      gcloud projects add-iam-policy-binding $PROJECT_ID --member="serviceAccount:$FNS" --role="$ROLE" --condition=None
    done
    gcloud storage buckets add-iam-policy-binding gs://$BUCKET --member="serviceAccount:$FNS" --role=roles/storage.objectUser
    ```
21. **Check the Anthropic secret's name.** The key is already in Secret Manager. Run
    `gcloud secrets describe ANTHROPIC_API_KEY --format='value(name)'`
    It must print a path ending in `/secrets/ANTHROPIC_API_KEY` (exact spelling; the code reads that name). If it's spelled differently, create a new secret with this exact name rather than renaming (secrets can't be renamed).
22. **Let only the runtime account read the key.**
    ```bash
    PROJECT_ID=hireframe-f6b03
    FNS=hireframe-fns@$PROJECT_ID.iam.gserviceaccount.com
    gcloud secrets add-iam-policy-binding ANTHROPIC_API_KEY --member="serviceAccount:$FNS" \
      --role=roles/secretmanager.secretAccessor
    ```
23. **Give the deploy account its new roles.** Besides deploying as `hireframe-fns`, the deploy must be allowed to act as two Google-managed accounts. The Firebase CLI pre-checks the App Engine default account. Cloud Build builds the functions as the default compute account, which keeps the deployer's grant; ADR-060 makes it build-only and there is no dedicated build account.
    ```bash
    PROJECT_ID=hireframe-f6b03
    PROJECT_NUMBER=$(gcloud projects describe $PROJECT_ID --format='value(projectNumber)')
    SA=github-deployer@$PROJECT_ID.iam.gserviceaccount.com
    FNS=hireframe-fns@$PROJECT_ID.iam.gserviceaccount.com
    gcloud projects add-iam-policy-binding $PROJECT_ID --member="serviceAccount:$SA" --role=roles/cloudfunctions.developer --condition=None
    gcloud iam service-accounts add-iam-policy-binding $FNS --member="serviceAccount:$SA" --role=roles/iam.serviceAccountUser
    gcloud secrets add-iam-policy-binding ANTHROPIC_API_KEY --member="serviceAccount:$SA" --role=roles/secretmanager.viewer
    for TARGET in $PROJECT_ID@appspot.gserviceaccount.com $PROJECT_NUMBER-compute@developer.gserviceaccount.com; do
      gcloud iam service-accounts add-iam-policy-binding $TARGET \
        --member="serviceAccount:$SA" --role=roles/iam.serviceAccountUser
    done
    ```
24. **Create the image repository with a cleanup policy**, so the deploy doesn't stop to ask for one (ADR-017):
    ```bash
    cat > cleanup.json <<'JSON'
    [{"name": "firebase-functions-cleanup", "action": {"type": "Delete"}, "condition": {"tagState": "any", "olderThan": "86400s"}}]
    JSON
    gcloud artifacts repositories create gcf-artifacts --repository-format=docker --location=europe-west2 \
      --description="Cloud Functions images"
    gcloud artifacts repositories set-cleanup-policies gcf-artifacts --location=europe-west2 --policy=cleanup.json
    rm cleanup.json
    ```
    If `create` says the repository already exists, just run the `set-cleanup-policies` line.
25. **Check that Storage rules can read Firestore.** Storage rules read `config/app` to find the owner, which needs the Storage service agent to have `roles/firebaserules.firestoreServiceAgent`. Part A step 7 grants it, but on this project it was missing at the v0.2.1 deploy and had to be granted by hand. This should print the role once:
    ```bash
    PROJECT_ID=hireframe-f6b03
    PROJECT_NUMBER=$(gcloud projects describe $PROJECT_ID --format='value(projectNumber)')
    AGENT=service-$PROJECT_NUMBER@gcp-sa-firebasestorage.iam.gserviceaccount.com
    gcloud projects get-iam-policy $PROJECT_ID --flatten='bindings[].members' \
      --filter="bindings.role=roles/firebaserules.firestoreServiceAgent AND bindings.members:$AGENT" \
      --format='value(bindings.role)'
    ```
    If it prints nothing, grant it:
    `gcloud projects add-iam-policy-binding $PROJECT_ID --condition=None --member="serviceAccount:$AGENT" --role=roles/firebaserules.firestoreServiceAgent`
26. **Check the Anthropic limit.** In the Anthropic console, the monthly spend limit should still be set (One-time setup step 3).
27. **Deploy.** Merge the PR, push the tag, then **Actions → Deploy → Review deployments → Approve**. If it fails with a 403, see Recovery.
28. **Let the browser call each new callable** (once per callable, after its first deploy). The Firebase CLI tries to make a new callable publicly invocable, but the deploy account can't set IAM, so the function stays private. The browser then gets a 403, which shows as a CORS error. Public invocation is safe: every callable still enforces App Check and checks the owner UID.
    ```bash
    for FN in parseCv addFact resetProfile scanNow rescore ingestEmailJobs lookup getDigest application deleteAllData; do
      gcloud functions add-invoker-policy-binding $FN --region=europe-west2 --member=allUsers --project=hireframe-f6b03
    done
    ```
    Running it again for an existing callable changes nothing. When a later milestone adds a callable, add its name to this list. `lookup` (M6, 6B) is a callable like the others. `application` (M7, 7D) is a callable like the others. `deleteAllData` (M8, 8B) is a callable like the others (Part J step 99). `ingestEmailJobs` (M6) and `getDigest` (M7B) are HTTPS functions, not callables: Apps Script gets a 403 without this binding. Public invocation is safe, because the request's HMAC is checked first (Part G).
29. **Check the functions.** Firebase console → **Build → Functions**: `parseCv`, `addFact` and `resetProfile` (and `scanNow` from M3) are listed in `europe-west2`.
30. **Seed your criteria.** Open the app → **Criteria** → **Start from default criteria**. Change one value and save: it should say "Saved as version 2".
31. **Read your CV.** **Profile** → upload your master CV (PDF or .docx, up to 5 MB) and wait for the summary. You should see **at least 60 facts**, each stating one claim and showing where it came from.
32. **Check versioning.** Edit one fact, then open its **History**: v1 and v2 are both there. Add an **Evidence link** (https only) while you're there.
33. **Check the merge.**
    1. Upload the same file again: it says it's the same file, nothing is read, and `usage/{yyyy-mm}` doesn't change.
    2. Upload the same CV in the other format (.docx if you used PDF): the summary says 0 added and 0 flagged, or very close.
    3. To try a flagged change, upload a copy with one bullet reworded and **Accept change**: its history shows "Accepted proposed change".
34. **Check Remove upload** on the reworded copy from step 33: the dialog previews the counts, the row then shows **Removed**, and the facts it added are under **Archived**.
35. **Add a fact from a note**, for example "Finished a SQL course on window functions".
36. **Check the meter.** Firestore → `usage/{yyyy-mm}`: `spendPence` roughly matches the calls so far, and `reservations` is empty.

To change the cap or the exchange rate later, add `monthlyCapPence` (number, pence) or `fxUsdToGbp` (number) to `config/app` in the Firestore console (ADR-016).

**Upgrading a v0.2.1 project to v0.2.2.** Before tagging:
1. Run step 23 again; only the compute-account line is new.
2. Swap the runtime account's bucket role (replace the bucket name if yours differs):
   ```bash
   BUCKET=hireframe-f6b03.firebasestorage.app
   FNS=hireframe-fns@hireframe-f6b03.iam.gserviceaccount.com
   gcloud storage buckets add-iam-policy-binding gs://$BUCKET --member="serviceAccount:$FNS" --role=roles/storage.objectUser
   gcloud storage buckets remove-iam-policy-binding gs://$BUCKET --member="serviceAccount:$FNS" --role=roles/storage.objectViewer
   ```
3. Do step 25.

Then deploy (step 27), do step 28 for `resetProfile`, and steps 33–34. To clean up the duplicates from the v0.2.1 re-upload, use **Remove upload** on the second upload, or **Reset profile** (Profile → Danger zone) and upload once more.

### Part D: Sources (M3)
Before the `v0.3.0` deploy. Design: ADR-025 (robots.txt and keyed APIs), ADR-029 (ingest and `scanNow`), ADR-031 (watchlist). The Reed and Adzuna keys are already in Secret Manager.

**A. Reed terms (optional)**
37. If your Reed sign-up email or developer page shows API terms, paste **only** the clauses about rate limits, attribution and permitted use into the PR or chat. **Never paste the key.** Without them, ADR-025's conservative budget (≤ 30 calls per scan, ≤ 300 a day) stays the basis.

**B. Check the secrets and grant access** (Cloud Shell, the **>_** icon)
38. Check the exact names; the code reads these spellings. Each line should print a path ending in the secret's name:
    ```bash
    gcloud config set project hireframe-f6b03
    for S in REED_API_KEY ADZUNA_APP_ID ADZUNA_APP_KEY; do gcloud secrets describe $S --format='value(name)'; done
    ```
    If one is spelled differently, create a new secret with the exact name (secrets can't be renamed).
39. Let the functions read the keys, and let the deployer see them. Paste this block; it prints nothing secret.
    ```bash
    PROJECT_ID=hireframe-f6b03
    gcloud config set project $PROJECT_ID
    FNS=hireframe-fns@$PROJECT_ID.iam.gserviceaccount.com
    SA=github-deployer@$PROJECT_ID.iam.gserviceaccount.com
    for S in REED_API_KEY ADZUNA_APP_ID ADZUNA_APP_KEY; do
      gcloud secrets add-iam-policy-binding $S --member="serviceAccount:$FNS" --role=roles/secretmanager.secretAccessor
      gcloud secrets add-iam-policy-binding $S --member="serviceAccount:$SA" --role=roles/secretmanager.viewer
    done
    ```
40. *(Optional, for local live scans)* Add three lines to `functions/.secret.local` (gitignored): `REED_API_KEY=…`, `ADZUNA_APP_ID=…`, `ADZUNA_APP_KEY=…`.

**C. Curate the watchlist** (about 30–45 minutes; ADR-031)
41. Open `tmp/watchlist-candidates.csv` in a spreadsheet app. It's a draft of well-known London/UK B2B SaaS companies and startups, all unverified. Delete rows you don't want, add companies you know (name, domain, hq), and paste a careers or job-board link in `careersUrl` where you have one. Save as CSV.
42. In the terminal run `node scripts/detect-ats.ts tmp/watchlist-candidates.csv`. It asks only the official job-board APIs (Greenhouse, Lever, Ashby, Workable), 1 request per second per site, so it takes several minutes. It never opens careers pages.
43. Open `tmp/watchlist-review.csv`. Each row has a `status`:
    - `confirmed`: exactly one board with open jobs, and its own name matches the company exactly. `decision` is already `keep`.
    - `review`: a board was found, but its name can't be confirmed, or there's more than one. Click `board_url`, check it's the right company and that it hires in the UK, then type `keep` (use this board), `keep-none` (keep the company, no board) or `drop`.
    - `not-found`: no board. Type `keep-none` to keep the company for matching aggregator jobs, or leave it blank to leave it out.
    - `unchecked`: a probe failed (usually Workable rate-limiting, see `failed_probes`), so "no board" isn't known. Later, run `node scripts/detect-ats.ts --recheck tmp/watchlist-review.csv`: it re-detects only the unchecked rows and merges them in, keeping your decisions and any columns you added (the previous file is saved as `.bak`). Or decide the row yourself.
44. Run `node scripts/detect-ats.ts --write tmp/watchlist-review.csv`. It writes `packages/shared/src/watchlist-seed.ts`, or lists the rows that still need a decision. Commit the seed.

**D. Try it locally**
45. Run `npm run dev`, sign in as **Dev Owner**, open **System** and click **Scan now**. Every source runs against fake APIs. The fake Acme "Product Analyst" posting merges into the seeded LinkedIn-alert job, and Senior and Junior roles at the same company stay separate.
46. Click **Scan now** again straight away. It says the last scan finished moments ago and skips. After 30 seconds, scan again: **0 new**, everything counted as known.
47. *(Optional)* `LIVE=1 npm run dev` scans the real public boards with the real seed into the emulator. Nothing reaches production.

**E. Deploy `v0.3.0`**
48. Merge the PR, push tag `v0.3.0`, then **Actions → Deploy → Review deployments → Approve**.
49. **Let the browser call `scanNow`** (new callable). In Cloud Shell:
    `gcloud functions add-invoker-policy-binding scanNow --region=europe-west2 --member=allUsers --project=hireframe-f6b03`
    If the deploy job failed at the IAM step for `scanNow`, open that run in GitHub Actions and click **Re-run failed jobs** (approve again if asked).
50. Open the app on your phone → **System** → **Scan now**. It takes 1–3 minutes. Every source card should be **OK**, or show why not.
51. In Firestore, check `jobs` has documents with `stage: s0`, `runs` has one `succeeded` or `partial` run, and `sources/adzuna.quota.dayCount` is 20 or less.
52. If a source breaks later, add `disabledSources` (an array of strings, e.g. `adzuna`) to `config/app` in the console. It's off from the next scan, with no deploy.

### Part E: Funnel (M4)
Before the `v0.4.0` deploy. Design: ADR-032 (run budget), ADR-033 (S1 and work rights), ADR-034 (scores), ADR-035 (S3 and caching), ADR-036 (evals), ADR-037 (`scheduledScan` and `rescore`). Cloud Shell is the **>_** icon in the Google Cloud console; every block prints nothing secret.

**A. Before the deploy**
53. **Check your Anthropic rate limits.** console.anthropic.com → **Settings → Limits**. Note the requests per minute for Claude Haiku 4.5 and Claude Sonnet 5.5. The funnel starts at most 45 a minute on Haiku and 20 on Sonnet. If yours are lower, add `triageRpm` and `deepReadRpm` (numbers) to a `funnel` map in `config/app` (step 72), or tell Claude the numbers (never a key).
54. **Turn on Cloud Scheduler and let the deploy account create the schedule.** The deploy account can't enable APIs or change IAM, so paste this in Cloud Shell:
    ```bash
    PROJECT_ID=hireframe-f6b03
    gcloud config set project $PROJECT_ID
    gcloud services enable cloudscheduler.googleapis.com
    SA=github-deployer@$PROJECT_ID.iam.gserviceaccount.com
    gcloud projects add-iam-policy-binding $PROJECT_ID --condition=None \
      --member="serviceAccount:$SA" --role=roles/cloudscheduler.admin
    ```
55. **Check the Anthropic spend limit** is still set (One-time setup step 3). No new secrets are needed: the runtime account can already read all four keys.

**B. Label the golden set** (about 40 minutes, on your laptop)
56. In the repo folder, run `node scripts/eval-labels.ts export`. It writes `tmp/golden-labels.csv`.
57. Open `evals/README.md` and read the fake candidate's summary (Alex Example).
58. Open the CSV in a spreadsheet. For each row, type one of `apply`, `near_miss`, `wildcard`, `skip` in the `verdict` column, judged for that candidate. Add a short `note` if you like. Save as CSV.
59. Run `node scripts/eval-labels.ts import tmp/golden-labels.csv`. It lists the rows where your label differs from the case's design. Re-read those; keep yours if you still agree.
60. Make sure `functions/.secret.local` has `ANTHROPIC_API_KEY=…` (Local setup step 8). Never paste the key into chat.
61. Run `LIVE=1 npm run eval`. It costs about £0.40 and prints agreement, the confusion matrix and cost. If agreement is under 80%, the prompts or rubric need tuning, never your labels. Once it passes, run `npm run eval -- --update-baseline`, then commit `evals/golden.jsonl`, `evals/recordings.jsonl` and `evals/baseline.json` (or ask Claude to).

**C. Try it locally**
62. Run `npm run dev` and sign in as **Dev Owner**. The fake CV's facts and a work-rights setting are already seeded; **Profile → Work rights** shows the setting.
63. **System → Scan now.** The run row shows S1/S2/S3 counts and cost. In the emulator UI (http://127.0.0.1:4000 → Firestore → `jobs`), jobs have a `verdict`, a `reason` or a `skip.ruleId`.
64. **Criteria** → change one threshold → **Save** → **Re-score last 14 days**. It reports the jobs re-scored without AI; a `rescore` run appears on System, and re-judged jobs carry the new `criteriaVersion`.

**D. Deploy `v0.4.0`**
65. Merge the PR, push tag `v0.4.0`, then **Actions → Deploy → Review deployments → Approve**.
66. **Wait for the new indexes.** Firebase console → **Firestore → Indexes**: all three new indexes on `jobs` must say **Enabled** (a few minutes) before the first scan.
67. **Let the browser call `rescore`** (new callable):
    `gcloud functions add-invoker-policy-binding rescore --region=europe-west2 --member=allUsers --project=hireframe-f6b03`
68. **Let the scheduler start `scheduledScan`.** In Cloud Shell, bind the runtime account explicitly (it must be the only invoker, see Recovery):
    ```bash
    PROJECT_ID=hireframe-f6b03
    FNS=hireframe-fns@$PROJECT_ID.iam.gserviceaccount.com
    gcloud functions add-invoker-policy-binding scheduledScan --region=europe-west2 --member=serviceAccount:$FNS --project=$PROJECT_ID
    ```
    Then in the Google Cloud console open **Cloud Scheduler** (region europe-west2), open the job whose name contains `scheduledScan`, check that **Auth** shows `hireframe-fns`, and click **Force run**. Within 10 minutes the app's **System** screen shows a run marked "Scheduled". If the job's last result says `PERMISSION_DENIED`, the binding is missing (see Recovery).
69. In the app: **Profile → Work rights**. Pick yours (and the end date, if time-limited) and save. Until you do, right-to-work wording is flagged, never skipped.
70. On your phone: **System → Scan now**. It takes 3–8 minutes; check the stage counts and cost. In Firestore, `usage/{yyyy-mm}.reservations` is empty afterwards.
71. Next weekday after 07:30, check that a "Scheduled" run is there.
72. *(Optional)* To tune limits without a deploy, add a map `funnel` to `config/app` with any of `runBudgetPence`, `s1MaxJobs`, `s2MaxJobs`, `s3MaxJobs`, `triageRpm`, `deepReadRpm`, `reedHydratePerRun` (numbers). Raising `monthlyCapPence` raises the per-run budget automatically. An invalid map is ignored (and logged), never fatal.

### Part F: Dashboard data (M5, PR 2 session 1)
Before the `v0.5.0` deploy. Design: ADR-038 (job actions, feedback, agreement), ADR-025 addendum (attribution). This session adds data and services only; the screens come next.
73. **Run the rules tests.** In the repo folder, run `npm run test:rules` (needs Java 21). All tests pass, including `tests/rules/jobs.rules.test.ts`.
74. *(Optional)* **Choose the agreement window and target.** The defaults are 14 days and 85% (`AGREEMENT_DAYS`, `AGREEMENT_TARGET` in `packages/shared/src/metrics.ts`). Tell Claude if you want different ones.
75. **Before the `v0.5.0` deploy**, the six new `jobs` indexes build after deploy; the dashboard queries fail with "requires an index" until each says **Enabled** (Firestore → Indexes). The screens' own steps follow in the next session.

### Part G: Gmail bridge (M6, PR 6A)
Design: ADR-046 (transport and signing), ADR-047 (parsing), ADR-048 (the lock and needs-description). Do 76 to 78 before the `v0.6.0` tag, which is merged only **after the Wed 7 Oct 17:30 scheduled run has finished** (System shows it), so that run still measures the intake without alert volume. The rest follow the deploy.

76. **Create the HMAC secret** (G1), in Cloud Shell. Generate it there; never paste it into chat or a file in the repo:
    ```bash
    gcloud config set project hireframe-f6b03
    printf '%s' "$(openssl rand -hex 32)" | gcloud secrets create INGEST_HMAC_SECRET --data-file=- --replication-policy=automatic
    ```
    Then let only the runtime account read it, and the deployer see it (the Part C pattern):
    ```bash
    gcloud secrets add-iam-policy-binding INGEST_HMAC_SECRET --member=serviceAccount:hireframe-fns@hireframe-f6b03.iam.gserviceaccount.com --role=roles/secretmanager.secretAccessor
    gcloud secrets add-iam-policy-binding INGEST_HMAC_SECRET --member=serviceAccount:github-deployer@hireframe-f6b03.iam.gserviceaccount.com --role=roles/secretmanager.viewer
    ```
77. **Check the invoker on `scheduledScan`** (G2). The bundle changes, so the deploy rewrites the invoker unless it is exact (Recovery, and Part E step 68):
    ```bash
    gcloud scheduler jobs describe firebase-schedule-scheduledScan-europe-west2 --location=europe-west2 --format='value(schedule,timeZone,httpTarget.oidcToken.serviceAccountEmail)'
    gcloud run services get-iam-policy scheduledscan --region=europe-west2 --flatten='bindings[].members' --filter='bindings.role:roles/run.invoker' --format='value(bindings.members)'
    ```
    The first must print `30 7,17 * * 1-5`, `Europe/London` and `hireframe-fns@…`; the second **only** `serviceAccount:hireframe-fns@…`. Otherwise fix it with Recovery first.
78. **Merge and deploy** (G3), not before the Wed 7 Oct 17:30 run has finished: merge 6A, push `v0.6.0`, approve the deploy (Part C step 27).
79. **TTL policies** (G4). Firestore → **TTL** shows `nonces.expireAt` and `alertMessages.expireAt` as **Serving**. If either is missing (the deploy account can't always apply `fieldOverrides`):
    ```bash
    gcloud firestore fields ttls update expireAt --collection-group=nonces --enable-ttl
    gcloud firestore fields ttls update expireAt --collection-group=alertMessages --enable-ttl
    ```
    Until they exist, spent nonces and old message records accumulate; they are tiny and harmless (an expired nonce is rejected by its timestamp anyway).
80. **Invoker binding** (G5) for the new HTTPS function: Part C step 28's loop now includes `ingestEmailJobs`. Run it, or just this one:
    ```bash
    gcloud functions add-invoker-policy-binding ingestEmailJobs --region=europe-west2 --member=allUsers --project=hireframe-f6b03
    ```
    If the deploy failed with "Failed to set invoker function ingestEmailJobs", run this and re-run the deploy.

    **Every new non-callable HTTPS function** (one that isn't `onCall`, like `ingestEmailJobs`) needs a temporary `roles/cloudfunctions.admin` grant on the deploy account for its first deploy, because the Firebase CLI sets the function's invoker policy then and `roles/cloudfunctions.developer` can't. Grant it before the deploy and remove it straight after:
    ```bash
    SA=github-deployer@hireframe-f6b03.iam.gserviceaccount.com
    gcloud projects add-iam-policy-binding hireframe-f6b03 --member="serviceAccount:$SA" --role=roles/cloudfunctions.admin --condition=None
    # run the deploy, then:
    gcloud projects remove-iam-policy-binding hireframe-f6b03 --member="serviceAccount:$SA" --role=roles/cloudfunctions.admin --condition=None
    ```
    Later deploys of the same function don't need it.
81. **Apps Script** (G6). In the repo folder: `npm run build:apps-script`, then `npm exec -w apps-script clasp login` (your Google account), `npm exec -w apps-script clasp -- create --type standalone --rootDir build` once (the workspace is the working directory, so the root is `build`, not `apps-script/build`; it writes the gitignored `apps-script/.clasp.json`, and the committed `.clasp.json.example` shows its shape), then `npm exec -w apps-script clasp -- push`. Open the project in the Apps Script editor by its script ID (`https://script.google.com/home/projects/<scriptId>/edit`, the ID is in `.clasp.json`), not from the Apps Script project list. In the Apps Script editor: **Services → Gmail API** on. **Project Settings → Script Properties:** `HIREFRAME_INGEST_URL` (the function URL, from the Firebase console → Functions) and `HIREFRAME_HMAC_SECRET`. For the secret, in Cloud Shell run `gcloud secrets versions access latest --secret=INGEST_HMAC_SECRET` and copy it straight into the property; don't paste it anywhere else. Run `setup` once and accept the scopes (read and change mail labels, send to external services, manage triggers). Run `run` once by hand.
82. **Gmail labels and filters** (G7). The labels `hireframe/alerts` and `hireframe/done` exist in the primary account (One-time setup step 5). A filter `from:jobalerts-noreply@linkedin.com` → apply `hireframe/alerts`, plus one for each other alert sender you use. On the second account, keep the filter that auto-forwards LinkedIn alerts to the primary.
83. **Check it** (G8). First, in Gmail's search box, type `label:hireframe/alerts` and confirm it lists the messages you labelled: `hireframe/alerts` is a nested label (a `hireframe` parent), and the script's query is exactly that text, so if the search finds nothing the script will find nothing either. Then label one real alert `hireframe/alerts`, choosing one whose text contains a `·` or a `£` (most LinkedIn and Wellfound alerts do): the signed bytes and the sent bytes must agree on non-ASCII text, and only a real alert proves it end to end. Run `run` in the editor. **System → Sources → Gmail alerts** shows the ingest (emails, jobs new and merged), and the message is under `hireframe/done`. After the next scan, those jobs have been through S1 and S2, and the LinkedIn ones end at **Waiting for a description** (the count is on System next to Jobs stored). If a message stays under `hireframe/alerts`, see Recovery.

### Part H: Lookup (M6, PR 6B)

84. **Before the tag, repeat the invoker check on `scheduledScan`** (Part G step 77, H1): the bundle changes, so the deploy rewrites the invoker unless it is exact. Only then merge and tag `v0.6.2` (`v0.6.1` was funnel intake PR B).
85. **Invoker binding for `lookup`** (H3), after its first deploy: Part C step 28's loop includes it. Or just this one:
    ```bash
    gcloud functions add-invoker-policy-binding lookup --region=europe-west2 --member=allUsers --project=hireframe-f6b03
    ```
    Public invocation is safe: the callable enforces App Check and the owner check.
86. **The new index** (H4). Firestore → Indexes: `jobs (next, addedAt desc)` says **Enabled** before the next scheduled run. Until it does, the user-added-first read fails; the stage logs `funnel.failed` with `step: queued_added` and reads the usual order instead.
87. **Optional: the daily Lookup cap** (H7). Lookup spends at most 25p a day by default. To change it, add `lookup: { dailyCapPence: 40 }` to `config/app` in the console (like `funnel` and `alerts`; a typo is ignored and the default applies).
88. **On your phone** (H5). Open **Lookup** and paste a LinkedIn link from one of your alerts, then **Check**: it says **Seen**, with the verdict (or its state), the stage it stopped at and the dates; **Open job** opens the sheet. Now open a LinkedIn search results page on your laptop, select all, copy, and paste it into the same box: the preview lists the jobs (the ones Hireframe has seen are marked and can't be ticked) and **Add n jobs** judges the ticked ones at once. Open the posting of one that says it needs a description (**Open on LinkedIn** under **Waiting for a description**), copy its text, **Paste description** → **Judge**: it ends with a verdict. **Today** now shows **Added by you** under the three lists, and **Jobs → Added by you** lists them all. If the preview shows 0 jobs from a page you copied, send Claude the page with the company names and titles replaced by fake ones (never the raw copy), so the parser can be fixed.
89. **Speed and accessibility** (H6), on your laptop in Chrome, signed in. **DevTools** (⌥⌘I) → **Network** → **Fast 4G**; **Performance** → ⚙️ → CPU **4× slowdown**. With **Disable cache** off, reload **Today** 5 times; after each, run `performance.getEntriesByName('hf:usable')[0].duration` in the Console. Record the median: from v0.8.1 this lab number **does not gate** (ADR-061); the phone measure in step 97 does. After the 5 reloads, also run `console.table(performance.getEntries().filter(m => m.name.startsWith('hf:')).map(m => ({ name: m.name, ms: Math.round(m.startTime + m.duration), ...m.detail })).sort((a, b) => a.ms - b.ms))` and paste the table from the last reload (the marks show which step is slow; expect `hf:today-mount` less than 100 ms after `hf:owner`, and `hf:firebase` within about 60 ms of `hf:boot`). **From v0.7.0 `hf:usable` means the Apply list is filled; the summary bar's counts no longer gate it (ADR-051), so v0.7.0 numbers are not comparable with v0.6.x. Record both.** The summary bar and Added by you load after that mark, so they should not move the number; if it does, compare with Today when nothing has been added. Then **Lighthouse** (Mobile, **Accessibility** only, **Clear storage** off) on **Lookup**, **Today** and **Jobs**: each ≥ 95. Paste the numbers in the chat.
90. **Locally**, `npm run dev` seeds two Lookup-added jobs (one with a verdict, one waiting for a description), so Today shows **Added by you** and Lookup lists one job under **Waiting for a description**. Paste `https://www.linkedin.com/jobs/view/4012345678` (the seeded LinkedIn alert job) to see **Seen**, and `https://www.linkedin.com/jobs/view/4012345680` (the seeded alert job without a description) to see it waiting. Judging a pasted description uses the fake LLM unless `LIVE=1`.

### Part I: Application pipeline and digest (M7)
Design: `docs/plans/m7-plan.md`, ADR-052 (digest), ADR-055 (pipeline). Steps I3 to I5 belong to PR 7B (`v0.7.1`), steps I6 and I7 to PR 7D (`v0.7.3`). I1 and I2 are the invoker check (step 77) and the step 89 measure, repeated with each tag.

91. **Deploy `getDigest` and give it its invoker** (I3). A new non-callable HTTPS function needs the temporary `cloudfunctions.admin` grant for its first deploy (Part G step 80). Run all of this in Cloud Shell, with the deploy account `github-deployer`, project `hireframe-f6b03`, region `europe-west2`.
    1. Before the tag, repeat the invoker check on `scheduledScan` (Part G step 77): the bundle changes, so the deploy rewrites the invoker unless it is exact.
    2. Save the deploy account's current roles, then grant, then merge the 7B PR and push `v0.7.1`, and approve the deploy (Part C step 27):
       ```bash
       SA=github-deployer@hireframe-f6b03.iam.gserviceaccount.com
       gcloud config set project hireframe-f6b03
       gcloud projects get-iam-policy hireframe-f6b03 --flatten='bindings[].members' --filter="bindings.members:serviceAccount:$SA" --format='value(bindings.role)' | sort > /tmp/roles-before.txt
       cat /tmp/roles-before.txt
       gcloud projects add-iam-policy-binding hireframe-f6b03 --member="serviceAccount:$SA" --role=roles/cloudfunctions.admin --condition=None
       ```
       If Cloud Shell reconnects between this step and step 5, `/tmp` may be empty. So also paste the `roles-before` list that `cat` printed into a note (or the chat) now.
    3. After the deploy finishes (or if it failed with "Failed to set invoker function getDigest", run this and re-run it), bind the invoker, then remove the grant:
       ```bash
       SA=github-deployer@hireframe-f6b03.iam.gserviceaccount.com
       gcloud functions add-invoker-policy-binding getDigest --region=europe-west2 --member=allUsers --project=hireframe-f6b03
       gcloud projects remove-iam-policy-binding hireframe-f6b03 --member="serviceAccount:$SA" --role=roles/cloudfunctions.admin --condition=None
       ```
       Public invocation is safe: the HMAC is the authentication, and a request without a valid signature gets a 401 and writes nothing.
    4. Read the function URL and check that an unsigned request is refused with a 401 (a 403 means the invoker binding is missing):
       ```bash
       SA=github-deployer@hireframe-f6b03.iam.gserviceaccount.com
       gcloud functions describe getDigest --region=europe-west2 --gen2 --format='value(serviceConfig.uri)'
       curl -s -o /dev/null -w '%{http_code}\n' -X POST -H 'content-type: application/json' -d '{}' "$(gcloud functions describe getDigest --region=europe-west2 --gen2 --format='value(serviceConfig.uri)')"
       ```
    5. Check that the deploy account's roles are exactly what they were. Save them again and compare with the list from step 2:
       ```bash
       SA=github-deployer@hireframe-f6b03.iam.gserviceaccount.com
       gcloud projects get-iam-policy hireframe-f6b03 --flatten='bindings[].members' --filter="bindings.members:serviceAccount:$SA" --format='value(bindings.role)' | sort > /tmp/roles-after.txt
       diff /tmp/roles-before.txt /tmp/roles-after.txt
       ```
       `diff` must print nothing. If `/tmp/roles-before.txt` is gone, compare `roles-after.txt` with the list you pasted in step 2, and check that `roles/cloudfunctions.admin` is not in it.
92. **Push the mailer and install the triggers** (I4). In the repo folder:
    ```bash
    npm run build:apps-script
    npm exec -w apps-script clasp -- push
    ```
    `clasp push` asks to overwrite the manifest because the scopes changed: accept. Then, in the Apps Script editor (open it by its script ID, as Part G step 81):
    1. **Project Settings → Script Properties:** add `HIREFRAME_DIGEST_URL`, the URL from step 91.4 (nothing else is new: the mailer reuses `HIREFRAME_HMAC_SECRET`, and it needs no email address, because it mails the account the script runs as).
    2. Select `setup` and **Run** once. Google asks you to accept two new permissions, **send email as you** and **see your email address**; accept. `setup` adds the two digest triggers and leaves `run`'s as it is. Open **Triggers** and check that there are exactly three: `run` (every 30 minutes), `digestMorning` (daily, 7am to 8am) and `digestFallback` (daily, 8am to 9am). If one is missing or doubled, delete the extra by hand in **Triggers** and run `setup` again; no handler does it for you.
    3. Select `digestNow` and **Run**. Check **Executions** says Completed, and that its log has a `digest.now` line whose `isoWeekday` is today's weekday in London (1 is Monday, 7 is Sunday): that proves the mailer reads the London weekday correctly. Check that the email arrives in your own inbox (not Spam) with the subject `Hireframe <day>: …`. If today's morning run hasn't happened yet (or it is the weekend) you get the in-progress or missing notice, which proves the path too. `digestNow` ignores the weekday and the `lastDigestDay` property, so run it as often as you like.
    4. If `digestNow` fails: a Script Property error is a missing `HIREFRAME_DIGEST_URL`; a mail error "Authorization is required" means the new permissions weren't accepted (run `setup` again and accept); an email "Hireframe digest unavailable (http_401)" means the secrets differ (Recovery, Gmail bridge), `http_403` the missing invoker (step 91.3), `network_error` a wrong URL.
93. **The next weekday** (I5). Between 07:35 and 08:05 the 07:50 digest arrives, or, if the 07:30 scan was still running or the first request failed (the log says `digest.request_failed`), the 08:20 one arrives (with an in-progress notice if the scan still hadn't finished). In **Executions**, `digestMorning` shows `digest.sent` or `digest.skipped` in its log, never a failure. The email's links open the app on the job. If nothing arrives by 08:45, see Recovery. Report to Claude which of the two arrived and when.

94. **Deploy the pipeline** (I6, `v0.7.3`). It adds one callable (`application`), one scheduled function (`generateCvs`), and two indexes on `applications`. In Cloud Shell, project `hireframe-f6b03`, region `europe-west2`:
    1. **Before the tag, repeat the invoker check on `scheduledScan`** (Part G step 77): the bundle changes, so the deploy rewrites the invoker unless it is exact. Only then merge the 7D PR, push `v0.7.3` and approve the deploy (Part C step 27). The deploy folder now has a `chunks/` directory beside `index.js`; that is expected.
    2. **Wait for the two new indexes.** Firebase console → **Firestore → Indexes**: both new `applications` indexes must say **Enabled** before you open Pipeline (a few minutes). They are `stage` ascending with `stageAt` descending (the stage lists), and `stage` ascending with `updatedAt` descending (the Applied list). Until each is Enabled, its list shows "Couldn't load these applications" and the logs say "requires an index".
    3. **Let the browser call `application`** (new callable, Part C step 28, whose list now includes it):
       ```bash
       gcloud functions add-invoker-policy-binding application --region=europe-west2 --member=allUsers --project=hireframe-f6b03
       ```
       Public invocation is safe: it enforces App Check and checks the owner UID. Until it runs, **Start application** fails in the browser with a CORS error.
    4. **Bind the scheduler invoker for `generateCvs`** (new scheduled function; the Part E step 68 pattern). It must be exactly `hireframe-fns`:
       ```bash
       PROJECT_ID=hireframe-f6b03
       FNS=hireframe-fns@$PROJECT_ID.iam.gserviceaccount.com
       gcloud functions add-invoker-policy-binding generateCvs --region=europe-west2 --member=serviceAccount:$FNS --project=$PROJECT_ID
       gcloud scheduler jobs describe firebase-schedule-generateCvs-europe-west2 --location=europe-west2 --format='value(schedule,timeZone,httpTarget.oidcToken.serviceAccountEmail)'
       gcloud run services get-iam-policy generatecvs --region=europe-west2 --flatten='bindings[].members' --filter='bindings.role:roles/run.invoker' --format='value(bindings.members)'
       ```
       The scheduler job must print `*/10 7-23 * * *`, `Europe/London` and `hireframe-fns@…`, and the policy **only** `serviceAccount:hireframe-fns@…`. If the first deploy said "Failed to set invoker function generateCvs" and the job doesn't exist, use the Recovery entry "generateCvs has no schedule". This is the second of the three free Cloud Scheduler jobs.
    5. **Check the functions.** **Build → Functions** lists `application` and `generateCvs` in `europe-west2`; `generateCvs` shows 540 s, 1 GiB and max instances 1.
95. **Try one real application** (I7). In the app:
    1. **Profile → CV header:** set your name and email (and phone, location, links if you want them on the CV) and save. Without it, the application stops at **Chosen** and says: "Your CV header is missing or can’t be used. Add your name and email on Profile, then retry."
    2. Open an Apply job that has a full read and press **Start application**. It goes to **Needs your input** if the posting asks for things your profile doesn't show: answer or skip each question (an answer becomes a fact on Profile, marked "From an application answer").
    3. **Pipeline** shows it under **Generating** ("usually within 15 minutes"; the worker runs every 10 minutes from 07:00 to 23:50). It moves to **Ready to send** by itself.
    4. Download all four files. Open the .docx in Word or Google Docs and check it is **one page**, and paste the PDF's text into a plain editor to check the reading order.
    5. Press **Apply** on the job. The application moves to **Applied** (list ordered by when you marked it), the badge on Pipeline drops, and **Undo** (press Applied again) puts it back where it was.
    6. **Today** shows **Things to do** in the summary bar, and the Pipeline item in the navigation shows the same number. Both appear after the Apply list, never before.
    7. The next weekday's digest shows a **Pipeline** section ("n need your input · n generating · n ready to send · n applied this week of 10"). If the section is missing but the rest of the digest arrived, check the logs for `digest.pipeline_failed` (an index or criteria read failed); the digest is not held back for it.
    8. Measure the Today load again (step 89, three repeat visits): the badge and the bar's new item come after `hf:usable`, so the median should not move.

96. **Apply the Storage CORS setting** (`v0.7.4`). The browser reads CV files straight from the bucket, so the bucket must allow `GET` and `HEAD` from the two app origins. Without it every download is blocked and spins. In Cloud Shell, from the repo folder:
    ```bash
    gcloud storage buckets update gs://hireframe-f6b03.firebasestorage.app --cors-file=storage.cors.json
    gcloud storage buckets describe gs://hireframe-f6b03.firebasestorage.app --format='value(cors_config)'
    ```
    The second command must print one entry with the origins `https://hireframe-f6b03.web.app` and `https://hireframe-f6b03.firebaseapp.com`, the methods `GET` and `HEAD` and `maxAgeSeconds` 3600. The file is `storage.cors.json` at the repo root; change it there and re-apply, never only in the console. *Done:* applied by hand on 12 Oct 2026 (the same file), after the first live downloads hung. A bucket recreated or restored from a backup needs this step again.

97. **Speed on your phone** (R7, `v0.8.1`, ADR-061). This is the pass or fail for R7. On your own phone, **Wi-Fi off**, on mobile data, no throttling, signed in, open Today in the browser and reload it 5 times. After each reload read `performance.getEntriesByName('hf:usable')[0].duration` through remote inspection: on Android, USB debugging and `chrome://inspect` on the laptop; on iPhone, Settings → Safari → Advanced → Web Inspector, then Safari → Develop → your phone. The **median of the 5 must be 2000 ms or less**. Paste the 5 numbers in the chat, with the lab median from step 89 beside them (recorded, not gating). If the phone median is over 2000 ms, stop and report it with the marks table (`console.table` from step 89).

### Part J: Data lifecycle and backups (M8 8B, `v0.9.0`)
Design: `docs/plans/m8b-plan.md`, ADR-057 (wipe and retention), ADR-058 (backups). Cloud Shell, project `P=hireframe-f6b03`, region `R=europe-west2`. Each command is checked in chat first. There is no new non-callable HTTPS function, so no temporary `cloudfunctions.admin` grant is needed.

98. **Before the tag** (J1). Repeat the invoker check on `scheduledScan` (Part G step 77, C1 and C2). Release in a quiet window with nothing Generating. Then create the backup schedule now, so a backup exists before the wipe goes live (it has no code dependency):
    ```bash
    P=hireframe-f6b03
    gcloud firestore backups schedules create --database='(default)' --recurrence=weekly --day-of-week=SUN --retention=8w --project=$P   # C15
    gcloud firestore backups schedules list --database='(default)' --project=$P   # C16
    ```
    C16 must list one weekly schedule with `weeklyRecurrence: day: SUNDAY` and `retention: 4838400s` (8 weeks).
    Then read the bucket's soft-delete window (C20c). SECURITY, this runbook and the wipe dialog all say deleted files stay restorable for 7 days:
    ```bash
    gcloud storage buckets describe gs://hireframe-f6b03.firebasestorage.app --format='value(soft_delete_policy)'   # C20c
    ```
    It must show `retentionDurationSeconds` 604800. If it differs, fix the "7 days" wording in SECURITY, this runbook and the wipe dialog before the tag.
    Then merge the PR, push the `v0.9.0` tag and approve the deploy (**Actions → Deploy → Review deployments → Approve**, Part C step 27). Steps 99 onwards run after it.
99. **After the deploy: `deleteAllData`** (J2, C10). Give the callable its public invoker as in Part C step 28 (`allUsers`; App Check and the owner check are the protection):
    ```bash
    P=hireframe-f6b03; R=europe-west2
    gcloud functions add-invoker-policy-binding deleteAllData --region=$R --member=allUsers --project=$P   # C10
    ```
    Then, in the app, open System → Danger zone and check the preview shows counts. Do not run a wipe on live data to test it, and do not run a real wipe at all until C17 (step 102) shows a READY backup.
100. **After the deploy: `purgeOldData`** (J3, C11 to C13). Its invoker must be **only** `hireframe-fns`, and it follows the step 94.4 pattern. In Cloud Shell:
    ```bash
    P=hireframe-f6b03; R=europe-west2
    FNS=hireframe-fns@$P.iam.gserviceaccount.com
    gcloud functions add-invoker-policy-binding purgeOldData --region=$R --member=serviceAccount:$FNS --project=$P   # C11
    gcloud scheduler jobs describe firebase-schedule-purgeOldData-europe-west2 --location=$R --project=$P --format='value(schedule,timeZone,httpTarget.oidcToken.serviceAccountEmail)'   # C12
    gcloud run services get-iam-policy purgeolddata --region=$R --project=$P --flatten='bindings[].members' --filter='bindings.role:roles/run.invoker' --format='value(bindings.members)'   # C13
    ```
    C12 must print `30 3 * * *`, `Europe/London` and `hireframe-fns@…`. C13 must print **only** `serviceAccount:hireframe-fns@…`: any other member makes later deploys that change the function fail. If the deploy said "Failed to set invoker function purgeOldData" and C12 finds no job, use the Recovery entry below (C13b). Optionally run the job once (`gcloud scheduler jobs run firebase-schedule-purgeOldData-europe-west2 --location=$R --project=$P`) and read the `purgeOldData` log for `retention.done`. Re-check `retention.done` a month after the first purge: `full: true` every day means a backlog.
101. **Check the scheduler and indexes** (J4, C3, C14). In Cloud Shell:
    ```bash
    P=hireframe-f6b03; R=europe-west2
    gcloud scheduler jobs list --location=$R --project=$P --format='table(name,schedule,timeZone,state,httpTarget.oidcToken.serviceAccountEmail)'   # C3
    for FN in deleteAllData purgeOldData; do gcloud functions describe $FN --region=$R --gen2 --project=$P --format='value(serviceConfig.maxInstanceCount,serviceConfig.timeoutSeconds,serviceConfig.availableMemory,serviceConfig.serviceAccountEmail,serviceConfig.maxInstanceRequestConcurrency)'; done   # C14
    ```
    C3 must list exactly three jobs (`scheduledScan`, `generateCvs`, `purgeOldData`), all ENABLED. C14 must show `maxInstanceCount` 1 for both, timeout 120 for `deleteAllData` and 300 for `purgeOldData`, memory `512MiB` and service account `hireframe-fns@…` for both, and, for `deleteAllData`, `maxInstanceRequestConcurrency` 1. In **Firestore → Indexes**, `jobs (verdict, judgedAt ascending)` must be **Enabled** before the first 03:30 run, or the run logs `retention.failed` and tries again the next day.
102. **Confirm the backup** (J5; the schedule was created in step 98). After the first Sunday (C17): `gcloud firestore backups list --location=europe-west2 --project=hireframe-f6b03`. Note the newest `<BACKUP_ID>` and that its state is READY.
103. **Restore drill** (J6, once, on a quiet afternoon; a weekday is fine, because it never touches `(default)`). First run `gcloud firestore databases restore --help` once to confirm the flags. Never restore over `(default)`.
    ```bash
    P=hireframe-f6b03; R=europe-west2
    gcloud firestore databases restore --source-backup=projects/$P/locations/$R/backups/<BACKUP_ID> --destination-database=restore-drill --project=$P   # C18
    gcloud firestore operations list --database=restore-drill --project=$P   # C18a: repeat until done
    gcloud firestore databases describe --database=restore-drill --project=$P   # C19
    ```
    In the Firebase console pick database `restore-drill`: **Rules** must deny everything (publish `allow read, write: if false;` there first if not), and `jobs`, `runs`, `profile/main/facts` and `criteria` must have documents with counts close to `(default)`. Then delete it and confirm only `(default)` remains:
    ```bash
    gcloud firestore databases delete --database=restore-drill --project=$P   # C20
    gcloud firestore databases list --project=$P --format='value(name)'
    ```

### Part K: Billing kill switch, IAM hardening and v1.0.0 (M8 8C1 `v0.9.1`, 8C2 `v1.0.0`)
Design: `docs/plans/m8c-plan.md` §2 and §4, `docs/plans/m8c2-plan.md`, ADR-059 and ADR-060. `billingGuard` is the first event-triggered function, and it ships in **dry run**: it logs `would_disable` and makes no network call, and the project holds no billing role. Release on a weekday between 10:00 and 16:00 (London) with nothing Generating, after the throwaway spike (plan §4 Phase 1, which proves the armed path in a separate project and is not run from here). Cloud Shell, with this setup each session:
```bash
export CLOUDSDK_ACTIVE_CONFIG_NAME=hireframe   # playbook v3.1: one gcloud configuration per project; every K step starts with this line
P=hireframe-f6b03; R=europe-west2
NUM=$(gcloud projects describe $P --format='value(projectNumber)')
SA=github-deployer@$P.iam.gserviceaccount.com
FNS=hireframe-fns@$P.iam.gserviceaccount.com
GUARD=hireframe-billing-guard@$P.iam.gserviceaccount.com
COMPUTE=$NUM-compute@developer.gserviceaccount.com
PSA=service-$NUM@gcp-sa-pubsub.iam.gserviceaccount.com
# Only for "Billing was disabled" (Recovery): find the IDs, then set them by hand.
gcloud billing accounts list --format='table(name,displayName,open)'
BILLING=<the ID from the first column>
gcloud billing budgets list --billing-account=$BILLING --format='table(name,displayName,amount.specifiedAmount.units)'
BUDGET=<the last part of the hireframe-kill name>
flat() { gcloud projects get-iam-policy $P --flatten='bindings[].members' --format='value(bindings.role,bindings.members)' | sort; }
```
Every command is shown in chat and approved before it runs. Use only `add-` and `remove-iam-policy-binding`, never `set-iam-policy`, and never touch the `user:` owner binding. After K23 the project policy contains a conditional binding: from then on a project-level `add-` or `remove-iam-policy-binding` without `--condition` is refused (non-interactive) or prompts, so name the condition (or `--condition=None`) every time.

- **K1. Step 77 and the scheduler list (C1, C2, C3).** Repeat Part G step 77 (C1, C2) and the C3 line of step 101. Check C1: `scheduledScan`'s job is `30 7,17 * * 1-5`, `Europe/London`, `hireframe-fns@…`. C2: its invoker is only `hireframe-fns`. C3: three scheduler jobs, all ENABLED. Fix: the Recovery entries for a scheduled function.
- **K2. Snapshot.** `cd ~ && flat > ~/iam-before-091.txt && wc -l ~/iam-before-091.txt`, and the deployer's roles (C43):
  ```bash
  gcloud projects get-iam-policy $P --flatten='bindings[].members' --filter="bindings.members:serviceAccount:$SA" --format='value(bindings.role)' | sort
  ```
  It must list exactly the 7 baseline roles. Keep the file out of the repo; paste the role list, not the file.
- **K3. Create the topic (C36).** `gcloud pubsub topics create billing-guard --project=$P`. Check: `gcloud pubsub topics describe billing-guard --project=$P --format='value(name)'`. Rollback: `gcloud pubsub topics delete billing-guard --project=$P`.
- **K4. Create the guard's service account (C37).** `gcloud iam service-accounts create hireframe-billing-guard --display-name="Hireframe billing guard" --project=$P`. Check: `gcloud iam service-accounts describe $GUARD --project=$P --format='value(email,disabled)'`. Rollback: `gcloud iam service-accounts delete $GUARD --project=$P`. It gets **no billing role** while the guard is in dry run (ADR-059).
- **K5. Let the deployer act as it (C37c).** `gcloud iam service-accounts add-iam-policy-binding $GUARD --member=serviceAccount:$SA --role=roles/iam.serviceAccountUser --project=$P`. Check: `gcloud iam service-accounts get-iam-policy $GUARD --project=$P --format='value(bindings.role,bindings.members)'` shows only that line. Rollback: the same command with `remove-iam-policy-binding`.
- **K6. Temporary pre-grant for the CLI's first Pub/Sub deploy (C45).** While no event-triggered function exists, the Firebase CLI requires three project bindings and tries to set them itself, which the deployer can't do, so the deploy fails in prepare ("We failed to modify the IAM policy for the project") before anything is deployed. Read first:
  ```bash
  flat | grep -E "^roles/(run.invoker|eventarc.eventReceiver)[[:space:]]+serviceAccount:$COMPUTE|^roles/iam.serviceAccountTokenCreator[[:space:]]+serviceAccount:$PSA"
  ```
  Then grant only the missing ones:
  ```bash
  gcloud projects add-iam-policy-binding $P --member=serviceAccount:$COMPUTE --role=roles/run.invoker --condition=None
  gcloud projects add-iam-policy-binding $P --member=serviceAccount:$COMPUTE --role=roles/eventarc.eventReceiver --condition=None
  gcloud projects add-iam-policy-binding $P --member=serviceAccount:$PSA --role=roles/iam.serviceAccountTokenCreator --condition=None
  ```
  If `$PSA` "does not exist": `gcloud beta services identity create --service=pubsub.googleapis.com --project=$P`, then retry. Check: the read prints 3 lines. Rollback: K9.
- **K6b. Temporary custom role for the first topic create (the 3 Nov failure).** The CLI also PUTs the `billing-guard` topic when it creates the first event function, and none of the deployer's 7 roles holds `pubsub.topics.create` (the create is checked on the project, so a topic-level binding does not work). Create a role with only that permission, then bind it to the deployer at project level (each shown in chat first). The role ID is free text; v0.9.1 used `hfTmpTopicsCreate091`, and a deleted ID stays reserved for a while, so pick a new one each time:
  ```bash
  gcloud iam roles create <roleId> --project=$P --title="Temporary topic create" --permissions=pubsub.topics.create --stage=GA
  gcloud projects add-iam-policy-binding $P --member=serviceAccount:$SA --role=projects/$P/roles/<roleId> --condition=None
  ```
  Check: `flat | grep "<roleId>"` prints one line, for the deployer. Rollback: K9, in the order unbind, then delete.
- **K7. Tag `v0.9.1` (C4).** With the PR merged, run `git checkout main && git pull && git log -1`. `git log -1` must show the PR's merge commit. Only then run `git tag v0.9.1 && git push origin v0.9.1`, and approve the deploy (Part C step 27). Check: the deploy log shows `functions[billingGuard(europe-west2)] Successful create operation` and no "We failed to modify the IAM policy". If prepare fails with that message, nothing was deployed: grant only the bindings the CLI printed (shown in chat first), then **Re-run failed jobs**. If the create fails on an Eventarc permission, grant `gcloud projects add-iam-policy-binding $P --member=serviceAccount:$SA --role=roles/eventarc.developer --condition=None` (C38b), record it in ADR-059 (it stays, because later updates need it too), then re-run. Rollback: none needed for safety (the function has no billing role). To remove the function, revert the export in a PR and release a patch.
- **K8. Bind the trigger account as invoker (C38).** `gcloud functions add-invoker-policy-binding billingGuard --region=$R --member=serviceAccount:$GUARD --project=$P`. Check (C46):
  ```bash
  gcloud run services get-iam-policy billingguard --region=$R --project=$P --flatten='bindings[].members' --filter='bindings.role:roles/run.invoker' --format='value(bindings.members)'
  ```
  It prints **only** `serviceAccount:hireframe-billing-guard@…`. Note the time: wait 2 minutes after this grant before K12's first publish (spike result). Rollback: `gcloud functions remove-invoker-policy-binding billingGuard --region=$R --member=serviceAccount:$GUARD --project=$P`.
- **K9. Remove the K6 grants (C45r).** If K6b was used, **first unbind and then delete** the custom role: `gcloud projects remove-iam-policy-binding $P --member=serviceAccount:$SA --role=projects/$P/roles/<roleId> --condition=None`, then `gcloud iam roles delete <roleId> --project=$P`. Then the same three commands as K6 with `remove-iam-policy-binding`, only for the ones K6 added. Check: `cd ~ && flat > ~/iam-after-091.txt && diff ~/iam-before-091.txt ~/iam-after-091.txt` prints nothing, or only `roles/eventarc.developer serviceAccount:$SA` if K7 needed C38b (record it). A `roles/pubsub.serviceAgent serviceAccount:$PSA` line, if K6 created the agent, and a `roles/eventarc.serviceAgent` line for Google's Eventarc agent (the first event function makes Google add both) are Google's own bindings: record them and never remove them. Any other line: stop. The deployer's roles (K2) are still the 7 baseline ones (8 if K7 needed `eventarc.developer`, recorded).
- **K10. Checks on `billingGuard` (C14b, C39a, C39b).**
  - C14b: describe the function and read the settings.
    ```bash
    gcloud functions describe billingGuard --region=$R --gen2 --project=$P --format='value(serviceConfig.maxInstanceCount,serviceConfig.timeoutSeconds,serviceConfig.availableMemory,serviceConfig.serviceAccountEmail,eventTrigger.serviceAccountEmail,eventTrigger.pubsubTopic,eventTrigger.retryPolicy)'
    ```
    It must show `1 60 256Mi hireframe-billing-guard@… hireframe-billing-guard@… projects/hireframe-f6b03/topics/billing-guard RETRY_POLICY_DO_NOT_RETRY`.
  - C39a and C39b: list the triggers and the functions' accounts.
    ```bash
    for L in $R global; do gcloud eventarc triggers list --location=$L --project=$P --format='table(name,serviceAccount,destination.cloudRun.service,transport.pubsub.topic)'; done
    gcloud functions list --regions=$R --project=$P --format='table(name,serviceConfig.serviceAccountEmail,eventTrigger.serviceAccountEmail)'
    ```
    No row shows `$COMPUTE`. The `billingguard` trigger shows `hireframe-billing-guard@…`. Every function shows `hireframe-fns@…`, except `billingGuard`.
- **K11. Step 77 again (C1, C2, C3).** The bundle changed, so the deploy rewrote the invokers. Repeat K1.
- **K12. Dry run (C35).** Read the environment: `gcloud functions describe billingGuard --region=$R --gen2 --project=$P --format='value(serviceConfig.environmentVariables)'` must **not** contain `BILLING_GUARD_MODE`. Publish no sooner than 2 minutes after K8's grant. Below the threshold, publish:
  ```bash
  gcloud pubsub topics publish billing-guard --project=$P --message='{"budgetDisplayName":"hireframe-kill","costAmount":1,"budgetAmount":25,"currencyCode":"GBP","costIntervalStart":"2026-10-01T00:00:00Z"}'
  gcloud logging read 'resource.type="cloud_run_revision" AND resource.labels.service_name="billingguard"' --project=$P --freshness=10m --limit=10 --format='table(timestamp,severity,jsonPayload.event,jsonPayload.mode,jsonPayload.step,jsonPayload.code)'
  ```
  **Within 2 minutes** the log must show `billing_guard.below` with `mode: dry_run`. **Only after that line shows `dry_run`**, publish the same message with `"costAmount":30`: within 2 minutes the log must show `billing_guard.would_disable`. Check: `gcloud billing projects describe $P --format='value(billingEnabled)'` still prints `True`. Prod has no billing role, so the dry run can't disable billing and needs no rollback.
  - K12's example `costIntervalStart` is stale under G2.4 (it logs `ignored`, not `below`): use a start in the current Pacific month, as Part L's rules say.
  - **No log line within 2 minutes of a publish:** push delivery is broken, most likely because K9 removed the Pub/Sub agent's project-level `tokenCreator`. See Recovery, "`billingGuard` logs nothing after a publish". Record in ADR-059 which grant is live.
- **K13. Budgets (owner, console).** Billing → Budgets & alerts: £2, £5 and £10 at 100%, actual and forecast, emails on; and `hireframe-kill` at £25, scope this project, actual cost, connected to the topic `projects/hireframe-f6b03/topics/billing-guard`. Check (C47): within 24 hours the logs show a real budget message (`gcloud logging read 'resource.type="cloud_run_revision" AND resource.labels.service_name="billingguard"' --project=$P --freshness=1d --limit=10 --format='table(timestamp,severity,jsonPayload.event,jsonPayload.mode,jsonPayload.step,jsonPayload.code)'`) as `billing_guard.below` (`mode: dry_run`), never `billing_guard.invalid`. An `.invalid` is fixed in the next PR. Rollback: delete the budget.

After K13, check that the next scheduled scan succeeds and the morning digest arrives. K14 onwards (the stolen-account guards, Editor removal and `v1.0.0`) belong to PR 8C2 and follow.

**Phase 3: stolen-account guards.** Its own weekday window, after the v0.9.1 Scan-now proof (K17 must not run before it, so a disable can't be mistaken for a v0.9.1 fault). Each step is shown in chat and approved alone.

```bash
export CLOUDSDK_ACTIVE_CONFIG_NAME=hireframe   # first line of this window
```

- **K14. Snapshot `flat` to `~/iam-before-p3.txt`; C43; C48 keys loop; C51.**
  ```bash
  cd ~ && flat > ~/iam-before-p3.txt && wc -l ~/iam-before-p3.txt
  gcloud projects get-iam-policy $P --flatten='bindings[].members' --filter="bindings.members:serviceAccount:$SA" --format='value(bindings.role)' | sort   # C43
  for A in $(gcloud iam service-accounts list --project=$P --format='value(email)'); do echo "$A $(gcloud iam service-accounts keys list --iam-account=$A --managed-by=user --project=$P --format='value(name)' | wc -l)"; done   # C48
  gcloud projects get-iam-policy $P --flatten='bindings[].members' --filter="bindings.members:serviceAccount:$COMPUTE" --format='value(bindings.role)'   # C51
  ```
  Check: C43 lists the 7 baseline roles (8 if K7 needed C38b `eventarc.developer`, recorded). C48 prints 0 for every account. C51 prints only `roles/editor`. Keep the file out of the repo; paste the role list, not the file. Rollback: none (reads only).
- **K15. Secrets (C34).**
  ```bash
  gcloud secrets list --project=$P --format='value(name)'
  gcloud secrets get-iam-policy <name> --project=$P   # once per secret
  ```
  Check: the accessor is only `hireframe-fns`; the deployer holds `secretmanager.viewer` per ADR-017; no public member (`allUsers`, `allAuthenticatedUsers`); the last `main` CI gitleaks job is green. Rollback: none (reads only). A wrong binding is fixed with `add-` or `remove-iam-policy-binding` on that secret, shown in chat first.
- **K16. Invoker audit (C49).**
  ```bash
  for S in $(gcloud run services list --region=$R --project=$P --format='value(metadata.name)'); do echo "$S: $(gcloud run services get-iam-policy $S --region=$R --project=$P --flatten='bindings[].members' --filter='bindings.role:roles/run.invoker' --format='value(bindings.members)' | tr '\n' ' ')"; done
  ```
  Check: `allUsers` only on the 8 callables plus `ingestemailjobs` and `getdigest`; `hireframe-fns` only on the 3 scheduled; the guard only on `billingguard`. Rollback: the Recovery entry for that function's type (callable: Part C step 28; scheduled: the "has no schedule" entries; event: K8). An extra member is removed with `gcloud functions remove-invoker-policy-binding <fn> --region=$R --member=<member> --project=$P`, shown in chat first.
- **K17. Unused APIs (C32, C33).** Not before the v0.9.1 Scan-now proof.
  ```bash
  gcloud services list --enabled --project=$P --format='value(config.name)'   # C32
  gcloud services disable <api> --project=$P   # C33, one at a time, never --force
  ```
  Claude proposes the disable list in chat from the C32 output; each API is then disabled alone. **A refusal is an expected outcome:** a disable that fails with `FAILED_PRECONDITION` ("depended on by the following active service(s)") is skipped, never forced; note it and carry it to the next review. On 24 Nov, all five proposed disables (`deploymentmanager`, `analyticshub`, `dataform`, `dataplex`, `bigquery`) were refused, because of `firebaseextensions` and the `cloudapis` umbrella service. **Never disable:** `billingbudgets` (`billingbudgets.googleapis.com`; without it the `hireframe-kill` amount can't be changed by command, and the fallback is the console: Billing → Budgets & alerts → hireframe-kill → Edit), `identitytoolkit`, `securetoken`, `firestore`, `firebaserules`, `firebasehosting`, `firebasestorage`, `storage*`, `firebaseappcheck`, `recaptchaenterprise`, `cloudfunctions`, `run`, `cloudbuild`, `artifactregistry`, `eventarc`, `pubsub`, `cloudscheduler`, `secretmanager`, `iam`, `iamcredentials`, `sts`, `cloudresourcemanager`, `serviceusage`, `cloudbilling`, `billingbudgets`, `firebaseextensions`, `compute`, `logging`, `firebase`. Check, after each: the app loads and signs in, System is OK, **Scan now** succeeds (one disable at a time, 5 minutes apart because of the cooldown), and the next Apps Script `run` is 2xx (the app checks don't cover the Gmail bridge). Rollback: `gcloud services enable <api> --project=$P`.
- **K18. Quotas (C53).** First read whether the Compute Engine API is enabled: `gcloud compute project-info describe --project=$P --format='value(quotas.metric)'`. If it answers "API [compute.googleapis.com] not enabled" (the state on 24 Nov), C53 is not applicable: no VM can start until a principal holding `serviceusage.services.enable` enables the API, so record "C53 not applicable" with the SECURITY wording and skip the console step; the check is then only the `flat` diff below (Scan now follows only if something changed). Otherwise, record the current values first:
  ```bash
  gcloud compute project-info describe --project=$P --flatten=quotas --format='value(quotas.metric,quotas.limit)' | grep -E '^(CPUS_ALL_REGIONS|GPUS_ALL_REGIONS)[[:space:]]'
  ```
  Then, in the console (**IAM & Admin → Quotas**, Compute Engine API), set **CPUs (all regions)** and **GPUs (all regions)** to 0. Check: the same read prints 0 and 0; `cd ~ && flat > ~/iam-after-p3.txt && diff ~/iam-before-p3.txt ~/iam-after-p3.txt` prints nothing; then **Scan now** and System shows **Succeeded** (the spike proved builds under quota 0, not the runtime). Rollback: set the recorded values back in the console. Raising a quota back is a quota increase request and may need approval; that is harmless, because nothing uses Compute Engine CPUs.

**Phase 4: `v1.0.0`.** After the five gates, on a weekday between 10:00 and 16:00 (London), with nothing Generating, and never on a UK clock-change day. This is the proving deploy: the bundle changed, so every one of the 14 functions rebuilds as the compute account without Editor (ADR-060).

```bash
export CLOUDSDK_ACTIVE_CONFIG_NAME=hireframe   # first line of this window
```

- **K19. Release checklist recorded (the five gates).** Record each gate with its date and evidence in the SECURITY "v1.0.0 release gates" list: step 97 (phone median ≤ 2,000 ms); the restore drill C17–C20 (Part J); one clean weekday on v0.9.0; the Scan-now proof on v0.9.1 (right after its deploy, Scan now → System shows Succeeded with a run time → `digestNow` arrives → `gcloud scheduler jobs list --location=$R --project=$P` shows every job); C47 (a real budget message parsed, K13). Reference only: Lighthouse accessibility on Pipeline (100) and the 360 px phone check, both recorded in 8A2. Requirement evidence: R7 by step 97; R4 and R12 by the v0.9.0 clean weekday and the Scan-now proof; R11 by the cap test. Also record, with its date and no detail, that the owner checked the virtual card (£50 limit), the passkey and the recovery options (the SECURITY "Virtual card" item cites this line). Check: every gate has its evidence. Rollback: none; a missing gate stops here.
- **K20. Evidence commit to 8C2; CI green; merge.** On `feat/m8c2-hardening`, commit the pre-deploy SECURITY ticks: every item whose evidence exists before the merge, which is K13 (budgets, C47), the five gates (K19, including the restore drill) and K14–K19; only items whose evidence is K21–K28 stay open for the follow-up PR, the gate dates, ADR-059's live push-delivery grant (K12) and whether C38b was needed (K7), and the v0.9.1 deploy time. If that deploy took more than 12 minutes, raise `timeout-minutes` in `.github/workflows/deploy.yml` (20 today) in the same commit. Wait for CI to go green, then merge. Merging deploys nothing, because deploys run only on tags. Check: the PR is merged. Rollback: none needed; revert the PR if it must not stay.
- **K21. Reads before the change (K1, `flat > ~/iam-before-100.txt`, C43, C51, C39a/b, topic IAM).**
  ```bash
  cd ~ && flat > ~/iam-before-100.txt && wc -l ~/iam-before-100.txt
  gcloud projects get-iam-policy $P --flatten='bindings[].members' --filter="bindings.members:serviceAccount:$SA" --format='value(bindings.role)' | sort   # C43
  gcloud projects get-iam-policy $P --flatten='bindings[].members' --filter="bindings.members:serviceAccount:$COMPUTE" --format='value(bindings.role)'   # C51
  for L in $R global; do gcloud eventarc triggers list --location=$L --project=$P --format='table(name,serviceAccount,destination.cloudRun.service,transport.pubsub.topic)'; done   # C39a
  gcloud functions list --regions=$R --project=$P --format='table(name,serviceConfig.serviceAccountEmail,eventTrigger.serviceAccountEmail)'   # C39b
  gcloud pubsub topics get-iam-policy billing-guard --project=$P
  ```
  Repeat K1 (C1, C2, C3) first. Check: nothing uses `$COMPUTE` (no row in C39a/b); C51 prints only `roles/editor`; record the topic's publishers (the ADR-059 arming check for v1.0.1). Rollback: none (reads only).
- **K22. Bucket names (C52).** `gcloud storage buckets list --project=$P --format='value(name)' | grep '^gcf-v2-'`. Check: the sources and uploads buckets exist and match the `gcf-v2-` prefix in K23's condition; otherwise stop and use the per-bucket variant (K23) after review in chat. If the `grep` prints nothing, list all buckets (the same command without it) and review them in chat first. Rollback: none (read only).
- **K23. Path F grants (C39).** Exactly as the spike proved:
  ```bash
  gcloud projects add-iam-policy-binding $P --member=serviceAccount:$COMPUTE --role=roles/logging.logWriter --condition=None
  gcloud artifacts repositories add-iam-policy-binding gcf-artifacts --location=$R --member=serviceAccount:$COMPUTE --role=roles/artifactregistry.writer --project=$P
  gcloud projects add-iam-policy-binding $P --member=serviceAccount:$COMPUTE --role=roles/storage.objectViewer --condition='expression=resource.name.startsWith("projects/_/buckets/gcf-v2-"),title=gcf-sources'
  ```
  Use the per-bucket variant instead of the third line only if K22 showed the prefix does not match: `gcloud storage buckets add-iam-policy-binding gs://<bucket> --member=serviceAccount:$COMPUTE --role=roles/storage.objectViewer`. Check: C51 shows `roles/editor`, `roles/logging.logWriter` and `roles/storage.objectViewer`; `gcloud artifacts repositories get-iam-policy gcf-artifacts --location=$R --project=$P` shows the writer; and the condition survived (`C51` prints roles only, so read it here and again at K27):
  ```bash
  gcloud projects get-iam-policy $P --flatten='bindings[].members' --filter="bindings.members:serviceAccount:$COMPUTE AND bindings.role=roles/storage.objectViewer" --format='value(bindings.condition.title,bindings.condition.expression)'
  ```
  It must print `gcf-sources` and the `startsWith("projects/_/buckets/gcf-v2-")` expression; a blank title means the grant is unconditional (remove it and add it again). Rollback: each command with `remove-iam-policy-binding` (keep the same `--condition`). After the per-bucket variant, the condition read prints nothing; that is expected, because those grants are unconditional.
- **K24. Remove `roles/editor` from `$COMPUTE`, then straight to K25 (C39).**
  ```bash
  gcloud projects remove-iam-policy-binding $P --member=serviceAccount:$COMPUTE --role=roles/editor --condition=None
  ```
  Check: C51 shows exactly `roles/logging.logWriter` and `roles/storage.objectViewer`. Do not stop here: until K25 builds, nothing has proved the account works without Editor. Rollback (C40): the Recovery entry "Rollback the Editor removal".
- **K25. Tag v1.0.0, the proving deploy (C4, C50).** Run `git checkout main && git pull && git log -1`; `git log -1` must show the 8C2 merge commit. Only then run `git tag v1.0.0 && git push origin v1.0.0`, and approve the deploy (Part C step 27). Check: all **14** functions show "Successful update operation", none Skipped (a Skipped function means the bundle did not change; stop and report), and
  ```bash
  gcloud builds list --region=$R --project=$P --limit=20 --format='table(id,createTime.date(),status,serviceAccount)'
  ```
  shows all SUCCESS, run as `$COMPUTE`. Rollback: if a build fails, the Recovery entries "Editor removal: 403 on `gcf-v2-*`" or "Rollback the Editor removal" (C40), wait 2 minutes, then **Re-run failed jobs**. Those functions kept their old hash, so they rebuild. Report the failing build's log line. A failure in prepare deploys nothing and C40 does not fix it: use the Recovery entry for a disabled API or a 403, or the "First Pub/Sub function: the CLI's IAM step" entry.
- **K26. IAM diff against K21's file.**
  ```bash
  cd ~ && flat > ~/iam-after-100.txt && diff -u ~/iam-before-100.txt ~/iam-after-100.txt
  ```
  Check: ignore the `diff -u` header (`---`, `+++`), the `@@` lines and the context lines; only the changed lines (starting `-` or `+`) must be exactly `- roles/editor …$COMPUTE`, `+ roles/logging.logWriter …$COMPUTE` and `+ roles/storage.objectViewer …$COMPUTE`. Run C43 again: still the deployer baseline from K14. Any other line: stop. Rollback: none (reads only).
- **K27. Live checks (K1, C51, C39a/b, C49, C14 table, C35, topic IAM read).**
  - K1 again (C1, C2, C3): the deploy rewrote the invokers.
  - C51: no `roles/editor`; and the K23 condition read again (title `gcf-sources`, the `gcf-v2-` expression).
  - C39a and C39b: the K21 commands again; no row shows `$COMPUTE`.
  - C49: the K16 loop; the same result.
  - C14 table: every function's settings are unchanged, against the expected values in `functions/src/index.test.ts` (`EXPECTED`):
    ```bash
    gcloud functions list --regions=$R --project=$P --format='table(name,serviceConfig.maxInstanceCount,serviceConfig.timeoutSeconds,serviceConfig.availableMemory,serviceConfig.serviceAccountEmail)'
    ```
  - C35: the K12 environment read must not contain `BILLING_GUARD_MODE`; publish only the below-threshold message (`costAmount` 1) and expect `billing_guard.below` with `mode: dry_run` within 2 minutes. Do not publish the 30 message: the forced rebuild is checked, not the threshold. `gcloud billing projects describe $P --format='value(billingEnabled)'` still prints `True`.
  - Topic IAM read: `gcloud pubsub topics get-iam-policy billing-guard --project=$P`, recorded for the ADR-059 arming check (v1.0.1).

  Rollback: nothing runs as `$COMPUTE`, so C40 cannot fix a runtime fault. Invoker faults: K1's Recovery entries. Dry-run faults: K12's.
- **K28. Within 24 h; C41 `gcloud auth revoke`; follow-up docs PR.** Check and record: a scheduled scan Succeeded (R4, R12); the digest arrived; `generateCvs` last attempt OK (`gcloud scheduler jobs describe firebase-schedule-generateCvs-europe-west2 --location=$R --project=$P --format='value(status,lastAttemptTime)'`; an empty `status` means the last attempt succeeded); `retention.done` at 03:30 (`gcloud logging read 'jsonPayload.event="retention.done"' --project=$P --freshness=1d --limit=3 --format='table(timestamp,severity,jsonPayload.event,jsonPayload.full,jsonPayload.timedOut)'` (`full` true means the page hit its cap, a possible backlog)); Apps Script **Executions** shows `run` 2xx; the step 89 lab table. Then C41, `gcloud auth revoke` on the laptop, and delete the snapshots from the machine whose shell wrote them (the laptop) once they are summarised in the PR (role lists only, members as `$VAR`, never the `user:` line; the PR is public): `rm ~/iam-*.txt`. If the 24 hours lapse before the checks run, record that as an accepted deviation (v1.0.0: the checks ran two days after the deploy, with the log windows widened). Open the follow-up docs-only PR ticking C50, K26, K27, K28 and C41 in SECURITY (it deploys nothing). v1.0.1 (arming, ADR-059) waits for one full clean weekday on v1.0.0. Rollback: none (reads, then a local sign-out).

#### Every release
Before and after any tag. Part K's setup block applies.
1. **Window:** a weekday, 10:00–16:00 London, never on a UK clock-change day. Nothing Generating (Pipeline shows no Generating application).
2. **Step 77 before and after the deploy** (C1, C2): the bundle changes, so the deploy rewrites the invokers.
3. **Invokers for new functions, by type:** a callable, Part C step 28; a scheduled function, step 94.4 (and its Recovery entry); an event function, K8; a new non-callable HTTPS function (`onRequest`), Part G step 80's temporary `roles/cloudfunctions.admin` for its first deploy, then step 28's `allUsers`.
4. **The C3 list:** `gcloud scheduler jobs list --location=$R --project=$P --format='table(name,schedule,timeZone,state,httpTarget.oidcToken.serviceAccountEmail)'` lists one job per scheduled function in `EXPECTED` (three today: `scheduledScan`, `generateCvs`, `purgeOldData`), all ENABLED, all `hireframe-fns@…`.
5. **Indexes:** Firestore → Indexes shows every index Enabled before the next scheduled run.
6. **C14 on new functions:** describe each new function (step 101's command) and compare with the table test's `EXPECTED` row.
7. **Step 89 recorded** (the lab table, which no longer gates), and **step 97** (the phone test) whenever R7 is touched.
8. **A proving deploy needs a bundle change.** A re-run skips unchanged functions. Compare the sha256 of `functions/deploy/index.js` on `main` and on the branch; if they match, nothing is proved.
9. **Deploy time inside the job timeout:** the last deploy's time is under `timeout-minutes` in `.github/workflows/deploy.yml` (raise it if a deploy took more than 12 minutes).

After K28, M8 is complete. Arming the billing guard (v1.0.1) is a separate, separately approved change (ADR-059).

### Part L: Arm the billing kill switch (`v1.0.1`)
Design: `docs/plans/v1-0-1-plan.md` (section 8 is the source of the steps below), the ADR-059 addendum for v1.0.1. `billingGuard` is armed by a committed one-line source file, `functions/deploy-env/hireframe-f6b03.env` (`BILLING_GUARD_MODE=armed`), which the build copies to `functions/deploy/.env.hireframe-f6b03`; the grant of the two billing roles (B6) is the switch. Nothing here runs before v1.0.0 is tagged, deployed and K28 is done. Window A has no deploy; window B is the release. Both run on a weekday between 10:00 and 16:00 (London), after the morning digest, with nothing Generating. **Hard stop: B6 not done by 15:30 → don't grant; resume next weekday** (armed code without the roles is inert).

Rules for this Part:
- **Never publish at or above the threshold in prod.** Never publish `costAmount` ≥ 25 to `billing-guard` in prod: armed, it unlinks billing. B5 and B8 publish `costAmount` 1 against `budgetAmount` 25 (below the budget) and nothing else; do not repeat K12's second publish (`costAmount` 30) in this part, which was for dry run only. Before B6 the code is armed but the guard has no billing role, so an over-budget publish would only exercise the 403 path (`billing_guard.failed`, and the `hireframe-guard-failed` alert): no step in this part does that on purpose, so don't. After B6 an over-budget publish unlinks billing.
- **Set `hireframe-kill`'s scope before linking any other project to the billing account** (A5, R7). Once armed, another project's spend counts toward the kill and unlinks this project.
- Use only `add-` and `remove-iam-policy-binding`, never `set-iam-policy`, and never touch the `user:` owner binding. Snapshots (`flat > ~/iam-*.txt`) stay in `~`, never the repo.
- **K12's publish message (B5, B8) needs a current `costIntervalStart`.** Since G2.4 the guard ignores a message whose `costIntervalStart` is not in the current month in America/Los_Angeles (`billing_guard.ignored`, reason `stale_period`, never `below`), a start in the future included. K12's example uses `2026-10-01T00:00:00Z`: for B5 and B8 use a start in the current Pacific month, for example the current instant (`date -u +%Y-%m-%dT%H:%M:%SZ`). The budget ID is not checked (the requirement was dropped; ADR-059 addendum), so the publish needs no attribute.

Every command is shown in chat and approved before it runs. Use a `bash` tab with the RUNBOOK Part K setup block, plus `APPSPOT=$P@appspot.gserviceaccount.com`. Paste role lists and log tables only: no `user:` lines and no email addresses; `<NUM>`, `<BILLING_ID>`.

**Before window A (after K28): reads (read-only, any weekday)**
- **R1** App Engine account roles: `gcloud projects get-iam-policy $P --flatten='bindings[].members' --filter="bindings.members:serviceAccount:$APPSPOT" --format='value(bindings.role)'`. Expect `roles/editor`; record anything else.
- **R2** who can act as it: `gcloud iam service-accounts get-iam-policy $APPSPOT --project=$P --format='value(bindings.role,bindings.members)'`. Expect only the deployer's `serviceAccountUser`.
- **R3** (invokers and identities were last audited at K14 and K16) nothing runs as it: C39a/C39b (RUNBOOK K10) and C3 (step 101) show no `$APPSPOT`. `gcloud app describe --project=$P --format='value(id,servingStatus,serviceAccount)'`: record the result or "no App Engine application".
- **R4** its activity: `gcloud logging read "protoPayload.authenticationInfo.principalEmail=\"$APPSPOT\"" --project=$P --freshness=30d --limit=20 --format='table(timestamp,protoPayload.serviceName,protoPayload.methodName)'`. Expect empty (Admin Activity only).
- **R5** project-level holders of `pubsub.topics.publish` or `pubsub.topics.setIamPolicy`:
  ```bash
  for ROLE in $(flat | cut -f1 | sort -u | grep '^roles/'); do gcloud iam roles describe "$ROLE" --format='value(includedPermissions)' 2>/dev/null | tr ';' '\n' | grep -qxE 'pubsub\.topics\.(publish|setIamPolicy)' && flat | awk -F'\t' -v r="$ROLE" '$1==r && $2 !~ /^user:/ {print r, $2}'; done
  flat | cut -f1 | sort -u | grep '^projects/'
  ```
  The second line lists custom roles (expect none). Expect only Google service agents plus `$APPSPOT` (Editor) before A2. Any other holder → record it and stop before A2.
- **R6** topic: `gcloud pubsub topics get-iam-policy billing-guard --project=$P --flatten='bindings[].members' --format='value(bindings.role,bindings.members)'`. Expect only `roles/pubsub.publisher` for `billing-budget-alert@system…`.
- **R7** billing account: `gcloud billing projects describe $P --format='value(billingAccountName,billingEnabled)'` (don't paste the ID), then `gcloud billing projects list --billing-account=<BILLING_ID> --format='value(projectId)'`. Expect exactly `hireframe-f6b03`.
- **R8** APIs: `gcloud services list --enabled --project=$P --format='value(config.name)' | sort`. Note `compute`, `monitoring` and the K17 list (the five refused disables: `deploymentmanager`, `analyticshub`, `dataform`, `dataplex`, `bigquery`). If `compute` is now enabled, K18's C53 applies again: stop and report.
- **R9** guard now: C14b, the K12 env read (no `BILLING_GUARD_MODE`), and `flat | grep "serviceAccount:$GUARD"` (expect nothing).
- **R10** console, Billing → Reports: this month and last, grouped by service, for this project. Note the services that carry function costs.
- **R11** console, Budgets & alerts → Create budget: check that a spend-cap option is offered in GBP for that service, and whether a cap can be scoped per service or exclude `billingGuard` (D5). **Don't save.**
- **R12** roles: `gcloud iam roles describe roles/billing.projectManager --format='value(includedPermissions)' | tr ';' '\n' | grep deleteBillingAssignment` and `gcloud iam roles describe roles/browser --format='value(includedPermissions)' | tr ';' '\n' | grep -x resourcemanager.projects.get`. Each prints one line.
- **R13** C43: the deployer's roles equal the post-v1.0.0 baseline (K26).
- **R14** runtime identities: `gcloud functions list --gen2 --project=$P --format='table(name,serviceConfig.serviceAccountEmail)'`. Expect every function on a dedicated account (`hireframe-fns@…`, `hireframe-billing-guard@…`) and none on `$APPSPOT` or the compute default. Any function with no explicit account runs as the App Engine default: record it and stop before A2.
- **R15** console, IAM → the App Engine account's row → excess-permissions insight: record what it says about `roles/editor`. If it asks to enable an API, skip it (don't enable) and note "skipped".
- **R16** invoker: `gcloud run services get-iam-policy billingguard --region=$R --project=$P --format='value(bindings.role,bindings.members)'`. Expect only `roles/run.invoker` for the Eventarc trigger account (the guard account, as C46 and the K16 loop). Anything else → stop.
- **R17** console, Billing → Budgets & alerts: for each budget open its notifications. Only `hireframe-kill` publishes to the `billing-guard` topic; the £2, £5 and £10 budgets are email only. (Console only: the Budget API stays disabled outside a K step.)
- R5 and R6 (project-level publishers and the topic policy) are the STATUS precondition and run again at A0 and B0.

**Window A (weekday 10:00–16:00, no deploy).** Each step: what Beeb does; expected; rollback.
- **A0.** R1–R9 and R14–R17 again, the same day, before any change. Expected: as the reads; any surprise → stop before A1. Rollback: —
- **A1.** `cd ~ && flat > ~/iam-before-101a.txt && wc -l ~/iam-before-101a.txt`. Expected: line count recorded. Rollback: —
- **A2 (D3).** `gcloud projects remove-iam-policy-binding $P --member=serviceAccount:$APPSPOT --role=roles/editor --condition=None`. Expected: R1 prints no `roles/editor`. Rollback: `add-` with the same arguments.
- **A3.** `flat > ~/iam-after-101a.txt && diff ~/iam-before-101a.txt ~/iam-after-101a.txt`; C43. Expected: exactly `< roles/editor serviceAccount:<project>@appspot…`; any other line → stop. Rollback: per line.
- **A4 (D8).** Logs Explorer, query: `logName="projects/hireframe-f6b03/logs/cloudaudit.googleapis.com%2Factivity" AND protoPayload.serviceName="serviceusage.googleapis.com" AND (protoPayload.methodName:"EnableService" OR protoPayload.methodName:"BatchEnableServices")`, range = max. Then Actions → Create log alert `hireframe-api-enabled`, 5 min notification rate, owner email channel. If the console asks to enable an API → stop and ask. Expected: ≥ 1 historic match; the policy is listed and enabled. Rollback: delete the policy.
- **A4b (D8).** Logs Explorer, query: Cloud Run revision logs of `billingguard` at ERROR whose message is `billing_guard.failed`. Check the field names first by running the same query with `billing_guard.below` (the K12 publish rows) and reading one row; then Create log alert `hireframe-guard-failed`, 5 min notification rate, owner email channel. Same console rules as A4 (an API prompt → stop and ask). No VM-creation alert: Compute is off and A4 covers enabling it. Expected: the policy is listed and enabled; the `below` check shows the field names. Rollback: delete the policy.
- **A5 (D6).** Budgets & alerts → `hireframe-kill` → Scope → Projects: only `hireframe-f6b03` → Save. Re-open: amount £25, actual, topic still `billing-guard`. Expected: scope shows the one project; refused → record the message, Decision 6 B. Rollback: edit back.
- **A6 (D7).** K17's rules apply (one API at a time, never `--force`, its never-disable list). Per Decision 7 (A: record each API and its reason; B: each disable shown alone). Expected: per decision. Rollback: `gcloud services enable <api> --project=$P`.
- **A7 (D5).** If A/B: Create budget `hireframe-cap-functions`, this project, the R10 service, about £40 (above the £25 kill budget), or with `billingGuard` excluded if R11 allowed it, spend cap on, **no** topic link. Expected: listed, spend cap, not enforced. Rollback: lift, then delete.
- **A7b (G2.4).** In order, one command at a time, each shown and approved first: (1) `gcloud pubsub subscriptions create hireframe-capture-tmp --topic=billing-guard --expiration-period=1d --project=$P`; (2) wait up to about 30 min for a budget message, then `touch ~/capture-101.json && chmod 600 ~/capture-101.json && gcloud pubsub subscriptions pull hireframe-capture-tmp --limit=1 --auto-ack --project=$P --format=json > ~/capture-101.json` (an empty `[]` in the file: wait and pull again); (3) decode without printing the attribute values: `python3 -c 'import json,base64,os; m=json.load(open(os.path.expanduser("~/capture-101.json")))[0]["message"]; print("attribute keys:", sorted(m.get("attributes",{}))); print(json.dumps(json.loads(base64.b64decode(m["data"])), indent=2))'`, paste that output only (never the file: it holds the real account and budget IDs). (4) the same day, in window A: `gcloud pubsub subscriptions delete hireframe-capture-tmp --project=$P`. Later, once the second G2.4 fixture is committed: `rm ~/capture-101.json`. The temporary subscription is pull-only and separate from the push subscription that feeds `billingGuard`. Expected: one message captured; field names match Google's schema; `costIntervalStart` is at 07:00Z (PDT) or 08:00Z (PST) on the 1st, which is consistent with a Pacific period (a winter capture, 08:00Z, can't tell DST from a fixed UTC-8 zone; Beeb accepted a gap of about 1 h, and the next message still kills); the `attributes` keys are recorded; the subscription is deleted (`gcloud pubsub subscriptions list` no longer shows it); the capture file is mode 600 and is deleted once the fixture is committed. Rollback: delete the subscription (it also expires after 1 day).
- **A8.** C1–C3, C39a/C39b; the live site loads; the next scheduled scan and the digest. Expected: as RUNBOOK K10/K11. Rollback: per Recovery.

After A7b, Claude uses the capture for the second G2.4 fixture (the real ID is never committed; `BILLING_GUARD.budgetId` stays unset). If the captured `costIntervalStart` is not at 07:00Z (PDT) or 08:00Z (PST) on the 1st, the budget period is not Pacific: **stop and ask Beeb** (how the guard should read the month is decided after A7b), and don't merge until it is settled.

**Clean weekday** (Decision 12) on the next weekday. Paste the five reads. Meanwhile Claude adds the A7b fixture and the window A evidence to the PR (re-review included).

**Window B: v1.0.1 (weekday 10:00–16:00, digest arrived, nothing Generating).** Each step: what Beeb does; expected; if it fails.
- **B0.** R5, R6, R7, R9 again; `cd ~ && flat > ~/iam-before-101.txt`; C43. Expected: as the reads; R5 = Google agents only (plus the user Owner, not pasted). If it fails: any extra publisher → stop.
- **B1.** Merge G2 (CI green), with a merge commit, not a squash. `git checkout main && git pull && git log -1` (G2 merge); `git log --oneline --first-parent v1.0.0..HEAD`. Expected: four merge commits only: the v1.0.0 closeout (#72), the two audit PRs (#73, #75) and the combined v1.0.1 PR (plan and G2). Before merging G2, `BILLING_GUARD.budgetId` is unset on purpose (the requirement was dropped, ADR-059 addendum) and A7b's capture was consistent with the Pacific period zone and recorded the field names; the second G2.4 fixture, made from that capture with fake IDs and amounts, and the window A evidence are committed on the PR, with CI green and one re-review of those commits. Do that on the clean weekday, not on window B day. If the captured start hour is not 07:00Z or 08:00Z on the 1st, **stop: do not merge**. If it fails: other commits → stop (Decision 11).
- **B2.** `git tag v1.0.1 && git push origin v1.0.1`, approve `production`; record times. Expected: every function `Successful update operation`; no failure. If it fails: partial → stop, Claude diagnoses; no grant today.
- **B3.** C14b, C46, C39a/C39b, C1–C3 (RUNBOOK K10/K11). Expected: unchanged from v1.0.0. If it fails: Recovery entries.
- **B4.** `gcloud functions describe billingGuard --region=$R --gen2 --project=$P --format='value(serviceConfig.environmentVariables)'`; same for `scheduledScan`. Expected: `BILLING_GUARD_MODE: armed` on both (expected, harmless). If it fails: absent → stop.
- **B5.** ≥ 2 min after the deploy: the RUNBOOK K12 £1 publish (`costAmount 1`) + log read (with the current `costIntervalStart`, see the rules above). Expected: `billing_guard.below`, `mode: armed`, ≤ 2 min; `billingEnabled` `True`. If it fails: nothing → Recovery "logs nothing after a publish".
- **B6 (arm, by 15:30).** `gcloud projects add-iam-policy-binding $P --member=serviceAccount:$GUARD --role=roles/billing.projectManager --condition=None` then the same with `--role=roles/browser`. Expected: `flat | grep "serviceAccount:$GUARD"` prints exactly the two. If it fails: disarm: the same with `remove-`.
- **B7.** `flat > ~/iam-after-101.txt && diff ~/iam-before-101.txt ~/iam-after-101.txt`; C43. Expected: exactly two `>` lines for `$GUARD`; deployer unchanged. If it fails: other line → stop.
- **B8.** the £1 publish again + log read; `billingEnabled`. Expected: `below`, `mode: armed`; `True`. If it fails: stop, disarm.
- **B9.** Scan-now proof: Scan now Succeeded; `digestNow` Completed with mail; scheduler list three ENABLED; live site loads. Expected: as v0.9.1 steps 5–8. If it fails: stop, Claude diagnoses.
- **B10.** Within 24 h: the K13 log read, `--freshness=1d`, plus a per-severity count. Expected: the **first real message after B6** is `billing_guard.below`, `mode: armed` (the log has no separate decision field: the event name is the decision); all real messages `below`, `mode: armed`; no `invalid`/`failed`/`disabled`/WARNING+. If it fails: `.invalid` → disarm (B6 `remove-`), diagnose. A `billing_guard.ignored` row is not a failure on its own, but a real message that is `ignored` means the guard would not act on it: diagnose before relying on the guard (the reason names the check).
- **B11.** The next scheduled scan Succeeded; the next digest arrived. Expected: —. If it fails: Recovery.
- **B12.** `gcloud auth revoke` on the laptop (C41). Paste the results for G3. Expected: —. If it fails: —

**Never** publish `costAmount` ≥ 25 to `billing-guard` in prod: armed, it unlinks billing.

### Recovery
Every Recovery entry that runs `gcloud` or `firebase` starts with this line (then Part K's setup block, where an entry uses its variables):
```bash
export CLOUDSDK_ACTIVE_CONFIG_NAME=hireframe
```
- **Locked out after bootstrap** (typo in `ownerUid`): fix `config/app.ownerUid` in the Firestore console. Console edits bypass the rules.
- **App breaks right after enforcing App Check:** go to **App Check → APIs** → **Unenforce**, then check the site key and domains in the reCAPTCHA key.
- **Deploy fails with 403:** the `github-deployer` service account is missing a role. Grant the role named in the error with `gcloud projects add-iam-policy-binding` (never use a key file).
- **Deploy fails with "Firebase Storage has not been set up":** enable the API and create the bucket from the Firebase console (Part A step 2).
- **Google sign-in shows "Error 400: redirect_uri_mismatch":** the OAuth client is missing the `web.app` origin or redirect URI (Part A step 4).
- **Owner account lost or deleted:** briefly tick **Enable create (sign-up)**, then sign in. Set `config/app.ownerUid` to the new UID, then untick sign-up again.
- **Functions deploy stops with "could not set up cleanup policy":** the functions deployed, but the image repository has no cleanup policy. Do Part C step 24, then re-run the deploy.
- **Functions deploy fails with 403 on `iam.serviceAccounts.actAs` or a secret:** the deploy account is missing a role from Part C step 23. The error names the account it couldn't act as: the App Engine default, the default compute account, or `hireframe-fns`.
- **Functions deploy fails because an API is disabled** (eventarc, firebaseextensions, cloudbilling): enable it with Part C step 18.
- **A callable fails in the browser with a CORS error or 403:** it isn't publicly invocable yet. Do Part C step 28 for it.
- **Reset profile fails, and the logs show 403 on `storage.objects.delete`:** the runtime account still has `storage.objectViewer` instead of `storage.objectUser`. See "Upgrading a v0.2.1 project" in Part C.
- **CV downloads spin or fail with a CORS error:** the bucket has no CORS setting, or it doesn't list the origin you opened the app from. Do Part I step 96 (apply and check `storage.cors.json`). A download stops by itself after 30 seconds with "Couldn't download this file. Try again later."; if the check in step 96 is right and it still happens, look at the browser console for the blocked origin, and at **Storage** for the file the `cvs/{cvId}` document points to.
- **The Storage rules deploy asks to grant `firebaserules.firestoreServiceAgent`, or the owner gets "permission denied" on uploads:** do the Part C step 25 check.
- **A source card shows Failing or Degraded:** its "Why" line names the cause. A board that no longer exists no longer makes a source Degraded or a run Partial (ADR-056): the card says "n boards no longer exist" and **Job boards that no longer exist** lists them. Fix that company's `ats.token` in `companies/{id}` (a changed token is probed on the next run) or set `watch` to false (an unwatched company leaves the list). After 3 misses in a row a board is skipped and tried again every 7 days; to force a re-probe without changing the token, delete the company's `lastScan` field in the console. A Partial run says why on its row (**Partial because**). `every board on the host returned not found, so the host looks down` is an outage guard, not dead boards: 3 or more boards on one host all answered 404 in the same run. They are tried again every run and don't appear under "no longer exist"; check the host's status page before touching any company. `the site asked us to slow down`: wait for the next scan; Adzuna's daily quota resets at midnight UK time. `robots.txt does not allow it` or a changed response shape: switch the source off with `disabledSources` and open an issue.
- **A source card says "Paused until <time>":** that site sent a long Retry-After (a rate limit), so scans skip it until then and it resumes on its own. If it keeps happening, switch the source off with `disabledSources` for a while.
- **Scan now says "A scan is already running"** long after the last one: a scan that died leaves `locks/scan` for 12 minutes, then the next scan takes over. "Importing alerts, try again in a minute" is the Gmail bridge holding the lock, which a killed ingest keeps for at most 3 minutes.
- **The Gmail bridge isn't ingesting** (System → Gmail alerts shows an old "Last ingest", or none): open the Apps Script project → **Executions**. A `run` that failed with a Script Property error is a missing `HIREFRAME_INGEST_URL` or `HIREFRAME_HMAC_SECRET` (Part G step 81); "label does not exist" is a missing Gmail label. A **403** from the function means the invoker binding is missing (step 80). A **401** means the secrets differ: set the script property to the secret's current value (`gcloud secrets versions access latest --secret=INGEST_HMAC_SECRET` in Cloud Shell); a 401 only on some runs can also be the trigger's clock being more than 5 minutes off. A **503 `busy`** is a scan or another ingest holding the lock; the next trigger retries, nothing is lost. The 30-minute trigger is gone after a project copy: run `setup` again.
- **No digest arrived** (Part I step 93): open the Apps Script project → **Executions**. No `digestMorning` or `digestFallback` execution at all means the triggers are missing: open **Triggers** and run `setup`. A failed execution with a Script Property error is a missing `HIREFRAME_DIGEST_URL` or `HIREFRAME_HMAC_SECRET`. The log lines are `digest.skipped` (`weekend`, `already_sent`, `in_progress`, `locked`; a fallback or `digestNow` that can't get the lock in 120 s fails with `digest_lock_unavailable` instead), `digest.now` (with `isoWeekday`), `digest.request_failed` (with a `code`) and `digest.sent` (with the state). A `digest.request_failed` morning with a sent fallback email "unavailable (code)" is the code to chase: `http_401` secrets differ or the clock is more than 5 minutes off, `http_403` the invoker binding (step 91.3), `http_400` the day (the function only answers for the London day), `http_500` see the `getDigest` logs. `digest.send_failed` is Gmail's mail quota or an unaccepted permission. A digest saying the scan is missing or failed is correct: look at System.
- **System shows "Gmail alerts" Failing or Degraded, "some alert emails could not be read":** a sender changed its layout (the Unread count and the sender table say which). LinkedIn emails with job links but no readable card are counted, relabelled `hireframe/done` and not guessed. Send Claude a real alert with the values replaced by fake ones (never the raw email) so the parser and its fixture can be updated.
- **"…waiting for the daily AI limit":** alert emails from senders other than LinkedIn are read with the cheap model, capped at 10p a day (`config/app.alerts.dailyCapPence` overrides it). Over the cap they stay under `hireframe/alerts` and are tried again on the next trigger, so they catch up the next day.
- **Deploy fails with 403 on a Reed or Adzuna secret:** Part D step 39 hasn't run.
- **`scheduledScan` never runs, or Cloud Scheduler shows `PERMISSION_DENIED`:** the scheduler's service account can't invoke the function. Do Part E step 68. If the deploy failed creating the schedule, do Part E step 54 and re-run the deploy.
- **A new scheduled function has no schedule after its first deploy** (the deploy said "Failed to set invoker function <fn>", and a re-run says "Skipped (No changes detected)"). The Firebase CLI sets the function's invoker before it creates the Cloud Scheduler job. The deploy account can't set IAM, so the job is never created, and later deploys skip the unchanged function. In Cloud Shell:
  ```bash
  PROJECT_ID=hireframe-f6b03; REGION=europe-west2; FN=scheduledScan
  FNS=hireframe-fns@$PROJECT_ID.iam.gserviceaccount.com
  gcloud config set project $PROJECT_ID
  gcloud functions add-invoker-policy-binding $FN --region=$REGION --member=serviceAccount:$FNS
  URI=$(gcloud functions describe $FN --region=$REGION --gen2 --format='value(serviceConfig.uri)')
  gcloud scheduler jobs create http firebase-schedule-$FN-$REGION --location=$REGION --schedule='30 7,17 * * 1-5' --time-zone='Europe/London' --uri="$URI" --http-method=POST --oidc-service-account-email=$FNS --attempt-deadline=540s --max-retry-attempts=0
  gcloud scheduler jobs run firebase-schedule-$FN-$REGION --location=$REGION
  ```
  - Use exactly this job name, so later deploys update the job.
  - The schedule must match `SCHEDULE` in `functions/src/config.ts`.
  - The invoker must be **only** `hireframe-fns`. Any other member makes every later deploy that changes the function fail before it updates the schedule. Remove extras with `gcloud functions remove-invoker-policy-binding`.
  - Within 10 minutes, **System** shows a "Scheduled" run.
- **`generateCvs` has no schedule after its first deploy** (the deploy said "Failed to set invoker function generateCvs", and a re-run says "Skipped (No changes detected)"). The same cause and fix as the `scheduledScan` entry above, with this function's own schedule. In Cloud Shell:
  ```bash
  PROJECT_ID=hireframe-f6b03; REGION=europe-west2; FN=generateCvs
  FNS=hireframe-fns@$PROJECT_ID.iam.gserviceaccount.com
  gcloud config set project $PROJECT_ID
  gcloud functions add-invoker-policy-binding $FN --region=$REGION --member=serviceAccount:$FNS
  URI=$(gcloud functions describe $FN --region=$REGION --gen2 --format='value(serviceConfig.uri)')
  gcloud scheduler jobs create http firebase-schedule-$FN-$REGION --location=$REGION --schedule='*/10 7-23 * * *' --time-zone='Europe/London' --uri="$URI" --http-method=POST --oidc-service-account-email=$FNS --attempt-deadline=540s --max-retry-attempts=0
  gcloud scheduler jobs run firebase-schedule-$FN-$REGION --location=$REGION
  ```
  - Use exactly this job name and the schedule in `CV_WORKER_SCHEDULE` (`functions/src/config.ts`); the invoker must be **only** `hireframe-fns`.
  - Within 10 minutes a Generating application moves on (Pipeline), or becomes Chosen with the reason.
- **An application stays at Generating for more than 30 minutes:** the worker runs every 10 minutes from 07:00 to 23:50 London time (a job started later waits for 07:00). Check **Cloud Scheduler** for `generateCvs`: a last result of `PERMISSION_DENIED` is the invoker (step 94.4). A job whose run was killed keeps its counted attempt and, after two, becomes Chosen with "attempts exhausted": press **Retry**.
- **Pipeline shows "Couldn't load these applications", or the Applied list is empty with Applied jobs:** one of the two `applications` indexes isn't Enabled (step 94.2).
- **A scan fails with `FAILED_PRECONDITION` and "requires an index":** the funnel's indexes are still building or weren't deployed. Wait until **Firestore → Indexes** shows them Enabled (Part E step 66), then scan again.
- **Jobs stuck "for review":** the model's output was unusable after a retry (`jobs.review.code`: `refusal`, `max_tokens` or `schema`). Re-score picks them up again; if one keeps failing, open an issue with the job ID (never paste the posting into chat).
- **Runs keep stopping early with "run budget used":** System shows a reason per stage (Triage, Deep reads). A stage stops on the budget only when its next call can't fit even with nothing in flight, so the backlog is larger than one run's lease. It catches up over a few runs. To go faster, raise `config/app.monthlyCapPence` or set `config/app.funnel.runBudgetPence` (Part E step 72).
- **CI fails with "recordings stale":** a prompt, schema or golden case changed. Run `LIVE=1 npm run eval` locally and commit `evals/recordings.jsonl` (`evals/README.md`).
- **"The monthly AI spend cap has been reached":** check `usage/{yyyy-mm}` in Firestore. Raise `config/app.monthlyCapPence` deliberately, or wait for next month. Stale `reservations` entries expire on their own after 15 minutes.
- **`purgeOldData` has no schedule after its first deploy** (C13b; "Failed to set invoker function purgeOldData"). The same cause and fix as `generateCvs`. In Cloud Shell:
  ```bash
  P=hireframe-f6b03; R=europe-west2; FN=purgeOldData
  FNS=hireframe-fns@$P.iam.gserviceaccount.com
  gcloud functions add-invoker-policy-binding $FN --region=$R --member=serviceAccount:$FNS --project=$P
  gcloud scheduler jobs create http firebase-schedule-$FN-$R --location=$R --schedule='30 3 * * *' --time-zone='Europe/London' --uri="$(gcloud functions describe $FN --region=$R --gen2 --project=$P --format='value(serviceConfig.uri)')" --http-method=POST --oidc-service-account-email=$FNS --attempt-deadline=300s --max-retry-attempts=0 --project=$P   # C13b
  gcloud scheduler jobs run firebase-schedule-$FN-$R --location=$R --project=$P
  ```
  - Use exactly this job name; the invoker must be **only** `hireframe-fns`.
  - Then re-run C12 and C13 and expect step 100's output.
- **Delete all my data stopped part-way:** reopen the dialog and press **Continue**; every pass is safe to rerun. The scan lock (`wipe` holder) goes stale after 3 minutes if the page was closed, so scans resume by themselves.
- **Full erase after a wipe:** backups keep the old data for 8 weeks, and Storage soft delete keeps deleted CV files (and uploads, when ticked) restorable for 7 days. To erase the backups now, list them (C17) and delete each (C20b): `gcloud firestore backups delete --location=europe-west2 --backup=<BACKUP_ID> --project=hireframe-f6b03`. This runbook can't erase soft-deleted files early (`gcloud storage ls --soft-deleted` lists them); they expire by themselves after 7 days.
- **Data lost:** restore the newest READY backup into a new database named `restore-<date>` (step 103, C18 with that name), read what is needed there, then stop and decide with Claude how to bring it back. No automated path back is built.
- **`billingGuard` logs nothing after a publish** (Part K step K12): the topic's push subscription can't mint the OIDC token for the function. Cause: removing the Pub/Sub service agent's project-level `roles/iam.serviceAccountTokenCreator` (K9). Grant it on the guard account only, which leaves the project policy unchanged (shown in chat first; the variables are Part K's setup block):
  ```bash
  gcloud iam service-accounts add-iam-policy-binding $GUARD --member=serviceAccount:$PSA --role=roles/iam.serviceAccountTokenCreator --project=$P
  gcloud iam service-accounts get-iam-policy $GUARD --project=$P --format='value(bindings.role,bindings.members)'
  ```
  The second command must show it beside the deployer's `serviceAccountUser`. Then publish the below-threshold message again (with a `costIntervalStart` in the current Pacific month, see Part L's rules) and expect `billing_guard.below` within 2 minutes. Rollback: the same command with `remove-iam-policy-binding`. If it still logs nothing, check C46 (the only invoker is `hireframe-billing-guard@…`) and C14b (the trigger's service account). Record the live option in ADR-059.
- **Billing was disabled** (the kill switch tripped, or billing was unlinked by hand): everything paid has stopped, and Google may delete resources later, so act the same day. Use Part K's setup block. First find the cause; do not relink blindly. Check `gcloud billing projects describe $P --format='value(billingEnabled,billingAccountName)'` and the guard's logs (`gcloud logging read 'resource.type="cloud_run_revision" AND resource.labels.service_name="billingguard"' --project=$P --freshness=2d --limit=20 --format='table(timestamp,severity,jsonPayload.event,jsonPayload.mode,jsonPayload.step,jsonPayload.code)'`): `billing_guard.disabled` means the guard acted, and the budget that fired it (cost against £25) is the thing to read first; a `billing_guard.failed` or no line at all points at a manual unlink or a card problem (see "Project suspended"). When the cause is understood, **before the relink**: (1) find what spent (Billing → Reports, grouped by service and SKU, and `usage/{yyyy-mm}` in Firestore) and stop it; (2) stop the guard tripping again this month. The guard keeps no state (`decide.ts`): any budget message whose month-to-date cost is at or above the `hireframe-kill` amount disables billing, and messages arrive several times a day, so a relink in the same month is undone within hours. The threshold comes from the budget message, so raise `hireframe-kill` above the month's cost (shown in chat first and recorded in the incident note): `gcloud billing budgets update $BUDGET --billing-account=$BILLING --budget-amount=<NEW_AMOUNT>GBP`. Then relink: `gcloud billing projects link $P --billing-account=$BILLING` (shown in chat first). If the budgets API call is refused or the API was disabled, use the console instead: Billing → Budgets & alerts → hireframe-kill → Edit. **Restore the budget** as its own step, deliberately next month and before the guard is armed: `gcloud billing budgets update $BUDGET --billing-account=$BILLING --budget-amount=25GBP` (shown in chat first). Record both the raise and the restore, with their dates and amounts, in the incident note. **After the relink:** resume any scheduler job that isn't ENABLED (`gcloud scheduler jobs resume <job> --location=$R --project=$P`), run K27's C14 table to confirm all 14 functions still exist, then C3 (the C3 list, "Every release" step 4: scheduler jobs may need re-enabling), a **Scan now** (System shows Succeeded) and a backup check (`gcloud firestore backups list --location=$R --project=$P`, newest READY, ADR-058). Until v1.0.1 arms it (the role grant, Part L B6) the guard can't disable anything, so until then billing is only disabled by hand or by Google.
- **Project suspended (card declined):** the £50 card limit declined a charge, Google suspended the project and the app is down. Open the console → **Billing** → **Payment method**, fix or replace the card and clear the outstanding balance, then follow Google's reinstatement prompt for the project. Normal spend is near zero, so find what spent first (Billing → Reports, `usage/{yyyy-mm}` in Firestore). When the project is back, check `billingEnabled` as above, then the C3 list, a **Scan now** and a backup check, as in "Billing was disabled".
- **Editor removal: 403 on `gcf-v2-*`** (K25: a build log shows a 403 on a `gcf-v2-*` bucket, so the conditional `objectViewer` did not match). Fix forward and keep the proof: leave Editor off, give the build account the role on each bucket (shown in chat first), wait 2 minutes, then **Re-run failed jobs**:
  ```bash
  gcloud storage buckets add-iam-policy-binding gs://<bucket> --member=serviceAccount:$COMPUTE --role=roles/storage.objectViewer
  ```
  Use the setup block from Part K. Report the failing build's log line.
- **Rollback the Editor removal** (C40: any other build failure after K24, for example a 403 in an Artifact Registry line of the build log, or a function stays on its old revision). Add Editor back (shown in chat first):
  ```bash
  gcloud projects add-iam-policy-binding $P --member=serviceAccount:$COMPUTE --role=roles/editor --condition=None
  ```
  Wait 2 minutes for the change to propagate, then GitHub → Actions → the failed deploy → **Re-run failed jobs**. The functions that failed kept their old hash, so they rebuild. Report the failing build's log line. The failed functions were then built with Editor, so Path F is unproven: record "Path F unproven; redo K24 with the next bundle change" (a re-run skips unchanged functions, "Every release" item 8), and leave the SECURITY Editor item unticked and K26's diff failing until then.
- **First Pub/Sub function: the CLI's IAM step** (the deploy fails in prepare with "We failed to modify the IAM policy for the project", before anything is deployed): the same pattern as K6 and K9, only when no event function is deployed (for example, `billingGuard` was removed), or for the first function of a new event service such as Storage. Take a `flat` snapshot first (K2). Grant only the bindings the CLI printed, shown in chat first, the way K6 does (`gcloud projects add-iam-policy-binding $P --member=… --role=… --condition=None`), then **Re-run failed jobs**. Afterwards remove exactly those grants with `remove-iam-policy-binding` and diff the snapshot as in K9: nothing may remain except Google's own `roles/pubsub.serviceAgent` line, which is recorded and never removed. For a first Storage trigger, the Cloud Storage agent's `roles/pubsub.publisher` binding stays: removing it stops that trigger's events. If push delivery then stops, see "`billingGuard` logs nothing after a publish".
- **Disarm `billingGuard`** (Part L; after a wrong or forged kill, a guard that rejects real messages, or when the arming is to be undone). Shown in chat first; the variables are Part K's setup block. Step 1 is instant and needs no deploy:
  ```bash
  gcloud projects remove-iam-policy-binding $P --member=serviceAccount:$GUARD --role=roles/billing.projectManager --condition=None
  gcloud projects remove-iam-policy-binding $P --member=serviceAccount:$GUARD --role=roles/browser --condition=None
  flat | grep "serviceAccount:$GUARD"
  ```
  The last command prints nothing. From then on an over-threshold message logs `billing_guard.failed` (`permission_denied`) and nothing is unlinked. Step 2 (a repo change, Claude plus Beeb): set the one line in `functions/deploy-env/hireframe-f6b03.env` to `BILLING_GUARD_MODE=dry_run`, run the gate, and release a patch tag (the normal release steps, Beeb only). Check: `gcloud functions describe billingGuard --region=$R --gen2 --project=$P --format='value(serviceConfig.environmentVariables)'` shows `BILLING_GUARD_MODE: dry_run`, and the K12 below-threshold publish, with a `costIntervalStart` in the current Pacific month (Part L's rules; K12's own example date logs `ignored`), logs `billing_guard.below` with `mode: dry_run`. Re-arm only by repeating Part L B6. If billing was already unlinked, use "Billing was disabled" (#41) as well.
- **API-enabled alert fired** (`hireframe-api-enabled`, Part L A4): someone or something enabled an API, and the deployer cannot, so it was a console or API action by an owner, any remaining Editor or a Google service agent, or a stolen session. Read what happened (the table shows the time, method and API; open the log entry in Logs Explorer for the caller and **don't paste the email**):
  ```bash
  gcloud logging read 'logName="projects/hireframe-f6b03/logs/cloudaudit.googleapis.com%2Factivity" AND protoPayload.serviceName="serviceusage.googleapis.com" AND (protoPayload.methodName:"EnableService" OR protoPayload.methodName:"BatchEnableServices")' --project=$P --freshness=1d --limit=10 --format='table(timestamp,protoPayload.methodName,protoPayload.resourceName)'
  ```
  - **Expected** (Beeb did it, or a console page enabled it on its own, for example a Part K step): record the API and the reason, and keep or disable it. Disable one API at a time and never with `--force`: `gcloud services disable <api> --project=$P`.
  - **Not expected, or `compute.googleapis.com`:** treat the account as possibly stolen. Run the IAM read (`flat`) and diff it against the last snapshot, and run Part L R5, R6 and R17. Disable the API as above. If the guard is armed and anything unexplained can publish to `billing-guard`, **disarm first** (the entry above). Then check Billing → Reports for new spend, the Firebase console's Authentication and Firestore for new users or data, and change the owner's Google password and sessions. Tell Claude: the incident goes into STATUS.
  - Rollback of a disable: `gcloud services enable <api> --project=$P`.

## Local setup (per machine)
1. **Node 22:** run `nvm use` (it reads `.nvmrc`). `.npmrc` sets `engine-strict`, so other versions fail fast.
2. **gitleaks:** `brew install gitleaks`. The pre-commit hook is fail-closed: without gitleaks, commits are blocked.
3. **Java 21** (for the Firebase emulators): `brew install openjdk@21`.
4. **Install:** `npm ci` installs dependencies and the husky git hooks.
5. **Check:** `npm run check` must be clean before every PR. `npm run test:rules` runs the rules tests on the emulators.
6. **Run the app:** `npm run dev` builds the functions, starts the emulators (project `demo-hireframe`, UI on http://127.0.0.1:4000, including Functions) and the app on http://127.0.0.1:5173. Criteria v1 is seeded.
   - In the Google pop-up, pick **Dev Owner** to see the shell.
   - Pick **Add new account** to see "No access".
   - Nothing touches production. CV reading and "Add a fact" use a fake model, which always returns the fake CV's facts. The fake CV's facts and a work-rights setting are seeded. **System → Scan now** uses fake job APIs, a fake watchlist and one seeded LinkedIn-alert job, then runs the funnel on the fake model.
7. **Fake CVs to upload:** `node scripts/make-cv-fixtures.ts` writes `tmp/fixtures/fake-cv.pdf`, `fake-cv.docx` and a `fake-cv-revised` pair (one reworded bullet, to try **Accept change**).
8. **Real model and real job APIs locally (the model costs money):** put `ANTHROPIC_API_KEY=<key>` in `functions/.secret.local` (gitignored), plus `REED_API_KEY`, `ADZUNA_APP_ID` and `ADZUNA_APP_KEY` for those sources, then run `LIVE=1 npm run dev`. Only upload fake CVs. Live scans count against the Reed and Adzuna quotas.

## Building with Claude Code
Open the repo in Claude Code and start with:
> Read CLAUDE.md and every file in docs/. Summarise the plan back to me in 10 lines and list anything ambiguous or risky. Then plan milestone M0 in plan mode. Don't write code until I approve the plan.

Per milestone: "Plan M{n}" → review → approve → build → PR → you test locally (`npm run dev`) → merge → tag if release.

## Daily operation
- Morning: read digest (≤ 20 min). Apply to Apply-verdict jobs; 👍/👎 anything that looks wrong.
- Evening run adds more; check Today when convenient.
- Friday: glance at System (source health, spend) and Near misses for criteria tweaks.

## Incidents
| Symptom | Check | Fix |
|---|---|---|
| No digest | System → last run | Re-run with "Scan now"; check Apps Script executions log |
| Source shows red | Run log errors | Endpoint changed or rate-limited → fix module; run continues without it |
| Spend near cap | usage/{month} | Tighten S1 rules or lower S3 per-run cap; raise cap deliberately |
| Verdicts feel wrong | 👎 notes, eval report | Adjust criteria or rubric; add cases to golden set; re-run eval before deploy |
| Bad deploy | — | `firebase hosting:rollback`; redeploy functions from previous tag |
| Owner sees "No access" | Authentication → Users UID vs `config/app.ownerUid` | Fix `ownerUid` in the Firestore console (see Recovery) |
| Suspected key leak | GitHub alert | Rotate key immediately, update Secret Manager, purge from history |
| Personal data committed | `npm run scan:pii`, review | Remove it; if pushed, rewrite history as in ADR-010 and ask GitHub Support to purge cached commit views |
