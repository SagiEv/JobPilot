### Architecture Overview
**Tier 1:** Frontend (React / Vite)
**Tier 2:** Primary Backend (Node.js / Express)
**Tier 3:** AI Logic Service (Python / FastAPI / LangGraph)
**Tier 4:** Database & Auth (Supabase PostgreSQL)

### Data Flow Map
**Client Request:** React → REST → Node.js
**Authentication:** React ↔ Supabase Auth
**Standard CRUD & CV Versions:** Node.js ↔ Supabase (`cv_versions`, max 10/user, 1 default) / React ↔ Supabase
**Heavy AI Logic (CV Tailoring):** Node.js → NDJSON stream (`POST /tailor/stream`) → FastAPI (3-stage Deep LangGraph or Fast single-shot, multi-provider LLMRouter) → live progress piggybacked on `GET /api/tailor/jobs/:id`
**Web Scraping:** Node.js (`scraper.util.js`: public ATS APIs, direct HTML/JSON-LD, Jina AI Reader fallback; `utils/recon/`: Company Intel source registry, TheWorker 2-tier cached catalog + wave-paginated HTML parser + deterministic bilingual relevance scorer; Starred/Hidden curation synced to Supabase `recon_item_states` with RLS)
**Background Polling (RSS/Email):** Node.js Cron → API/IMAP Fetch → Python AI Classification → DB Write

### Network Boundaries
**Frontend:** Interacts with Node.js API and Supabase directly.
**Node.js:** Orchestrator. Public API gateway. Handles PDF uploads & CV/HTML guardrails (`cvInputGuard.util.js`), CV versioning, and streams/forwards to FastAPI.
**FastAPI:** Internal. Accessed primarily by Node.js for heavy AI processing tasks.
**Supabase:** External DB/Auth SaaS. Accessed by React (Auth/Data), Node.js (Data).

### Local Development Flow
**React:** `http://localhost:3000`
**Node.js:** `http://localhost:5000`
**FastAPI:** `http://127.0.0.1:8001`
