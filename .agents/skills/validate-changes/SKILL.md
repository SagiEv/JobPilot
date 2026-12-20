---
name: validate-changes
description: Runs a comprehensive pre-commit validation suite including frontend lint/tests, backend unit & integration tests, AI service tests, and an E2E selector impact audit to ensure changes won't break the CI/CD pipeline on GitHub Actions.
version: 1.1.0
---

# Validate Changes Skill

Use this skill when the user asks to "validate changes", "run all checks", "make sure this won't break github actions", or "run validation".

## Instructions

This skill ensures all layers of the application are fully tested, linted, and E2E-safe before committing or pushing. Execute these checks sequentially to avoid CPU/worker contention on low-RAM machines:

1. **Check 1: Frontend Linting**
   - Run `npm run lint` in `frontend/`.
   - Ensure 0 errors (and fix any new warnings in touched files).
2. **Check 2: Frontend Unit Tests**
   - Run `npm run test -- --run` in `frontend/`.
   - Ensure all tests pass.
3. **Check 3: Backend Unit & Integration Tests (Zero Docker)**
   - Run `npm run test:unit` in `backend/`.
   - Run `npm run test:integration` in `backend/` (uses the in-memory `sandbox` mock — runs in ~10s with no Docker/Supabase required).
   - Ensure all unit and integration tests pass.
4. **Check 4: AI Service Tests**
   - Run `python -m pytest` (or `pytest`) in `backend/ai_service/`.
   - Ensure all tests pass.
5. **Check 5: E2E Impact Audit (Mandatory When UI Changes)**
   - Follow `.agents/skills/e2e-audit/SKILL.md`: cross-check `git diff` against all specs in `frontend/tests/e2e/` for broken selectors, input-type changes, toast strict-mode collisions, or prefetch races.
   - Only run live Playwright (`npm run e2e` in `frontend/`) locally if explicitly requested and local Supabase/Docker is running.

## Handling Failures

- **Minor Failures:** If a linting error, stale E2E selector, or obvious UI text mismatch occurs, fix it automatically and re-run the failing check.
- **Complex Failures:** If a backend test or complex logic test fails, halt validation, report the exact failure and root cause, and recommend a fix before proceeding.

## Completion
When all checks pass, report exact suite/test counts and confirm the branch is ready to push to GitHub Actions.
