# Backend Directory & File Map

Quick reference describing the exact responsibility of every folder and file inside `backend/`.
All database migrations live exclusively in the repository root's `supabase/migrations/`.

---

## Root Files (`backend/`)

| File | Purpose |
|---|---|
| `server.js` | Express app entrypoint: CORS, compression, scoped JSON body limits (`5mb` default, `25mb` on CV/bulk routes), optional `MAINTENANCE_MODE=true` 503 gate, route mounts, `/api/health`, centralized `errorHandler`, and background cron startup (skipped when `DISABLE_CRONS=true` or `NODE_ENV=test`). |
| `supabaseClient.js` | Initializes the Supabase anon client and privileged `adminSupabase` (Service Role) client for background workers and RLS-bypassing admin flows. |
| `jest.config.js` | Multi-project Jest config (`unit` + `integration`). |
| `.env.example` | Template documenting required and optional backend environment variables (`PORT`, `CORS_ORIGIN`, `SUPABASE_*`, `DISABLE_CRONS`, etc.). |

---

## Request Lifecycle (`Route → Controller → Service → Repository`)

### `routes/` (19 files)
Express routers mounting auth (`authenticate`), rate limiting, Multer upload filters, Zod `validate(...)` middleware, and `asyncHandler`-wrapped controller handlers:
- `user.routes.js` (`/auth`), `profile.routes.js` (`/api/profile`), `applications.routes.js` (`/api/applications`), `applicationHistory.routes.js` (`/api/application-history`), `contacts.routes.js` (`/api/contacts`), `experience.routes.js` (`/api/experience`), `interviews.routes.js` (`/api/interviews`), `skills.routes.js` (`/api/skills`), `cv.routes.js` (`/api/cv`), `csv.routes.js` (`/api/csv`), `settings.routes.js` (`/api/settings`), `tailor.routes.js` (`/api/tailor`), `messages.routes.js` (`/api/messages`), `events.routes.js` (`/api/events`), `notifications.routes.js` (`/api/notifications`), `rss.routes.js` (`/api/rss-feeds`), `searchSettings.routes.js` (`/api/search-settings`), `roles.routes.js` (`/api/roles-bank`), `export.routes.js` (`/api/export`).

### `controllers/` (20 files)
Thin HTTP adapters extracting `req.user.id`, `req.params`, `req.query`, `req.body`, `req.file`, and `req.supabase`, delegating to `services/`, and returning JSON/buffers (no DB calls or business logic):
- 1:1 with routes, plus `cvVersions.controller.js` handling `/api/cv/versions/*`.

### `middleware/` (7 files)
| File | Purpose |
|---|---|
| `asyncHandler.js` | Wraps async route/controller handlers so rejected promises forward cleanly to `errorHandler`. |
| `auth.js` | Verifies Supabase JWTs (local JWKS/HS256 fast-path + fallback), attaches `req.user`, `req.token`, and user-scoped `req.supabase` (enforcing RLS). |
| `cors.js` | Builds origin allowlist from `CORS_ORIGIN` / `VITE_FRONTEND_URL` and exports `parseAllowedOrigins()`. |
| `error.js` | Centralized Express error handler: formats `AppError`, `409 CONFLICTING_EVENT` (with `conflictData`), `422 SITE_NOT_FETCHABLE` / `JOB_EXPIRED` (quiet Pino warn), `23505` unique conflicts, and structured Pino logging. |
| `rateLimit.js` | In-memory sliding-window rate limiter factory (`createRateLimiter`, `getClientIp`). |
| `roleCheck.js` | Optional role-based authorization middleware. |
| `validate.js` | Runs Zod schemas against `req.body` / `req.query` / `req.params` and throws `AppError(400)` with formatted `details`. |

### `schemas/` (11 files)
Zod request-validation schemas consumed by `middleware/validate.js`:
| File | Purpose |
|---|---|
| `applicationSchemas.js` | Validation for application create, update, and bulk-create payloads. |
| `applicationHistorySchemas.js` | Validation for adding manual notes (`POST /api/applications/:id/history/note`). |
| `contactSchemas.js` | Validation for Network Edge contact create, update, and bulk import. |
| `eventSchemas.js` | Validation for calendar event create & update (`POST/PUT /api/events`), including status (`scheduled`/`canceled`) and cancellation reason. |
| `experienceSchemas.js` | Validation for portfolio projects and free-text experience notes. |
| `interviewSchemas.js` | Validation for Interview Insights create/update (company, stage, keep/improve bullets). |
| `rssSchemas.js` | Validation for RSS feed create/update (`POST/PUT /api/rss-feeds/feeds`) and job seen/bookmark patches. |
| `searchSettingsSchemas.js` | Validation for Auto Job Search settings, career sites CRUD, scraped job patches, and bulk delete IDs. |
| `settingsSchemas.js` | Validation for user settings, timezone, AI keys/routing, and IMAP config. |
| `skillSchemas.js` | Validation for candidate skills create/update. |
| `userSchemas.js` | Validation for `signup`, `login`, `refresh`, `forgot-password`, and strict `DELETE` account confirmation. |

