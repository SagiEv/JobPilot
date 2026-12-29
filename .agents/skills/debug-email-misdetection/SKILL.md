---
name: debug-email-misdetection
description: Investigates a false email-detection report (wrong status such as Applied/Rejected/Interviewing, a bogus "Missing Application?" suggestion, a wrong or missed application match, or an unexpected auto-update) by reading production PM2 logs and DB rows over SSH, pinpoints the failing rule, fixes it with regression tests on a new branch from main, optionally repairs the affected user's data, and writes the PR text that closes the ticket.
version: 1.0.0
---

# Debug Email Misdetection Skill

Use when the user reports a mistake in the email pipeline, for example:
- A rejection/interview/offer email was classified as `Applied` (or the reverse).
- "Missing Application? <Company>" suggestion appeared although the application already exists.
- An email was bound to the wrong application or not bound at all (`0%` / "Unmatched").
- An application was auto-updated (or not) when it should not have been.

The user usually gives only a symptom (a UI screenshot/text, a username, company, role). Your job is to run the whole loop: **investigate → root cause → fix → test → (optional) repair data → PR**.

## 0. Ground rules
- Read `.agent/SERVICE_MAP.md`, `.agent/BACKEND_NODE.md` first (project rule). Do not recursively scan directories.
- Pinpoint the tier (this pipeline is **Node backend** only; the UI only displays results).
- **Production writes (DELETE/UPDATE on Supabase) require explicit user confirmation.** Investigation is read-only. Never print secrets from `server/.env`.
- **User privacy & confidentiality (mandatory):** Never commit real user emails, usernames, user IDs, recruiter/contact names, private company/employer names from a user's inbox, real `message_id`s, or real job/application IDs into tests, commits, or PR descriptions. Always replace them with **close, realistic fictional equivalents** that preserve the exact structural pattern (same ATS domain shape, company suffix/ticker shape, recruiter display name shape, and key phrasing).
- All work goes on a **new branch from `origin/main`** (`git fetch origin main && git checkout -b fix/<short-name> origin/main`). If the current branch is not main-based, do not reuse it.

## 1. Pipeline map (where bugs live)
Entry: `backend/services/mailPoller.service.js` (`pollUserInbox`)

| Stage | File | What it decides |
|---|---|---|
| Noise filter | `services/emailClassifier/extractors.js` (`isNoiseEmail`), `rules.js` noise lists | Email ignored, not logged |
| Status detection | `services/emailClassifier/statusDetector.js` + `rules.js` (`STRONG_REJECTION_KEYWORDS`, `STATUS_KEYWORDS`, `CONFIRMATION_SUPPRESSORS`, interview guards) | `classifiedStatus` |
| App matching | `services/emailClassifier/matcher.js` (`classifyEmail`) | `applicationId`, `confidence`, `ambiguous` |
| Fresh-confirmation guard | `utils/emailApplicationExtractor.util.js` (`isFreshApplicationConfirmation`, `FRESH_CONFIRMATION_SIGNALS`, `NON_CONFIRMATION_DISQUALIFIERS`) + `utils/applicationMatcher.util.js` (`isStaleOrTerminalForFreshConfirmation`, `isDistinctRoleForFreshConfirmation`) | Whether the matched app is **unbound** so a re-application can be discovered |
| Discovery Track A/B | `mailPoller.service.js` + `extractLinkedInConfirmation`, `extractGenericApplicationCandidate`, `findMatchingApplication`, `isDuplicateSuggestion` | LinkedIn auto-create / "Missing Application?" suggestion |
| Auto-update guards | `mailPoller.service.js` (`AUTO_UPDATE_THRESHOLD=0.7`, `TERMINAL_STATUSES`, `STATUS_TRANSITIONS`, `SILENT_STATUSES`) | Whether status is written |

