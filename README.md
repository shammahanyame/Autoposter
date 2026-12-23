# Kebay Autoposter

**Autonomous content engine for Kebay**, a three-sided waste management marketplace for Cameroon.

## Mission

Run unattended on the owner's Windows machine whenever it is online:

1. Connect to the owner's Facebook **Page** (not personal profile).
2. Generate short-video scripts centered on Kebay.
3. Send scripts to available free AI video generators, producing different realistic clips.
4. Assemble clips, voiceover, and captions into finished vertical videos.
5. Publish videos to Facebook as Reels (as many per day as safely allowed).
6. Track results and improve over time.

The goal: steady, high-volume, **on-brand growth for Kebay** — more downloads, more sign-ups across all three sides of the marketplace, starting in Bamenda, then Yaoundé and Douala.

---

## Quick Start (Sprint 0)

```bash
# 1. Install dependencies
npm install

# 2. Install Chocolatey FFmpeg (one-time)
choco install ffmpeg -y

# 3. Copy config files into the project
cp config/* src/config/

# 4. Set up .env (copy from .env.example)
cp .env.example .env
# Edit .env with your Meta app ID, app secret, and any API keys

# 5. Initialize SQLite database
npx tsc  # compiles TypeScript
node -e "require('./src/db/db.js').dataDir && console.log('db init done')"

# 6. Run a quick test
npm run script:generate  # generates a sample script (dry-run, no LLM key needed if mocked)
```

---

## Prerequisites

- **Windows 10/11** machine
- **Node.js 20+** (verified: v24.12.0)
- **Chocolatey** for FFmpeg: `choco install ffmpeg -y`
- **Meta Developer App** for Facebook Page publishing (see Setup below)
- **API keys** for optional AI video providers (OpenAI key already provided by owner)

---

## Facebook Setup

> **Important**: The Facebook Graph API does **not** allow posting to personal profiles.
> Publishing works for **Pages** only. This system is built to post to the owner's
> **Kebay Facebook Page** (created if it does not exist).

### Step-by-step

1. **Create a Meta Developer app**
   - Go to <https://developers.facebook.com/apps/>
   - Click "Create App" → "For Facebook"
   - Note the **App ID** and **App Secret**

2. **Add Facebook Login for Business**
   - In your app dashboard, add the "Facebook Login for Business" product
   - Set the **Valid OAuth Redirect URIs** to `http://127.0.0.1:4010/auth/facebook/callback`

3. **Get the Page ready**
   - Create a Facebook Page for Kebay (or use an existing one)
   - Make yourself an **admin** of the Page and the Developer app

4. **Run the OAuth flow**
   ```bash
   # Start the local dashboard server
   npm run dev

   # Or use the CLI with an authorization code
   npx tsx src/cli/facebook-connect.ts <authorization_code>
   ```
   - Visit the login URL shown, log in as the Page admin, grant permissions
   - Copy the authorization code from the callback URL
   - Paste it: `tsx src/cli/facebook-connect.ts <code>`

5. **Verify connection**
   ```bash
   # Check if connected
   node -e "const {isConnected}=require('./src/facebook/oauth.js'); console.log(isConnected())"
   ```

The system will store:
- Long-lived user token (≈60 days)
- Page ID and Page access token (encrypted, no expiration subject to invalidation)

---

## Configuration

All config in `config/` (also available in `src/config/` for TypeScript):

| File | Description |
|------|-------------|
| `app.yaml` | Timezone (Africa/Douala), `MAX_POSTS_PER_DAY`, language mix, CTA URL |
| `pillars.yaml` | Content pillars and weights (configurable) |
| `kebay_facts.yaml` | **Only approved source of product claims** — owner edits this |
| `providers.yaml` | Provider order, quotas, enabled flags |
| `brand.yaml` | Colors, logo, tagline, fonts, CTA URLs, hashtags |
| `banned.yaml` | Banned topics and phrases |

---

## Content Pillars (configurable weights in `config/pillars.yaml`)

1. **Sorting tips** — how-to for plastic, organic, metal, glass, e-waste
2. **Waste to income stories** — illustrative (clearly labeled as such)
3. **Green Credits** — explainers and rewards
4. **How Kebay works in 30 seconds** — one for each of the three sides
5. **Recycled-product showcases** — from recycling companies
6. **Clean-town / council announcements**
7. **Myth-busting and quick facts** about waste and recycling in Cameroon
8. **Neighborhood launch teasers** — Bamenda first, then Yaoundé and Douala
9. **Seasonal and event hooks** — World Environment Day, Clean-Up days, rainy-season drainage

> **Content integrity rules** (hard requirements):
> - No fabricated statistics, fake testimonials, fake user names, or fake endorsements
> - Any story framed as illustration or scenario
> - No claims absent from `config/kebay_facts.yaml`
> - No political content, no attacks on individuals, no health or legal claims
> - Always label realistic AI-generated video as AI-generated

---

## Video Specifications

- **Resolution**: 1080x1920, 9:16 vertical
- **Duration**: 15 to 60 seconds
- **Format**: H.264 video, AAC audio
- **Branding**: consistent intro/outro with Kebay logo, "let's recycle" tagline, CTA end card
- **AI disclosure**: "AI-generated" tag/caption disclosure