---

## Business Logic (`services/`)

### Top-Level Domain Services (`services/*.js`)
| File | Purpose |
|---|---|
| `analytics.service.js` | Computes funnel/cycle-time metrics (`getAnalyticsMetrics` via Postgres RPC + JS fallback + TTL cache) and daily counts (`getDailyStats`). |
| `applications.service.js` | Applications CRUD, synchronous in-flight deduplication, bulk CSV/Excel import, calendar conflict detection, and deterministic fit triggers. |
| `applicationHistory.service.js` | Logs and queries application timeline events (`Status Change`, `Interview`, notes). |
| `contacts.service.js` | Network Edge contacts CRUD, duplicate checks, and bulk CSV import. |
| `csv.service.js` | Parses uploaded `.csv`/`.xlsx`/`.xls` spreadsheets and maps columns for Applications/Contacts import. |
| `cv.service.js` | Classic (Default) single-page A4 PDF generator (PDFKit) with binary-search reflow scaling (`findOptimalClassicPdfScale`). |
| `cvVersions.service.js` | Multi-version CV management (max 10/user, 1 default mirrored to `profile`), PDF/DOCX import, and HTML sanitization. |
| `emailClassifier.service.js` | **Public facade** for email classification (delegates to `services/emailClassifier/`). |
| `embedding.service.js` | Calls FastAPI `/embed` to generate vector embeddings for skills/projects/job descriptions. |
| `events.service.js` | Calendar events CRUD, conflict checks, rescheduling, cancellation, and application linking. |
| `experience.service.js` | Portfolio projects CRUD (with vector re-embedding) and free-text experience notes. |
| `export.service.js` | **Public facade** for Excel, Word DOCX, vCard, and Full Workspace exports (delegates to `services/export/`). |
| `fitAnalysis.service.js` | Deterministic offline Role-Fit scoring (`fitRules.json`) + optional async AI fit analysis. |
| `interviews.service.js` | Interview insights CRUD, linked application history syncing, and AI pattern analysis reports. |
| `job.service.js` | Async AI job lifecycle (`pending` → `completed`/`failed`) + zero-DB-write in-memory live progress `Map`. |
| `mailPoller.service.js` | IMAP email polling worker: fetches unseen recruiter emails, classifies them, auto-updates statuses / suggests missing LinkedIn apps, and writes notifications & email logs. |
| `messages.service.js` | Proxies Quick Message Sender (referral & application messages) to FastAPI with candidate context & optional PDF attachment. |
| `notifications.service.js` | Notifications listing, read state, 1-click Undo/Unrevert status rollback, and missing-application suggestion accept/dismiss. |
| `profile.service.js` | User profile & work experiences (`user_experiences`) read/upsert with personal field validation. |
| `roles.service.js` | Lookup service for `roles_dictionary` (roles bank). |
| `rss.service.js` | Per-user RSS feed management, manual poll triggers, and RSS job queue actions (seen/bookmark/dismiss). |
| `rssPoller.service.js` | Scheduled/manual RSS feed ingestion, Stage 1 keyword filtering, optional Stage 2 AI classification, and source health tracking. |
| `scrapedJobs.service.js` | Scraped career-site job queue read, update (seen/bookmark), and single/bulk delete. |
| `searchScraper.service.js` | Runs career-site link scraping across a user's enabled sites, deduplicates URLs, and saves new matches. |
| `searchSettings.service.js` | Auto Job Search settings (`keywords`, `exclude_keywords`, schedule) and career-site CRUD. |
| `settings.service.js` | User settings (`timezone`, encrypted BYOK AI keys, `ai_routing`, encrypted IMAP credentials, onboarding state), SMTP/AI connection testing, and email logs. |
| `skills.service.js` | Candidate skills CRUD with vector embedding generation. |
| `tailor.service.js` | Orchestrates AI CV Tailoring: RAG project/skill retrieval, NDJSON streaming to FastAPI `/tailor/stream`, live progress tracking, and job-link fetching. |
| `user.service.js` | Auth flows (`signup`, `login`, `refresh`, `forgot-password`) and atomic self-service account deletion. |