Tests: `backend/tests/emailClassifier.test.js`, `tests/utils/emailApplicationExtractor.util.test.js`, `tests/utils/applicationMatcher.util.test.js`, `tests/services/mailPoller.hardening.test.js`.

UI display: `frontend/src/pages/SettingsPage.jsx` (Email Logs; the % is **application-match confidence**, `Unmatched` = no linked app). Notifications UI shows `email_app_suggestion` / `email_sync` / `email_app_created`.

## 2. Access to production (read-only first)
Server facts live in `server/README.md` (gitignored folder `server/`). Key points:
- SSH: `ssh -i "<repo>\server\ssh-key-2026-05-07.key" ubuntu@151.145.82.12`
- Backend dir on server: `/home/ubuntu/JobPilot/backend` (confirm with `pm2 jlist`; `pm_cwd` of `jobpilot-backend`).
- PM2 logs: `/home/ubuntu/.pm2/logs/jobpilot-backend-out.log` (+ rotated `.log.gz`, use `zgrep`). Lines are `YYYY-MM-DD HH:mm:ss +00:00: {json}` (UTC).
- Check which code is deployed: `git rev-parse --abbrev-ref HEAD; git log --oneline -1` in the backend dir, and `grep` a recent rule to confirm a fix is live.

**PowerShell quoting tip:** do not inline complex `node -e` in the ssh argument. Pipe a here-string to `bash -s`:
```powershell
$r = @'
cd /home/ubuntu/JobPilot/backend
node -e '
require("dotenv").config();
const { adminSupabase: sb } = require("./supabaseClient");
(async () => { /* queries */ })();
'
'@
$r | ssh -i "<key>" -o StrictHostKeyChecking=no ubuntu@151.145.82.12 "bash -s"
```

### 2a. Logs to grep
```bash
grep -a -i -n -C 3 '<Company>' /home/ubuntu/.pm2/logs/jobpilot-backend-out.log
zgrep -a -i -n '<Company>' /home/ubuntu/.pm2/logs/jobpilot-backend-out*.log.gz | tail -30
grep -a "MAIL POLLER" /home/ubuntu/.pm2/logs/jobpilot-backend-out.log | tail -n 20
```
Diagnostic messages to look for (all prefixed `[MAIL POLLER]`):
- `Unbinding fresh confirmation so discovery can run` + `reason` (stale/terminal app or distinct role) → guard unbound a matched app.
- `Suggested missing application` → Track B created a suggestion (`company`, `role`, `detectedStatus`).
- `Auto-created LinkedIn application` / `Failed to auto-create ...` → Track A.
- `Auto-updated application` (applicationId, classifiedStatus, confidence).
- `Skipping auto-update: current status is terminal` / `status transition not allowed` → Guard 1 / Guard 2.
- `Failed to parse message`, `IMAP connection failed`, `Failed to insert email logs` → infra errors.
- `Poll finished for user` (`fetchedCount`) → proves the poller ran.

### 2b. DB rows to pull (service-role client; user id from logs or notification)
Tables/columns (verified): 
- `email_logs`: `id, user_id, application_id, from_address, subject, body_snippet (500 chars), received_at, matched_company, matched_role, classified_status, confidence_score, message_id`
- `applications`: `id, user_id, company, role_id, status, date, last_status_date, link` (**no `created_at` column** on this select; `position` may not exist, use `role_id`)
- `notifications`: `id, type (email_app_suggestion|email_sync|email_app_created), title, body, metadata, created_at, application_id`
- `app_settings` (SMTP): `smtp_last_uid, smtp_last_polled_at, smtp_poll_interval_min`

Always fetch together: (1) the `email_logs` rows for the sender/company, (2) **all** `applications` for that company (siblings!), (3) the related `notifications` by title, (4) the user's SMTP cursor.
Find the user by company/notification: query `notifications` by `ilike('title', '%<Company>%')` if only the username is known, or ask the user for the user id.

