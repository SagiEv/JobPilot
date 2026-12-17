### FastAPI AI Architecture
**Role:** AI CV tailoring (Deep 3-stage & Fast single-shot), Role-Fit analysis, Agentic workflows, Web Scraping (Playwright), AI Job Classification/Filtering, Interview Insights, Networking Messages.
**Framework:** FastAPI (Uvicorn on `127.0.0.1:8001`), LangChain, LangGraph.
**Location:** `/backend/ai_service`.

### Core Components
**LLM Integration:** Multi-provider `LLMRouter` (Groq, Gemini, OpenAI, Claude) driven by `providers/model_registry.py`, with task-aware timeouts (`25s` fast / `45s` power), Gemini `thinking_budget` caps, 5-min transient cooldowns, daily-quota `429` hard-skipping, cross-provider fallback, and jittered backoff.
**Pipelines:** LangGraph 3-stage Deep CV tailoring (`strategy_planner` → `cv_restructurer` → `ats_polish` with graceful degradation) and Fast single-shot tailoring (`single_shot_tailor`), sharing `focus_instructions.py` (`full`, `skills`, `reorder`, `summary`), unified `0–100` report schema, deterministic ATS reconciliation (`ats_utils.py`), and `<untrusted_*>` prompt delimiters.
**Live Streaming:** `POST /tailor/stream` emits NDJSON stage & fallback events via `router/progress_events.py` (`ContextVar` + `queue.put_nowait()`), running synchronous graph execution in a worker thread without blocking Uvicorn's event loop.
**Input Validation:** Pydantic schemas for request validation from Node.js.

### Execution & State
**Execution:** Sync route handlers (`def`) / worker threads keep Uvicorn's event loop responsive during long-running LLM calls.
**Rate Limiting:** Redis RPM limiter (`router/rate_limiter.py`) with a 5-minute fail-open circuit breaker when Redis is offline.
**Statelessness:** FastAPI endpoints are stateless; LangGraph maintains workflow state per execution.
**Scraping:** Playwright and BeautifulSoup used for automated job searches and data extraction.

### Integration
**Security:** Runs in an internal network, called by the Node.js backend.
**API Docs:** Auto-generated Swagger/OpenAPI available at `/docs` (Local/Dev).