### `services/cv/` — Designed JSONResume CV Rendering (4 files)
| File | Purpose |
|---|---|
| `jsonresumeMapper.js` | Adapts JobPilot `{ personalInfo, cvData }` into a valid JSONResume schema compatible with all 6 themes. |
| `jsonresumeSectionOrder.js` | Reorders rendered theme HTML sections to match the user's drag-and-drop CV section order. |
| `jsonresumeThemePatches.js` | ATS-safe HTML/CSS patches and density tiers (`spacious`, `compact`, `dense`) for all 6 JSONResume themes. |
| `jsonresumePdf.service.js` | Renders HTML previews and single-page A4 PDFs via Puppeteer with RAM-safe concurrency queue and idle browser shutdown. |

### `services/emailClassifier/` — Recruiter Email Classification (4 files)
| File | Purpose |
|---|---|
| `rules.js` | Pure dictionaries & regex tables: EN/HE status keywords, strong rejection phrases, confirmation/interview guards, noise senders, ATS domains, and company stop-words. |
| `extractors.js` | Text/HTML normalization, noise-email filtering (`isNoiseEmail`), sender domain/company/subject parsing, LinkedIn template parsing, and requisition job-ID extraction. |
| `statusDetector.js` | Priority-weighted status classification (`Offer > Rejected > Interviewing > Assessment > Screening > Applied`) with conflict & guard resolution. |
| `matcher.js` | Scores an incoming email against a user's applications (company similarity, LinkedIn/requisition IDs, role tokens, recency) with an ambiguity guard for sibling roles. |

### `services/export/` — Data Export Builders (5 files)
| File | Purpose |
|---|---|
| `exportCommon.js` | RAM-safe concurrency limiter (`withExportSlot`), user timezone resolution, date/bullet formatting, and fit-score extraction. |
| `sheetBuilders.js` | Shared column definitions and sanitized row builders for Applications, Interviews, and Contacts worksheets. |
| `excel.exporter.js` | Builds branded `.xlsx` workbooks (`exportApplicationsExcel`, `exportInterviewsExcel`, `exportContactsExcel`, `exportAllWorkspaceExcel`). |
| `interviewsDocx.exporter.js` | Builds native BiDi (Hebrew RTL / English LTR) Word `.docx` Interview Insights reports with KPI strip, AI coach callout, and shaded Keep/Improve boxes. |
| `contactsVcf.exporter.js` | Builds RFC-escaped vCard 3.0 (`.vcf`) contact files for phone/desktop import. |

---

## Data Access (`repositories/` — 18 files)
Sole layer permitted to call Supabase `.from(...)` and `.rpc(...)`:
- `applications.repository.js` (includes `getUserAnalyticsMetricsRpc`), `applicationHistory.repository.js`, `contacts.repository.js`, `cvVersions.repository.js`, `emailLogs.repository.js`, `events.repository.js`, `experience.repository.js` (includes `matchProjectsRpc`), `interviews.repository.js`, `jobs.repository.js`, `notifications.repository.js`, `profile.repository.js`, `roles.repository.js`, `rss.repository.js`, `scrapedJobs.repository.js`, `searchSettings.repository.js`, `settings.repository.js`, `skills.repository.js` (includes `matchSkillsRpc`), `user.repository.js`.

---

## Utilities (`utils/`)

