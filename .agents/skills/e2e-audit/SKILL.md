---
name: e2e-audit
description: Static pre-push Playwright E2E impact audit and anti-flake guard. Run automatically whenever modifying frontend pages, components, forms, or toast messages so CI E2E tests do not break due to selector drift or strict-mode collisions.
version: 1.0.0
---

# E2E Impact Audit Skill

Use this skill whenever any file in `frontend/src/pages/`, `frontend/src/components/`, or `frontend/src/hooks/` is modified, or before committing/pushing changes to GitHub Actions (especially on machines where running Docker + Supabase local E2E is not practical).

## Procedure

1. **Identify Modified UI Surface**
   - Review `git diff --name-only` for any touched pages, modals, inputs, labels, button texts, roles, placeholders, CSS classes, or toast notifications.

2. **Cross-Reference All Playwright E2E Specs**
   - Inspect every spec in `frontend/tests/e2e/` (`auth.setup.js`, `smoke.spec.js`, `applications.spec.js`, `analytics.spec.js`, `cv.spec.js`, `profile.spec.js`, and any newly added specs) that touches the modified page or flow.
   - Verify EVERY selector still matches the updated DOM:
     - Input types (`input[type="date"]`, `input[type="datetime-local"]`, custom components like `LocalizedDateInput`).
     - Placeholders, labels (`getByLabel`, `getByPlaceholder`), button accessible names (`getByRole('button', ...)`), headings, and CSS selectors.
     - API route URLs and request/response shapes used in `page.route(...)` or `page.waitForResponse(...)`.

3. **Enforce Anti-Flake & Strict-Mode Rules**
   Check any touched or newly added E2E test against these rules:
   - **No unscoped `page.getByText(...)` for dynamic entities** (e.g., company names, titles, notes): toasts (`ToastProvider`) and notifications frequently contain the same text and trigger Playwright strict-mode violations. Scope to a semantic container (`getByRole('cell', ...)`, modal `.locator(...)`, card container, or `.first()`).
   - **No `page.waitForTimeout(...)`**: wait on a concrete visible UI element, role, or API response instead.
   - **No `page.waitForResponse(...)` on prefetched GET queries** (e.g., `/api/profile`, `/api/applications`, `/api/settings`): React Query prefetching may satisfy the query from cache without firing a new network request. Assert on visible UI readiness instead (keep `waitForResponse` only for user-triggered `POST`/`PUT`/`DELETE` mutations).
   - **Register `page.route(...)` mocks before navigating** so no redundant `page.reload()` is required.
   - **Prefer resilient selectors** (`id`, `data-testid`, `getByRole`, `getByLabel`) over structural CSS selectors (`.modal-section`, `.nth(...)`).

4. **Update Specs in the Same Commit**
   - Fix any broken or fragile selectors immediately and run `npm run lint` in `frontend/` to confirm zero ESLint issues across `tests/e2e/`.
