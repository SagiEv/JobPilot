# Backend & AI Service Architecture

This document outlines the architecture, design logic, and data flow for the JobPilot backend and AI services.

## Architecture Overview

**Tier 2: Primary Backend (Node.js / Express)**
Acts as the primary orchestrator, API gateway, input guardrail layer, and background worker host.

**Tier 3: AI Logic Service (Python / FastAPI / LangGraph)**
Handles heavy AI computation, multi-provider resilient LLM routing, agentic workflows, and web scraping.

**Tier 4: Database & Auth (Supabase PostgreSQL)**
Provides external data storage (with Row Level Security) and authentication.

## Data Flow Map

- **Client Request:** React → REST → Node.js
- **Authentication:** React ↔ Supabase Auth
- **Standard CRUD:** Node.js ↔ Supabase (PostgreSQL) / React ↔ Supabase (PostgreSQL)
- **CV Versioning (`cv_versions`):** Node.js (`/api/cv/versions`) ↔ Supabase (max 10 versions/user, 1 active default mirrored to `profile`)
- **Heavy AI Logic (CV Tailoring):** Node.js → NDJSON stream (`POST /tailor/stream`) → FastAPI (3-stage Deep LangGraph or Fast single-shot) → in-memory progress piggybacked on `GET /api/tailor/jobs/:id`
- **Web Scraping:** Node.js (`scraper.util.js` — Jina AI Reader + JSON-LD/HTML fallback) or FastAPI (Playwright / BeautifulSoup)
- **Background Polling (RSS/Email):** Node.js Cron → API/IMAP Fetch → Python AI Classification → DB Write

## Backend (Node.js) Design Logic

### Orchestrator Role
- **Responsibility:** Primary API Gateway, Background Workers (Cron), PDF parsing & validation (Multer, `pdf-parse`, `cvInputGuard.util.js`), Web Scraping (Jina AI Reader / Puppeteer), CV Versioning & PDF generation (PDFKit / JSON Resume + Puppeteer), standard CRUD, and routing to FastAPI.
- **Architecture:** MVC (`/routes`, `/controllers`, `/services`, `/repositories`).

### AI Service Proxying & Live Progress
- **Routing:** Dedicated routes for AI processing (`POST /api/tailor`, `GET /api/tailor/jobs/:id`, `POST /api/tailor/fetch-job`, `/api/search`).
- **Implementation:** Axios forwarding to the local/internal FastAPI service (`http://127.0.0.1:8001` via `AI_SERVICE_URL`).
- **Zero-Overhead Live Progress:** `tailor.service.js` consumes NDJSON stage & fallback events from `POST /tailor/stream` into an in-memory `Map` in `job.service.js` (0 extra DB writes) and attaches `progress` onto existing `pending` poll responses from `GET /api/tailor/jobs/:id`.
- **Fallback Relevance Ranking:** When `/embed` is unavailable, `tailor.service.js` ranks projects & skills locally by keyword overlap (`rankByKeywordOverlap`, top 8 projects + top 35 skills).

### Input Guardrails (`utils/cvInputGuard.util.js`)
- **PDF Uploads:** 5 MB Multer limit, MIME/extension filter, `%PDF-` magic-byte check, and deterministic CV heuristic validation rejecting empty/scanned PDFs and clear non-CV documents (e.g., restaurant menus, invoices) with `422` before saving or spending AI tokens.
- **Text & HTML Safety:** Server-side allowlist HTML sanitizer strips scripts, event handlers, and unsafe URI schemes from Quill `cvData` on `/api/cv/versions` and `/api/profile`, enforcing section (`15k`) and total (`50k`) character limits.
- **URL Scraping Safety (`utils/scraper.util.js`):** Blocks private/loopback hosts (SSRF protection) and detects auth walls/bot blocks cleanly.

### Supabase Integration
- **SDK:** `@supabase/supabase-js`.
- **Auth & Data Access:** Validate requests and interact with Supabase (PostgreSQL with RLS). Service & repository layers handle DB queries, keeping controllers clean.
- **CV Versions (`migrations/005_add_cv_versions.sql`):** Stores up to 10 CV versions per user with a unique partial index enforcing one default (`is_default = true`), automatically used by Job Fit AI (`fitAnalysis.service.js`) and CV Tailoring (`tailor.service.js`).
- **Admin Actions:** Uses the `adminSupabase` client (Service Role Key) to bypass RLS for automated background workers and async job completion updates.

### Background Workers
- **Cron Jobs:** Utilizes `node-cron` to orchestrate background tasks (IMAP polling, RSS feed ingestion, automated career scraping) alongside the Express API.

## AI Service (Python) Design Logic

### Role & Location
- **Role:** AI CV tailoring (Deep 3-stage & Fast single-shot), Role-Fit analysis, Agentic workflows, Web Scraping, Job Classification, Interview Insights, Networking Messages.
- **Framework:** FastAPI (Uvicorn on `127.0.0.1:8001`), LangChain, LangGraph.
- **Location:** `/backend/ai_service`.

### Core Components
- **Resilient LLM Router (`router/llm_router.py`):** Multi-provider support (Groq, Gemini, OpenAI, Claude) with task-aware timeouts (`25s` fast / `45s` power), Gemini `thinking_budget` caps, 5-minute transient cooldowns, daily-quota `429` hard-skipping, cross-provider fallback, and jittered backoff.
- **Rate Limiter (`router/rate_limiter.py`):** Redis-backed RPM limiter with a 5-minute fail-open circuit breaker so offline Redis adds `0ms` latency.
- **Input Validation:** Pydantic schemas + `<untrusted_*>` prompt delimiters separating system instructions from user data.
- **API Docs:** Auto-generated Swagger/OpenAPI available at `/docs` in local/dev.