## 3. Root-cause procedure
Reconstruct the decision the poller made, in order, using the log row + app rows. Then **reproduce locally** with the real strings:

```js
// backend/ scratch (do not commit)
const { classifyEmail } = require('./services/emailClassifier.service');
const { isFreshApplicationConfirmation, extractGenericApplicationCandidate } = require('./utils/emailApplicationExtractor.util');
classifyEmail({ from, subject, bodySnippet }, apps);          // status + match + confidence
isFreshApplicationConfirmation({ from, subject, bodyText, receivedAt }, { classifiedStatus });
```
Note `body_snippet` in `email_logs` is truncated to 500 chars; the poller classified up to 3000 chars. If the truncated snippet is not enough to reproduce, ask the user for the full email text.

### Symptom → likely cause checklist
| Symptom | First suspects |
|---|---|
| Rejection classified `Applied` | Phrase missing in `STRONG_REJECTION_KEYWORDS`; polite openers ("thank you for applying") hit `STATUS_KEYWORDS.Applied`; `CONFIRMATION_SUPPRESSORS` zeroing soft `Rejected` (Rule 1 in `statusDetector.js`); Rule 2 Applied-vs-Rejected conflict without a strong keyword |
| Interview invite missed / false interview | `HARD/SOFT_INTERVIEW_NEGATIVE_GUARDS`, `EXPLICIT_INVITE_SIGNALS`, calendar markers, `ACKNOWLEDGMENT_SUBJECT_PATTERN` |
| "Missing Application?" for an existing app | Log says `Unbinding fresh confirmation` → `isFreshApplicationConfirmation` returned true wrongly (missing `NON_CONFIRMATION_DISQUALIFIERS` phrase, or bare "thank you for applying" counted) → stale (>14d) / terminal app unbound; or `findMatchingApplication` missed (company similarity, role similarity, 14-day window, conflicting LinkedIn IDs) |
| Wrong application bound | Sibling apps at same company; `hasDisambiguator`/`ambiguous`; intern vs senior guards; job-ID mismatch; short/generic company name (`GENERIC_COMPANY_WORDS`, `isShortOrGenericCompany`) |
| No match (`0%`/Unmatched) for a real app | Company extraction from sender domain/display name/subject (`extractDomain`, `extractCompanyFromSubject`, `ATS_DOMAIN_SEGMENTS`); personal-email sender; MIN_MATCH_CONFIDENCE 0.45 |
| Not auto-updated | confidence < 0.7, `ambiguous`, terminal Guard 1, transition Guard 2, `SILENT_STATUSES` |
| Email never appears | `isNoiseEmail`; `smtp_last_uid` cursor past it; oversized message; parse failure in logs; `findByMessageId` dedupe |

State the root cause as a numbered chain (what each stage decided and why), citing file + line.

## 4. Fix
1. New branch from `origin/main` (see ground rules).
2. Make the **smallest general fix** (extend phrase lists, tighten a guard) rather than special-casing a company. Keep EN + HE parity where relevant. Phrase lists are matched on `normalizeText` output (lowercased, curly quotes → `'`, en/em dash → `-`), so write keywords with straight apostrophes.
3. Add **anonymized regression tests that mirror the real email structure and phrasing** from the ticket while replacing all identifying names (user/candidate name, recruiter name, company name, sender local-part/tenant subdomain, real `message_id`, real job/application IDs) with close, realistic fictional equivalents (e.g. `Solara Renewable Energy Ltd (SLRA)` / `Noa Levy <notifications@solaraenergy.comeet-notifications.com>`):
   - classifier test in `tests/emailClassifier.test.js` (status + matched app + confidence),
   - extractor/guard test if `isFreshApplicationConfirmation`/`extract*` is involved,
   - an end-to-end `pollUserInbox` test in `tests/services/mailPoller.hardening.test.js` asserting the update/notification/log row (and absence of a bogus suggestion).
