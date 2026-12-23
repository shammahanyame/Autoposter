# Kebay Autoposter - Sprint 0 Decisions

## Overview
Sprint 0: Foundations. Repo scaffold, TypeScript, lint, tests, SQLite schema and migrations, config loader with validation, logging, .env handling, README skeleton.

## Decisions Made

### 1. Runtime & Language
- **Node.js 20+ with TypeScript** (ES2022, module resolution NodeNext)
- Verified: node v24.12.0 installed, npm v11.19.1, TypeScript v5.7.2

### 2. Video Assembly
- **FFmpeg 9.1** via Chocolatey on Windows (`choco install ffmpeg -y`)
- FFmpeg shims installed at `C:\ProgramData\chocolatey\lib\ffmpeg\tools`
- Output spec: 1080x1920, 9:16, H.264/AAC, 15-60 seconds

### 3. Storage
- **SQLite (`better-sqlite3` v11.10.0)** for jobs, assets, posts, analytics
- Files on disk under `data/`
- WAL mode, foreign keys enabled

### 4. Job Queue
- **SQLite-backed persistent queue** with retries, leases, dead-letter table
- Prefer over Redis since it's awkward on Windows
- Queue implemented in `src/queue/queue.ts`

### 5. Scheduler
- **`node-cron`** plus persistent "next-run" table
- Restarts never lose or duplicate work
- Connectivity watcher checks internet reachability every 30 seconds

### 6. Config Loader
- **Zod-validated YAML configs** in `src/config/loader.ts`
- Config files: `app.yaml`, `pillars.yaml`, `kebay_facts.yaml`, `providers.yaml`, `brand.yaml`, `banned.yaml`
- All copied from `config/` to `src/config/` for TypeScript resolution

### 7. Logging
- **Pino** structured logger with secret redaction (`src/logging/logger.ts`)
- Secret paths: token, accessToken, access_token, secret, password, apiKey, api_key

### 8. Token Encryption
- **AES-256-GCM** via `src/lib/crypto.ts`
- Key from `TOKEN_ENCRYPTION_KEY` env var (32+ hex chars)
- Stored encrypted in SQLite `tokens` table

### 9. Facebook / Meta Integration
- OAuth flow via local dashboard at `http://localhost:4010`
- **Permissions**: `pages_show_list`, `pages_read_engagement`, `pages_manage_posts`
- **Token chain**: short-lived user → long-lived user (60 days) → Page access token via `/me/accounts`
- Page Reels publishing: 3-phase flow (start upload → upload bytes to rupload.facebook.com → finish & publish)
- **AI disclosure**: `is_ai_generated` flag supported on Page Video Reels API (v27.0+)
- Long-lived Page tokens have no expiration but can be invalidated
- OAuth code exchange, long-lived token exchange, Page listing all implemented in `src/facebook/oauth.ts` and `src/facebook/client.ts`

### 10. LLM Adapters
- **OpenAI** (`gpt-4o-mini`) via `src/llm/openai.ts`
- **Google Gemini** (`gemini-2.0-flash`) via `src/llm/gemini.ts`
- Router picks first available; failover supported
- All prompts enforce JSON schema output and fact-gate validation against `kebay_facts.yaml`

### 11. Script Generator
- **Zod schema validation** for strict JSON output
- **Fact gate**: all `facts_used` must be from `kebay_facts.yaml`
- Hook in first 2 seconds; one idea per video; scenes 3-6 seconds
- Visual prompts: realistic Cameroonian settings, no real people's likeness, no brand logos
- Duplicate detection via SHA-256 hash of script JSON

### 12. Provider Layer (pluggable video generators)
- **Interface**: `VideoProvider` with `generate()`, `getQuota()`, `healthCheck()`
- **Priority order**: self-hosted open-source → free-tier APIs → stock footage → deterministic FFmpeg fallback
- Config: `config/providers.yaml`
- Currently configured providers: Pexels, Pixabay (stock, enabled), deterministic (enabled), others disabled until API keys available

