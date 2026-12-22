# Telegram Content Bot (@drb/telegram-bot)

A secure, private Telegram intake bot that enables authorized dental clinicians and administrators to create, preview, revise, and approve fully localized (`fa`, `en`, `ru`), SEO-optimized website pages for [dr-khatayee.com](https://dr-khatayee.com) directly from Telegram.

The bot runs as a lightweight, stateless serverless container on **Google Cloud Run** ($0/month idle), while all heavy computation (image optimization, AI writing and translation via Claude Sonnet 5.5 and Haiku 5.5, static site generation, and preview hosting) is orchestrated asynchronously on **GitHub Actions**.

---

## Table of Contents
1. [Architecture Overview](#architecture-overview)
2. [Security & Privacy Guarantees](#security--privacy-guarantees)
3. [Prerequisites](#prerequisites)
4. [Deployment Guide (Cloud Run)](#deployment-guide-cloud-run)
   - [Step 1: Telegram Bot Setup (@BotFather)](#step-1-telegram-bot-setup-botfather)
   - [Step 2: Obtain GitHub Token / Credentials](#step-2-obtain-github-token--credentials)
   - [Step 3: Store Secrets in GCP Secret Manager](#step-3-store-secrets-in-gcp-secret-manager)
   - [Step 4: Build & Deploy Container to Cloud Run](#step-4-build--deploy-container-to-cloud-run)
   - [Step 5: Verify Webhook Registration](#step-5-verify-webhook-registration)
5. [Local Development & Polling Mode](#local-development--polling-mode)
6. [How to Use the Bot](#how-to-use-the-bot)
   - [Command Reference](#command-reference)
   - [Walkthrough: Creating a New Page](#walkthrough-creating-a-new-page)
   - [Content Modes](#content-modes)
   - [AI Models and Cost](#ai-models-and-cost)
   - [Walkthrough: Requesting Revisions](#walkthrough-requesting-revisions)
   - [Walkthrough: Clinical Approval & Publishing](#walkthrough-clinical-approval--publishing)
7. [Operational Safeguards & Troubleshooting](#operational-safeguards--troubleshooting)

---

## Architecture Overview

```
[ Telegram App ]
       │  (1) Dentist sends notes & photos
       ▼
[ Telegram Bot API ]
       │  (2) HTTPS Webhook (verified with secret token)
       ▼
[ Cloud Run: drb-telegram-bot ] ─── (scales to zero when idle)
       │  (3) Authenticates user ID & chat ID (silent drop if unauthorized)
       │  (4) Dispatches workflow via GitHub REST API
       ▼
[ GitHub Actions Runner ]
       ├── Downloads photos from Telegram API
       ├── Sharp: Optimizes & converts to WebP (1800px max, strips EXIF)
       ├── Claude 3.7 Sonnet: Classifies layout, writes SEO Persian copy, translates to EN & RU
       ├── Generates deterministic Expo Router pages & JSON content
       ├── Commits to feature branch `bot/page-<slug>` & creates Draft PR
       ├── Builds static preview with SEO `noindex,nofollow` protection
       ├── Deploys to `preview.dr-khatayee.com` (drb-preview repo)
       └── Sends Telegram notification with preview link & PR details
```

---

## Security & Privacy Guarantees

- **Protected Master Branch & Least Privilege:** The bot is cryptographically and logically prohibited from merging PRs or pushing to `master`/`main`. It can only create branches, push revisions, and deploy previews. Merging to production requires human review and merge directly on GitHub.
- **Strict Silent Drop (Zero-Cost Black Hole):** If an unauthorized user or crawler messages the bot, the bot **does not reply**. It returns immediately with zero outbound network calls, keeping Cloud Run asleep and preventing bot discovery, reconnaissance, and API quota exhaustion.
- **Fail-Closed Webhook Ingress:** Requires `TELEGRAM_WEBHOOK_SECRET` ($\ge 32$ characters). Unauthenticated HTTP calls directly to Cloud Run are rejected immediately (`401 Unauthorized`) before any bot code runs.
- **User & Chat Allowlisting:** Only Telegram User IDs listed in `ALLOWED_TELEGRAM_IDS` can use the bot. If `ALLOWED_CHAT_IDS` is set, requests outside the authorized 1-on-1 chat or group are silently dropped.
- **Stateless Cold-Start Rehydration:** The bot does not require an external database. If Cloud Run restarts or scales down to zero, `/status`, `/revise`, and `/approve` query the GitHub API to seamlessly restore the active PR, branch, and slug.
- **Anti-Abuse Rate Limits:** 
  - Max 5 page dispatches per user per 24 hours.
  - 15 runs/day repository-wide workflow circuit breaker.
  - Maximum 10 photos per session.

---

## Prerequisites

1. **Google Cloud Platform (GCP) Account:**
   - A GCP project with **Cloud Run Admin API**, **Cloud Build API**, and **Secret Manager API** enabled.
   - [Google Cloud CLI (`gcloud`)](https://cloud.google.com/sdk/docs/install) installed and logged in (`gcloud auth login`).
2. **Telegram Account:**
   - Access to [@BotFather](https://t.me/botfather).
3. **GitHub Repository Access:**
   - Write access to `arash-a2k/drb` and `arash-a2k/drb-preview`.
   - Anthropic API key added to repository secrets as `ANTHROPIC_API_KEY`.
   - Deploy key with write access to `drb-preview` added as `PREVIEW_DEPLOY_KEY`.

---

## Deployment Guide (Cloud Run)

### Step 1: Telegram Bot Setup (@BotFather)

1. Open Telegram and search for [@BotFather](https://t.me/botfather).
2. Send `/newbot`, choose a name (e.g. `Dr. Khatayee Content Bot`) and a unique username ending in `bot` (e.g. `drkhatayee_content_bot`).
3. Save the **Bot Token** returned by BotFather (e.g., `7123456789:AAH...`).
4. **Configure Privacy Settings:**
   - Send `/setprivacy` -> Select your bot -> Choose **ENABLE** (Default). This ensures that if the bot is in a group chat, it only receives messages prefixed with `/` commands or explicitly mentioning the bot.
   - Send `/setinline` -> Select your bot -> Choose **Disable** (Prevents public mention indexing).
5. **Register Bot Commands:**
   Send `/setcommands` to `@BotFather`, select your bot, and paste the following:
   ```text
   newpage - Start a new page draft session
   status - Show the active draft or PR stage
   revise - Request changes to preview: /revise <notes>
   approve - Approve the current preview for publishing
   cancel - Clear current draft session
   help - List available commands
   ```
6. **Get your Telegram User ID:**
   Message [@userinfobot](https://t.me/userinfobot) to find your numeric Telegram ID (e.g., `123456789`).

---

### Step 2: Obtain GitHub Token / Credentials

Create a GitHub Personal Access Token (Classic) or fine-grained token with `repo` and `workflow` (or `actions:write`) permissions:
- Go to GitHub -> **Settings** -> **Developer settings** -> **Personal access tokens** -> **Generate new token**.
- Select scopes: `repo` (Full control) and `workflow` (Update GitHub Action workflows).
- Alternatively, you can use a GitHub App with installation credentials (configured via `GITHUB_APP_ID`, `GITHUB_INSTALLATION_ID`, and `GITHUB_APP_PRIVATE_KEY`).

---

### Step 3: Configure GitHub Repository Secrets (Actions Workflows)

The preview generation workflows (`bot-create-page.yml` and `bot-revise-page.yml`) run on **GitHub Actions** and require repository secrets.

Add these secrets in GitHub under **Settings $\rightarrow$ Secrets and variables $\rightarrow$ Actions** (or via `gh secret set`):

| Secret | Purpose | Source |
| :--- | :--- | :--- |
| `TELEGRAM_BOT_TOKEN` | Download uploaded Telegram photos and send completion/status notifications | Token from `@BotFather` |
| `ANTHROPIC_API_KEY` | AI multi-language translation (`fa`, `en`, `ru`) and draft structuring via Claude | Console at `console.anthropic.com` |
| `BOT_GITHUB_TOKEN` | Push the `bot/page-...` branch and open the GitHub Pull Request | GitHub PAT with `repo` / `actions:write` |
| `PREVIEW_DEPLOY_KEY` | SSH Private Key (ed25519) to push static preview builds to `arash-a2k/drb-preview` | Generated SSH deploy key added with Write access to `drb-preview` |

CLI setup via `gh`:
```bash
gh secret set TELEGRAM_BOT_TOKEN --body "YOUR_TELEGRAM_BOT_TOKEN"
gh secret set ANTHROPIC_API_KEY --body "YOUR_ANTHROPIC_API_KEY"
gh secret set BOT_GITHUB_TOKEN --body "YOUR_GITHUB_TOKEN"

# Preview Deploy Key Setup:
ssh-keygen -t ed25519 -C "drb-preview-deploy-key" -N "" -f /tmp/id_preview
gh repo deploy-key add /tmp/id_preview.pub --repo arash-a2k/drb-preview --title "drb-actions-preview-deploy" --allow-write
gh secret set PREVIEW_DEPLOY_KEY --repo arash-a2k/drb < /tmp/id_preview
rm -f /tmp/id_preview /tmp/id_preview.pub
```

---

### Step 4: Store Secrets in GCP Secret Manager (Cloud Run Bot)

Set your GCP project:
```bash
gcloud config set project dr-bob-website
PROJECT_ID="dr-bob-website"
```

Create the required secrets:

```bash
# 1. Telegram Bot Token
echo -n "YOUR_TELEGRAM_BOT_TOKEN" | gcloud secrets create TELEGRAM_BOT_TOKEN --data-file=-

# 2. GitHub Token (needs actions:write / repo permissions)
echo -n "YOUR_GITHUB_TOKEN" | gcloud secrets create GITHUB_TOKEN --data-file=-

# 3. Allowed User IDs (comma-separated numeric IDs, NOT usernames like @handle)
# To find your numeric Telegram user ID, message @userinfobot or @raw_data_bot on Telegram
echo -n "123456789,987654321" | gcloud secrets create ALLOWED_TELEGRAM_IDS --data-file=-

# 4. Webhook Secret Token (Random string, min 32 chars)
openssl rand -hex 20 | tr -d '\n' | gcloud secrets create TELEGRAM_WEBHOOK_SECRET --data-file=-

# 5. (Optional) Allowed Chat IDs (if restricting bot to a specific private group or chat)
# For Telegram supergroups, IDs are negative numbers (e.g., -100123456789)
echo -n "-100123456789" | gcloud secrets create ALLOWED_CHAT_IDS --data-file=-
```

> [!IMPORTANT]
> **Grant Secret Manager Access to Cloud Run:**  
> By default, Cloud Run uses the Compute Engine default service account (`PROJECT_NUMBER-compute@developer.gserviceaccount.com`), which does not have permission to read secrets. You must grant it the `Secret Manager Secret Accessor` role, or Cloud Run will fail to deploy:
> ```bash
> PROJECT_NUMBER=$(gcloud projects describe dr-bob-website --format='value(projectNumber)')
>
> gcloud projects add-iam-policy-binding dr-bob-website \
>   --member="serviceAccount:${PROJECT_NUMBER}-compute@developer.gserviceaccount.com" \
>   --role="roles/secretmanager.secretAccessor"
> ```

---

### Step 5: Configure Cloud Storage for Drafts (30-Day Auto-Deletion)

To ensure active draft sessions and rerun states survive Cloud Run scale-to-zero and container restarts, drafts are persisted under `drafts/` in your existing primary Cloud Storage bucket (`gs://dr-bob-website.appspot.com`).

Apply a 30-day automatic deletion lifecycle rule on the `drafts/` path so old drafts are automatically purged:

```bash
cat << 'EOF' > /tmp/gcs-lifecycle-drafts.json
{
  "rule": [
    {
      "action": {"type": "Delete"},
      "condition": {
        "age": 30,
        "matchesPrefix": ["drafts/"]
      }
    }
  ]
}
EOF

gcloud storage buckets update gs://dr-bob-website.appspot.com --lifecycle-file=/tmp/gcs-lifecycle-drafts.json
rm -f /tmp/gcs-lifecycle-drafts.json
```

---

### Step 6: Build & Deploy Container to Cloud Run

> [!IMPORTANT]
> The build must be submitted from the **root of the `drb` repository** because `packages/telegram-bot/Dockerfile` copies the root workspace manifests (`package.json`, `package-lock.json`).

From the root directory of `drb`:

```bash
# 1. Build and push container to Google Artifact Registry / Container Registry
gcloud builds submit \
  --config packages/telegram-bot/cloudbuild.yaml \
  --substitutions _IMAGE_TAG="gcr.io/dr-bob-website/drb-telegram-bot:latest" \
  .

# 2. Deploy service to Cloud Run
gcloud run deploy drb-telegram-bot \
  --image "gcr.io/dr-bob-website/drb-telegram-bot:latest" \
  --platform managed \
  --region europe-west1 \
  --allow-unauthenticated \
  --min-instances 0 \
  --max-instances 1 \
  --memory 256Mi \
  --set-env-vars GITHUB_REPO="arash-a2k/drb" \
  --set-secrets TELEGRAM_BOT_TOKEN=TELEGRAM_BOT_TOKEN:latest \
  --set-secrets GITHUB_TOKEN=GITHUB_TOKEN:latest \
  --set-secrets ALLOWED_TELEGRAM_IDS=ALLOWED_TELEGRAM_IDS:latest \
  --set-secrets TELEGRAM_WEBHOOK_SECRET=TELEGRAM_WEBHOOK_SECRET:latest \
  --set-secrets ALLOWED_CHAT_IDS=ALLOWED_CHAT_IDS:latest
```
*(If you configured `ALLOWED_CHAT_IDS`, append `--set-secrets ALLOWED_CHAT_IDS=ALLOWED_CHAT_IDS:latest` to the command).*

---

### Step 7: Verify Webhook Registration

Once deployed, retrieve the assigned Cloud Run public URL:
```bash
SERVICE_URL=$(gcloud run services describe drb-telegram-bot --region europe-west1 --format 'value(status.url)')
echo "Cloud Run URL: $SERVICE_URL"
```

Update the Cloud Run service environment variable with its own public URL:
```bash
gcloud run services update drb-telegram-bot \
  --region europe-west1 \
  --update-env-vars WEBHOOK_URL="$SERVICE_URL"
```

The bot's startup code (`src/index.ts`) automatically registers the webhook with Telegram:
- It calls `bot.api.setWebhook(WEBHOOK_URL, { secret_token: TELEGRAM_WEBHOOK_SECRET })`.
- Telegram will now deliver all updates securely via HTTPS POST to your Cloud Run endpoint.

To verify health:
```bash
curl "$SERVICE_URL/healthz"
# Expected response: {"status":"ok","service":"telegram-bot"}
```

---

## Local Development & Polling Mode

For local development or testing without Cloud Run, you can run the bot in long-polling mode:

1. Create a local `.env` file in `packages/telegram-bot/`:
   ```bash
   TELEGRAM_BOT_TOKEN="your_bot_token"
   ALLOWED_TELEGRAM_IDS="your_telegram_id"
   ADMIN_TELEGRAM_IDS="your_telegram_id"
   GITHUB_TOKEN="your_github_token"
   GITHUB_REPO="arash-a2k/drb"
   ```
   *(Do not set `WEBHOOK_URL` locally — omitting it enables long-polling mode automatically).*

2. Run the test smoke suite:
   ```bash
   npm run bot:smoke
   ```

3. Start the bot locally:
   ```bash
   npm run bot:dev
   ```

---

## How to Use the Bot

### Command Reference

| Command | Permission | Description |
|---|---|---|
| `/start` | Allowlisted | Verifies authorization and displays a greeting. |
| `/help` | Allowlisted | Lists available commands. |
| `/newpage` | Allowlisted | Clears any pending intake buffer and starts a fresh page creation draft. |
| `/cancel` | Allowlisted | Discards the current draft session. |
| `/status` | Allowlisted | Displays active draft intake card, or queries GitHub for the current open PR and stage. |
| `/revise <notes>` | Allowlisted | Requests changes on the active preview (e.g. `/revise shorten intro and focus on ceramic veneers`). |
| `/photos` | Allowlisted | Shows the photos numbered: tap ⭐ to make one the main photo (the first photo, at the top of the page), 🗑 to remove one, or send the order as numbers (`3 1 2`). Before generation the draft card's **Photos** button does the same and saves at once; on an open PR the changes are sent with **Apply**, and the preview is rebuilt without an AI call. |
| `/approve` | Allowlisted | Clinically approves the current preview. Marks PR ready for review and records clinician sign-off on GitHub. |

---

### Walkthrough: Creating a New Page

```
Dentist                         Telegram Bot                       GitHub Actions
   │                                  │                                  │
   │─── /newpage ────────────────────>│                                  │
   │<── "Send notes & photos" ────────│                                  │
   │                                  │                                  │
   │─── Sends photos (up to 10) ─────>│                                  │
   │─── Sends Persian treatment text >│                                  │
   │<── Interactive Draft Card ───────│                                  │
   │    [🚀 Generate Preview]         │                                  │
   │                                  │                                  │
   │─── Taps [🚀 Generate Preview] ──>│                                  │
   │<── "⏳ Building preview (~90s)" ─│─── Dispatches bot-create-page ──>│
   │                                  │                                  │
   │<── "🎉 Preview is Ready! ────────┼──────────────────────────────────│
   │     🔗 preview.dr-khatayee.com   │                                  │
   │     📦 Draft PR #42"             │                                  │
```

1. **Start Draft:** Send `/newpage` to the bot.
2. **Send Content:**
   - Send the title or raw treatment notes in Persian. The first line of the first message is treated as the tentative title.
   - You can send the text in several messages: each one is added to the draft, in order (up to 12,000 characters). Photo captions are added too.
   - Send photos (before/after clinical pictures). You can send up to 10 photos.
   - Once a draft has been sent for generation, new messages start a new draft; use `/revise` to change the generated page.
3. **Choose a mode:** The summary card shows the current mode; tap the mode button to switch (see [Content Modes](#content-modes)).
4. **Generate:** Tap **🚀 Generate Preview**.
5. **Wait a few minutes:** GitHub Actions downloads the high-res photos, optimizes them to WebP via `sharp`, writes the Persian page with Claude, has a second Claude pass check it against your text, translates it to English and Russian, validates schemas, creates a draft PR, and deploys the static preview.
6. **Inspect Preview:** The bot sends you a notification with:
   - Live preview link (e.g., `https://preview.dr-khatayee.com/fa/treatments/dental-implants`).
   - GitHub Draft PR link.

---

### Content Modes

Each draft has a mode, chosen on the summary card before generating. The default is **🪶 Light Touch**.

| Mode | What happens to your text | When to use it |
|---|---|---|
| 🪶 **Light Touch** (`preserve`) | Your sentences stay, in order and in your tone. The bot splits the text into sections with headings, fixes spelling and half-spaces, works in a few keywords, and writes the search title and description. A code check rejects output that keeps less than 80% of your words or adds more than a few headings' and keywords' worth of new ones. | You have written the page and want it published as you wrote it. |
| ✍️ **SEO Rewrite** (`rewrite`) | The bot restructures your text into a full search-optimised page: intro summary, question-style headings, keywords, FAQ from your answers. Every fact must still come from your text. | You sent notes or a rough draft and want a polished page. |

In both modes:
- **A second AI pass checks the page against your text.** It looks for claims you did not make, points it left out, changed meaning, and pricing. If it finds problems, the page is rewritten once with that feedback. Anything still flagged after that is listed in the draft PR under "Fidelity reviewer notes", and the Telegram message tells you how many items there are.
- **No pricing, ever.** The pages never state prices, ranges, cost factors, discounts, installments or "affordable/cheap" claims. Anything about cost becomes a sentence asking the patient to call the office, using the numbers in `translations/contact.json`. Code checks reject pricing in every language, and revisions that ask for prices are refused.
- The Persian page is copied into the site by code; the translation step only produces English and Russian, so it cannot change the Persian.

Revisions (`/revise`) keep the mode the page was created with.

### AI Models and Cost

Each pipeline step uses its own model. Override any of them with a GitHub repository variable (Settings → Secrets and variables → Actions → Variables); leave it unset to use the default.

| Step | Default model | Repository variable |
|---|---|---|
| Choose page layout | `claude-haiku-5-5` | `ANTHROPIC_MODEL_CLASSIFY` |
| Write the Persian page (both modes) | `claude-sonnet-5-5` | `ANTHROPIC_MODEL_WRITE` |
| Check the page against your text | `claude-sonnet-5-5` | `ANTHROPIC_MODEL_REVIEW` |
| Translate to English and Russian | `claude-sonnet-5-5` | `ANTHROPIC_MODEL_TRANSLATE` |
| Apply `/revise` requests | `claude-sonnet-5-5` | `ANTHROPIC_MODEL_REVISE` |

Expected cost is roughly $0.20 per page with the defaults (about $0.35 if `ANTHROPIC_MODEL_WRITE` is set to `claude-opus-5-5`). Every model call logs its token usage as `[ai] <step> model=... input_tokens=... output_tokens=...` in the workflow run, so the real cost can be checked there.

The older `ANTHROPIC_MODEL` and `ANTHROPIC_MAX_TOKENS` variables are no longer read; delete them if they are set.

---

### Walkthrough: Requesting Revisions

If the preview needs modifications (e.g. copy adjustments, emphasis on materials, tone change):

1. Type:
   ```text
   /revise make the introduction shorter and mention that the treatment takes one session
   ```
2. The bot rehydrates your session from the active GitHub PR, dispatches `bot-revise-page.yml`, and responds:
   ```text
   ⏳ Revision submitted! GitHub Actions is updating preview for dental-implants...
   ```
3. Once updated, you will receive a new notification that the preview has been refreshed.

---

### Walkthrough: Clinical Approval & Publishing

In compliance with clinical and patient privacy standards, every newly generated page begins as a **Draft PR** with a Clinical Privacy Checklist:
- [ ] Patient consent verified for clinical photos.
- [ ] No patient identifiable information (PHI/names/records) in images or text.
- [ ] Medical claims and contraindications clinically accurate.
- [ ] Approved by supervising clinician.

#### Step 1: Clinician Sign-off (`/approve`)
When the supervising dentist is satisfied with the preview:
```text
/approve
```
The bot:
1. Locates the open PR on GitHub.
2. Posts a signed clinical approval comment containing the clinician's Telegram username, ID, and audit timestamp.
3. Marks the Pull Request as **Ready for Review** (un-drafts it).

#### Step 2: Human Review & Merge to Production on GitHub
For safety, quality control, and branch protection, **the bot cannot merge pull requests to master**.
Once clinical approval is recorded via `/approve`:
1. A repository maintainer reviews the Pull Request on GitHub.
2. Verifies that all automated CI checks (schema validation, static web export, smoke tests) pass and that the clinician sign-off comment is present.
3. Merges the PR directly on GitHub (**Squash and merge**).
4. GitHub Pages automatically rebuilds and deploys the production website (`dr-khatayee.com`).

---

## Operational Safeguards & Troubleshooting

### Daily Rate Limit Trip
- If a user sends more than 5 requests in 24 hours, the bot blocks the dispatch with:
  `⚠️ Daily limit reached: You have reached the maximum limit of 5 page generations/revisions per 24 hours.`
- If the repository experiences more than 15 total workflow runs in a day, the workflow circuit breaker trips to protect GitHub Actions quota.

### Slug Collision
- If a page title produces a slug that conflicts with an existing page (or reserved routes like `contact`, `about`, `home`), the workflow halts safely and sends an actionable message:
  `❌ Page generation failed: slug "contact" is already in use by an existing page.`
- Fix: Use `/newpage` with a more descriptive title (e.g. `Emergency Contact Consultation`).

### Checking Cloud Run Logs
To view live logs from Cloud Run:
```bash
gcloud run services logs read drb-telegram-bot --region europe-west1 --limit 50
```
*(All rejected unauthorized requests are logged as `Blocked unauthorized Telegram user (silent drop)` with zero replies sent).*