4. If the UI is touched (`frontend/src/pages` or `components`): run the E2E audit (`.agents/skills/e2e-audit/SKILL.md`) and add/adjust Vitest tests.
5. Validate (sequential, low-RAM machine): follow `.agents/skills/validate-changes/SKILL.md`. Minimum: `npm test` and `npm run test:integration` in `backend/`; `npm run lint` + `npx vitest run <touched test>` in `frontend/` if UI changed. Use `npx vitest run` (not watch mode) and run long suites as background tasks.
6. Commit with a conventional message (`fix(email): ...`) and push the branch (`git push -u origin <branch>`). Only commit/push when the user asked for it.

## 5. Repair the affected user's data (ask first)
Only after the fix is **deployed** (check `git log --oneline -1` on the server contains it) and the user confirms. The poller skips any `message_id` already in `email_logs` and only fetches UIDs `> smtp_last_uid`, so re-processing needs:
1. Delete the wrong `email_logs` row(s) (by `id` **and** `user_id`).
2. Delete the wrong `email_app_suggestion` notification(s) (or any bogus `email_app_created` app, via the app's normal delete path).
3. Rewind `app_settings.smtp_last_uid` by a margin (e.g. 30 UIDs below the email's UID; the current value is the high-water mark) and set `smtp_last_polled_at` to 1h ago so the user is due on the next cron tick (default interval 15–30 min).
   Other emails in the range already have log rows → skipped; noise is re-evaluated → noise again.
4. Verify after the next poll: `[MAIL POLLER] Auto-updated application`, log row now has `application_id`/correct status, expected `email_sync` notification exists, no new suggestion, cursor back at the old high-water mark.

If the fix is **not** deployed yet, offer a direct data patch instead (`applicationsService.updateApplication(userId, appId, { status, event_date })` so history stays correct + fix the log row + dismiss/delete the suggestion + create the notification), still with a dry-run first.

## 6. Write the PR (final deliverable)
Output the PR as ready-to-paste markdown and, if the branch is pushed, the GitHub compare URL printed by `git push`. **Keep PR text privacy-safe:** never include real usernames, user IDs, recruiter names, real sender addresses, or real company names from private user emails—use the same anonymized close equivalents used in the regression tests (e.g., `Solara Renewable Energy Ltd (SLRA)` / `Noa Levy <notifications@solaraenergy.comeet-notifications.com>`). Use this template:

```markdown
**Title:** fix(email): <what is now detected correctly>

## Problem
<User-visible symptom with anonymized company/recruiter/role, quote the anonymized subject and key body sentence>.
Root cause chain (from production PM2 logs + DB):
1. <stage> — <what it decided and why> (`file:line`)
2. ...

## Changes
**Backend** – <files + one line each>
**Frontend** – <only if touched>

## Tests
- <test file>: <scenario using the anonymized email fixture>
- Validation: backend unit N/N, integration N/N, lint clean, <frontend suites>.

## Data remediation (production)
<what was reset/patched for the affected user without exposing PII/IDs, or "none needed">

Closes #<ticket>
```
Include `Closes #<number>` only if the user gave an issue number; otherwise ask for it. Keep the final chat reply short: root cause, what changed, test counts, PR link/text.

## Reference case (Riverside, 2026-12-27)
Email "Your Application for Junior Software Engineer at Riverside": *"Thank you for applying… we've decided to move forward with candidates whose experience more closely aligns… this isn't the outcome you may have hoped for"* was classified `Applied` (no matching rejection keyword; "thank you for applying" matched `Applied`), counted as a fresh confirmation (disqualifiers missed it), unbound the 30-day-old app #530 (stale >14d), and Track B suggested a duplicate application. Fixed by extending `STRONG_REJECTION_KEYWORDS`/`NON_CONFIRMATION_DISQUALIFIERS`; data repaired by deleting the log + suggestion and rewinding `smtp_last_uid`.