---

## Provider Layer — Free AI Video Generators

Priority order (pluggable adapters, one file + one config entry each):

1. **Open-source models you run yourself** — e.g. Wan 2.x, LTX-Video, CogVideoX, HunyuanVideo
   - Via local GPU, free Google Colab/Kaggle worker, or Hugging Face Space/Inference endpoint
2. **Official free tiers / trial credits** — verified against current docs:
   - Hugging Face, fal.ai, Replicate, Google AI Studio / Gemini API, Stability
3. **Free stock footage APIs** — Pexels, Pixabay (guaranteed fallback)
4. **Deterministic FFmpeg-built videos** — animated text cards, image slideshows with Ken Burns motion, kinetic captions (last-resort)

Each provider implements the `VideoProvider` interface (`id`, `kind`, `capabilities`, `getQuota()`, `healthCheck()`, `generate()`). The router spreads scenes across providers for variety, with automatic failover, per-provider daily quotas, cooldowns, and health scoring.

---

## LLM Script Generator

Output strict JSON validated with a schema (see `src/pipeline/script-generator.ts`):

```json
{
  "title": "...",
  "language": "en|fr|pcm",
  "pillar": "...",
  "hook": "first 2 seconds text",
  "scenes": [
    { "n": 1, "voiceover": "...", "on_screen_text": "...",
      "visual_prompt": "realistic, vertical, ... Cameroonian neighborhood ...",
      "duration_s": 5 }
  ],
  "cta": "...",
  "caption": "...",
  "hashtags": ["#Kebay", "#LetsRecycle", "#Cameroon", "#Bamenda"],
  "facts_used": ["fact_id_1"]
}
```

Rules:
- Hook in the first 2 seconds; one idea per video; scenes 3–6 seconds
- Visual prompts depict realistic Cameroonian settings (markets, neighborhoods, bins, collectors, recyclers) respectfully, no stereotypes
- No real people's likeness, no logos of other brands
- Facts must come from `config/kebay_facts.yaml`

---

## Dashboard

Local web UI at `http://localhost:4010` (Fastify + lightweight frontend).

- **Live status**: online/offline, queue depth, today's posts vs cap, provider health and quotas, token expiry
- **Preview and approve/reject/edit** any pending video
- Toggle: **Full Auto** vs **Approval Required**
- Pause, resume, kill switch, and "post now"
- Logs, rejected items with reasons, analytics charts
- Config editor for pillars, languages, cap, and schedule

---

## Security & Compliance

- All secrets in `.env` (never committed) or Windows Credential Manager
- Dashboard binds to `localhost` only, with a password
- Structured logs with secrets redacted
- `LICENSES.md` auto-generated from per-asset license metadata
- Meta Platform Terms and community standards notes in README, plus AI disclosure behavior
- Never log or print access tokens

---

## Sprint Plan

| Sprint | Focus |
|--------|-------|
| **0** | Foundations (this sprint) |
| **1** | Facebook connection — Meta app setup, OAuth flow, long-lived token, Page token, test post/Reel |
| **2** | Script engine — LLM adapters with failover, content planner, pillar/language logic, strict JSON schema, facts gate, moderation, duplicate detection |
| **3** | Provider layer — interface, router with failover, quota/health tracking, adapters for Pexels/Pixabay, at least two free-tier API providers, deterministic FFmpeg fallback |
| **4** | Assembly — TTS (EN/FR), Whisper captions, FFmpeg assembler, branded intro/outro, AI disclosure tag, thumbnail, QA gate |
| **5** | Autonomy — persistent queue, scheduler, connectivity watcher, idempotent publishing, retry and dead-letter, Windows service install, crash-recovery tests, auto-tuned daily cap, kill switch |
| **6** | Analytics and dashboard — insights ingestion, scoring, planner reweighting, full dashboard with approval mode, reports |
| **7** | Hardening — security review (OWASP and STRIDE pass), load and soak test (72h simulated run), failure-injection tests, docs, LICENSES.md, install guide for fresh Windows machine |

---

## Acceptance Criteria (Sprint 0)

1. Fresh install following the README gets a working system in under 30 minutes.
2. TypeScript compiles with zero errors (`tsc --noEmit`).
3. Vitest unit tests pass.
4. SQLite schema migrates cleanly.
5. Facebook OAuth flow documented and tested (dry-run mode).
6. Config loader validates all YAML files with Zod.
7. Logger redacts secrets correctly.

---

## Working Rules for the Build Agent

- Work autonomously. Do not ask for confirmation between sprints.
- Before coding any Meta or third-party provider integration, **read the current official docs** and note the date and source in `DECISIONS.md`. Do not assume endpoints, permissions, or free-tier limits from memory.
- When something is blocked on the owner (Meta app creation, login click, API keys), list exactly what is needed in `OWNER_TODO.md` and keep building everything that is not blocked, using mocks and dry-run mode.
- Never use browser automation to evade a free-tier limit, create fake accounts, or scrape logged-in web sessions.
- Never post to Facebook in a test without an explicit dry-run or test-Page flag.
- Prefer boring, reliable solutions. Keep the dependency count low.
- Finish each sprint with: tests green, README updated, sprint report written, commit made.