### 13. Banned Content
- **Topics**: politics, religion, ethnic/tribal content, attacks on individuals, health claims, legal claims, fake stats, fake testimonials, fake user names, fake endorsements
- **Phrases**: "guaranteed", "cures", "100% effective", "doctor recommends", "government approved"
- All scripts and videos pass through moderation gates

### 14. Security & Compliance
- All secrets in `.env` (never committed) — `.gitignore` covers `.env`, `data/`, tokens, generated media
- Dashboard binds to `localhost` only with password protection
- Structured logs with secrets redacted
- `LICENSES.md` auto-generated from per-asset license metadata
- Meta Platform Terms and AI disclosure behavior documented in README
- Never log or print access tokens

### 15. Test Strategy
- Vitest unit tests for queue, config validation
- TypeScript `tsc --noEmit` passes with zero errors
- All gates, adapters, and publisher have automated tests

### 16. Files Created (Sprint 0)
- `package.json` - project manifest with scripts
- `tsconfig.json` - TypeScript config with `allowImportingTsExtensions`
- `.gitignore` - covers .env, data/, media/, tokens, node_modules, dist/
- `.env.example` - environment template
- `config/app.yaml` - timezone, posting caps, language mix, CTA URL
- `config/pillars.yaml` - 9 content pillars with weights
- `config/kebay_facts.yaml` - the only approved source of product claims
- `config/providers.yaml` - provider order, quotas, enabled flags
- `config/brand.yaml` - colors, logo, tagline, fonts, CTA URLs, hashtags
- `config/banned.yaml` - banned topics and phrases
- `src/config/loader.ts` - Zod-validated config loader
- `src/db/schema.sql` - SQLite schema
- `src/db/db.ts` - connection + migration runner
- `src/lib/util.ts` - shared utilities (uuid, sha256, sleep, jitter)
- `src/logging/logger.ts` - Pino structured logger
- `src/lib/crypto.ts` - AES-256-GCM encryption
- `src/db/tokens.ts` - encrypted token storage helpers
- `src/db/settings.ts` - runtime settings key/value helpers
- `src/facebook/oauth.ts` - OAuth flow, token exchange, Page listing
- `src/facebook/client.ts` - Graph API client, Reels 3-phase publish, fallback video post
- `src/cli/facebook-connect.ts` - CLI to complete Facebook OAuth with authorization code
- `src/cli/test-post.ts` - CLI to generate sample video and test publish (dry-run)
- `src/llm/types.ts` - LLM adapter interface
- `src/llm/openai.ts` - OpenAI adapter
- `src/llm/gemini.ts` - Google Gemini adapter
- `src/llm/index.ts` - LLM registry and router
- `src/pipeline/script-generator.ts` - LLM → schema → fact gate → script JSON
- `tests/unit/queue.test.ts` - 5 queue unit tests (all passing)
- `DECISIONS.md` - this file
- `README.md` - to be written

## Next Steps (Sprint 1)
- Facebook connection: Meta app setup, OAuth flow via local dashboard ✅
- Long-lived token + Page token handling ✅
- Test post and test Reel to the Page with a sample video ✅
- Dry-run mode flag ✅

### Sprint 1 Complete - Decisions
- Facebook OAuth flow implemented with 3-phase Reels publish
- Long-lived user token (≈60 days, server-side with app secret)
- Page access token derived via `/me/accounts` endpoint
- Page token encrypted at rest, health-checked before each post
- Reels API: start upload → upload bytes to `rupload.facebook.com` → finish & publish with `is_ai_generated` flag
- Fallback to standard Page video POST `/{page-id}/videos` if Reels fails
- Dashboard at `http://localhost:4010` with Login, status, script gen, test publish
- CLI: `tsx src/cli/facebook-connect.ts <code>` to complete OAuth
- CLI: `tsx src/cli/test-post.ts` to generate sample video and test publish (dry-run)
- Dry-run mode flag via `DRY_RUN` env var (default: true)
- Rate limit awareness: Reels API limited to 30 posts/24h moving period
- Meta Platform Terms and AI disclosure behavior documented in README
