### Orchestrator Role
**Responsibility:** Primary API Gateway, Background Workers (Cron), PDF upload validation & HTML sanitization (`cvInputGuard.util.js`, Multer 5 MB cap, `pdf-parse`), CV versioning (`cvVersions.service.js`, max 10/user), Web Scraping (`scraper.util.js` Jina Reader + JSON-LD/HTML fallback; Puppeteer; `utils/recon/` Company Intel TheWorker catalog/scraper + `recon_item_states` DB curation sync with per-user rate limits & strict Zod guards), standard CRUD, routing to FastAPI.
**Framework:** Node.js / Express.
**Architecture:** MVC (`/routes`, `/controllers`, `/services`, `/repositories`).

### Deployment & Environment
**Environment:** `.env` for secrets (Supabase keys, Frontend CORS origin, Port, `AI_SERVICE_URL`).
**Security:** CORS configured for the frontend origin; SSRF host validation in `scraper.util.js`; allowlist HTML sanitizer + CV heuristic validator in `cvInputGuard.util.js`.

### AI Service Proxying
**Routing:** Dedicated routes for AI processing (`POST /api/tailor`, `GET /api/tailor/jobs/:id`, `POST /api/tailor/fetch-job`, `/api/search`).
**Implementation:** Axios streaming (`POST /tailor/stream`, `responseType: 'stream'`) to FastAPI (`http://127.0.0.1:8001`). Live stage & provider-fallback events are kept in an in-memory `Map` in `job.service.js` (0 extra DB writes) and attached to `pending` poll responses.
**Timeout Handling:** FastAPI calls are heavy (LangGraph, multi-provider LLMs). Express/Axios timeouts allow up to `300000ms` with async job polling.

### Supabase Integration
**SDK:** `@supabase/supabase-js`.
**Auth & Data Access:** Validate requests and interact with Supabase (PostgreSQL with RLS). Service & repository layers handle DB queries. Active default CV version (`cv_versions`) is mirrored to `profile` and consumed by Job Fit AI (`fitAnalysis.service.js`) and CV Tailoring (`tailor.service.js`).
**Admin Actions:** `adminSupabase` client (Service Role Key) bypasses RLS for automated background workers and async job completion updates.

### Background Workers
**Cron Jobs:** Utilizes `node-cron` to orchestrate background tasks (IMAP polling, RSS feed ingestion, automated career scraping, weekly Recon company catalog refresh via `reconCatalogCron.js`) continuously alongside the main Express API.