### General Utilities (`utils/*.js` — 24 files)
| File | Purpose |
|---|---|
| `AppError.js` | Standard operational error class (`message`, `status`, `code`, `details`) consumed by `middleware/error.js`. |
| `ai_validator.js` | Validates BYOK AI API keys (format + live provider probe for Groq, Gemini, OpenAI, Claude, OpenRouter). |
| `aiErrorNormalizer.js` | Classifies upstream LLM/FastAPI errors into canonical user-facing codes (`INVALID_API_KEY`, `QUOTA_EXCEEDED`, `RATE_LIMITED`, `SERVICE_OVERLOADED`, `PAYLOAD_TOO_LARGE`). |
| `analyticsCache.js` | Per-user short-TTL in-memory cache + concurrent request coalescing for analytics metrics. |
| `applicationMatcher.util.js` | Fuzzy company/role/date duplicate matching helpers used by CSV import and email auto-sync. |
| `authSession.util.js` | Supabase auth session/token helpers (login, refresh, revocation checks). |
| `careerProfile.util.js` | Formats structured candidate career context (`buildCareerProfile`, `buildCandidateContact`) for AI prompts. |
| `concurrency.util.js` | Shared bounded async worker pool (`runWithConcurrency`) used by `mailPoller.service.js` and `rssPoller.service.js`. |
| `cvInputGuard.util.js` | PDF magic-byte & heuristic CV validator, allowlist Quill HTML sanitizer, and CV section-order sanitizer. |
| `cvPdfParser.util.js` | Extracts structured CV sections (`summary`, `experience`, `skills`, etc.) and personal info hints from uploaded PDF/DOCX files. |
| `cvTemplate.js` | Shared section definitions, ordering, and typography helpers for Classic CV PDF generation. |
| `emailApplicationExtractor.util.js` | Extracts LinkedIn job IDs, job URLs, and structured company/role details from confirmation emails for auto-created applications. |
| `encryption.js` | AES-256-GCM encryption/decryption for stored BYOK AI tokens and IMAP App Passwords. |
| `exportHelpers.js` | Shared ExcelJS styling, brand palette, logo embedding, RTL detection, and formula-injection sanitization (`sanitizeExcelText`). |
| `inputValidation.util.js` | Backend validators for entity names, optional emails, phones, URLs, and interview lines (mirrors frontend rules). |
| `jobFilter.util.js` | Deterministic include/exclude keyword matcher for Auto Job Search and RSS Stage 1 filtering. |
| `jobInputNormalizer.js` | Normalizes pasted SnapJob JSON payloads and raw job descriptions into unified `{ normalizedText, metadata }`. |
| `logger.js` | Structured Pino logger configured for production JSON / dev pretty logs. |
| `pdfText.util.js` | Unified `pdf-parse` v1/v2 buffer parser (`parsePdfBuffer`, `extractPdfTextFromFile`) with optional hyperlink extraction. |
| `rssNormalize.util.js` | Normalizes RSS/Atom XML items (Google Alerts redirect unwrapping, HTML stripping, title/company splitting). |
| `scraper.util.js` | **Public facade** for job-page & career-link scraping (delegates to `utils/scraper/`). |
| `sourceHealth.util.js` | Classifies fetch errors (`404`, `403`, bot wall, timeout) and computes exponential backoff / auto-pause patches for career sites & RSS feeds. |
| `textNormalizer.js` | Cleans whitespace, invisible Unicode characters, and multiline prose formatting. |
| `timezone.util.js` | IANA timezone helpers (`formatDayInTimezone`, `getTodayInTimezone`, `resolveTimestampInTimezone`). |

### `utils/scraper/` — Web Scraping Pipeline (8 files)
| File | Purpose |
|---|---|
| `urlSecurity.js` | SSRF/private-IP URL validation (`validateSafeHttpUrl`), tracking-param stripping, canonical URL dedup (`canonicalizeJobUrl`), shortener redirects, and 30-minute negative failure cache. |
| `jinaClient.js` | Priority-lane Jina AI Reader rate pacer (`~17.6 RPM`) and auth header builder so interactive fetches precede background cron scrapes. |
| `contentGuards.js` | HTML/Markdown boilerplate & EN/HE cookie-banner stripping plus quality guards (auth walls, expired 404/soft-404 jobs, cookie dumps, code/JSON dumps, directory listings). |
| `metadataExtractors.js` | JSON-LD `JobPosting` parser, HTML `<title>`/`og:site_name` extractors, location normalization, company fallback inference, title-to-role/company parsing, and `validateExtractedJob`. |
| `linkedinExtractor.js` | LinkedIn public markdown parser (`extractLinkedInJobFromMarkdown`) and public guest job-card HTML parser (`extractLinkedInGuestHtml`). |
| `publicAtsFetcher.js` | Direct unauthenticated public ATS JSON fetchers (LinkedIn Guest, Greenhouse direct/embed, Lever, SmartRecruiters, Ashby, Workable, Eightfold direct/white-label). |
| `jobPageScraper.js` | Orchestrates the 3-stage `scrapeJobPage()` pipeline (ATS API → direct HTML/JSON-LD → Jina Reader fallback). |
| `careerLinksScraper.js` | Orchestrates `scrapeCareerLinks()` (Jina link gathering + static HTML fallback + job-URL filtering & dedup). |

---

## Background Workers, Config & Ops Scripts

### `cron/` (3 files)
| File | Purpose |
|---|---|
| `mailPollCron.js` | Schedules periodic IMAP inbox polling (`mailPoller.service.js`). |
| `rssPollCron.js` | Schedules periodic per-user RSS feed polling (`rssPoller.service.js`). |
| `searchScrapeCron.js` | Schedules periodic career-site scraping (`searchScraper.service.js`). |

### `config/` (1 file)
- `fitRules.json`: Deterministic Role-Fit scoring weights, seniority ladders, and skill taxonomy.

### `scripts/` (3 tracked ops scripts)
| File | Purpose |
|---|---|
| `install-puppeteer-deps.sh` | Installs Chromium/Puppeteer shared OS libraries on Oracle Cloud Ubuntu VMs. |
| `backfill_embeddings.js` | One-off/maintenance backfill generating missing vector embeddings for `projects` and `skills`. |
| `backfillFitScores.js` | One-off/maintenance backfill computing deterministic `fit_score_deterministic` for older applications. |
