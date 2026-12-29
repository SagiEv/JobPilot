---
name: debug-job-fetch
description: Investigates a job-link fetch failure or bad extraction (wrong/missing company, role or location, messy or truncated description, false "expired / login wall / listing page" errors, SITE_NOT_FETCHABLE) for a specific site URL, optionally from user-supplied page HTML (works even when the job link is already gone), by reproducing the scrape stage by stage, finds the failing extractor/guard, fixes it with regression tests on a new branch from main, and writes the PR text that closes the ticket.
version: 1.0.0
---

# Debug Job Fetch Skill

Use when the user gives a **site/job URL** (or a few) that "fetched but the format failed", optionally together with the page **HTML** (see §2a), for example:
- Company, role title or location is wrong, empty, or contains junk (`| LinkedIn`, `Careers`, domain name, job id, seniority as location...).
- Description includes nav bars, cookie banners, footers, application forms, raw JSON/CSS, or is cut off.
- A valid job is rejected: `JOB_EXPIRED`, `NOT_A_JOB_POSTING`, `SITE_NOT_FETCHABLE`, "requires login / bot check", "careers listing page".
- A closed/garbage page is accepted as a real job.

The loop is: **reproduce → locate the stage → fix → regression test → validate → PR**.

> **Job postings are temporary.** The link may be dead (404, closed, removed) by the time we investigate. If the user supplies HTML (page source, rendered DOM, Jina markdown, or ATS JSON), **always** run the offline harness in §2a with it, even if the live URL no longer works, and **always** turn it into a permanent regression fixture (§4). Ask the user for the HTML whenever the live URL is expired/unavailable or behaves differently from what they saw.

## 0. Ground rules
- Read `.agent/SERVICE_MAP.md` and `.agent/BACKEND_NODE.md` first (project rule). Do not recursively scan directories; use the file map below.
- Tier is the **Node backend** (`backend/utils/scraper/`). The frontend only displays the result (`POST /api/tailor/fetch-job` → `frontend/src/services/dataService.js`).
- Work on a **new branch from `origin/main`** (`git fetch origin main && git checkout -b fix/<short-name> origin/main`).
- Never defeat bot/CAPTCHA/login walls. If a site is gated by a CAPTCHA/"verify you are human"/login wall, stop and report it; the correct outcome is a clear 422 error, not a bypass. Only fix extraction/formatting of content that is actually returned.
- Respect the SSRF guard (`validateSafeHttpUrl`) and Jina pacing; do not hammer a site (a handful of requests per investigation).
- Do not hard-code per-company hacks when a general rule works. If a site-specific rule is unavoidable (e.g. a known ATS URL pattern), keep it narrow and tested.

## 1. Pipeline map
Public facade: `backend/utils/scraper.util.js` → `scrapeJobPage(url)` in `backend/utils/scraper/jobPageScraper.js`. It returns `{ source, job: { roleTitle, company, location, jobLink, description }, warning }` or throws `AppError(…, 422, code)`.

| Step | File | Notes |
|---|---|---|
| URL sanitize / SSRF / shortener / negative cache | `urlSecurity.js` (`validateSafeHttpUrl`, `resolveShortenerRedirect`, `normalizeUrlCacheKey`, `canonicalizeJobUrl`, `getCachedFailure`) | Failed URLs are **cached** for 30 min (`FAILED_URL_CACHE_TTL_MS`); call `clearFailedUrlCache()` when re-testing |
| Early reject non-job LinkedIn URLs | `contentGuards.js` (`isNonJobLinkedInUrl`) | `NOT_A_JOB_POSTING` |
| **Stage 1** public ATS / LinkedIn guest API | `publicAtsFetcher.js` (`tryFetchPublicAtsJob`: LinkedIn guest, Greenhouse incl. `?gh_jid=`, Lever, SmartRecruiters, Ashby, Workable, Eightfold) | `source: 'ats_api'` / `'linkedin_guest'`; 404/410 → expired |
| **Stage 2** direct HTML (6s) | `jobPageScraper.js` + `metadataExtractors.js` (`extractJobPostingJsonLd`, `extractHtmlTitle`, `extractHtmlSiteName`, `extractGreenhouseBoardTokenFromHtml`) | JSON-LD JobPosting fast path → `source: 'jsonld'`; otherwise `htmlText` kept as fallback (`source: 'html'`). LinkedIn URLs skip this stage |
| **Stage 3** Jina Reader (25s, paced) | `jinaClient.js`, `linkedinExtractor.js`, `contentGuards.js` (`cleanJinaMarkdown`, guards) | `source: 'jina'` |
| Title/company/location parsing | `metadataExtractors.js` (`parseRoleAndCompanyFromTitle`, `inferCompanyFallback`, `splitCompanyAndLocation`, `extractLocationFromHeaderLines`, `normalizeLocation`, `humanizeSlug`) | Most "wrong company/role/location" bugs |
| Description cleaning | `contentGuards.js` (`htmlToReadableText`, `cleanJinaMarkdown`, `stripEmbeddedCodeBlobs`, `cleanMalformedBoldHeadings`, `stripInlineCookieBanners`, `decodeHtmlEntities`) | Most "junk in description" bugs |
| Rejection guards | `contentGuards.js` (`isAuthWallOrBlocked`, `isExpiredOrErrorJobPage`, `isCookieConsentDump`, `isCodeOrConfigDump`, `isJobDirectoryListing`, `isLinkedInCompanyPage`, `isNonJobMarketingHomepage`) | False "expired/blocked/listing" errors |
| Final validation / sanitization | `metadataExtractors.js` `validateExtractedJob` (min 60 chars / 10 words structured, 120 / 18 unstructured) + `sanitizeMetadataField` in `contentGuards.js` | Drops too-short results, cleans role/company |

Related (only if the format problem is about *pasted JSON*, not a URL): `backend/utils/jobInputNormalizer.js` and `frontend/src/utils/jobInputNormalizer.js` (`parseJobJson`, `normalizeJobInput`).
Consumers: `controllers/tailor.controller.js` (`fetchJobFromUrl`), `services/tailor.service.js`, `services/mailPoller.service.js` (LinkedIn auto-create), career-site scraping (`careerLinksScraper.js`).

Tests: `backend/tests/utils/scraper.util.test.js` (mocks `axios`; follow its patterns: stage-2 mock first, then Jina mock, `clearFailedUrlCache()` in `beforeEach`).

> The scraper has **no log lines** (no `logger`/`console` in `utils/scraper/`), and failures return 422 to the client. Production PM2 logs rarely explain a fetch failure, so the primary tool is **live reproduction**, not log grepping.

## 2. Reproduce (read-only)

### 2a. Offline from supplied HTML (do this first whenever HTML is provided)
What to ask the user for (together with the URL, even a dead one, because the URL drives ATS detection, company inference from the domain and canonicalization):
- **Page source** (`view-source:` → save/copy all) → this is what Stage 2 (direct HTML fetch) sees.
- **Rendered DOM** (DevTools → Elements → right-click `<html>` → Copy → Copy outerHTML) → closest to what Jina Reader sees for JS-rendered/SPA sites. Note: a rendered DOM can differ from the raw source (hydrated content, injected cookie banners).
- Optionally the **Jina markdown/JSON** (from `https://r.jina.ai/<url>`) or the **ATS API JSON** (Greenhouse/Lever/Ashby/Workable/SmartRecruiters/Eightfold) or the **LinkedIn guest card HTML** if the issue is in those stages.

Save the pasted content **verbatim** to files in a scratch folder outside the repo (do not paraphrase or re-indent; if it is too large to paste, ask for a file path). Then run the real `scrapeJobPage` pipeline with `axios` stubbed so each stage is fed only the files provided; everything else fails "offline" and falls through exactly like a network error would. No network, no Jina quota, works for expired links.

```js
// scratch-offline.js
// run: node scratch-offline.js --url "<original url>" [--page page.html] [--jina jina.json|jina.md] [--api ats.json] [--guest guest.html]
const path = require('path');
const fs = require('fs');
const BE = 'C:/Users/karin/Desktop/JobPilot-WebApp/backend';
const axios = require(path.join(BE, 'node_modules/axios'));
const S = require(path.join(BE, 'utils/scraper.util'));

const arg = (n) => { const i = process.argv.indexOf(`--${n}`); return i > -1 ? process.argv[i + 1] : null; };
const read = (f) => (f ? fs.readFileSync(f, 'utf8') : null);
const url = arg('url');
const page = read(arg('page'));
const jinaRaw = read(arg('jina'));
const api = read(arg('api'));
const guest = read(arg('guest'));
const offline = () => Object.assign(new Error('offline'), { code: 'ENOTFOUND' }); // no err.response => treated as a network failure

axios.get = async (u) => {
  const target = String(u);
  if (target.startsWith('https://r.jina.ai/')) {
    if (!jinaRaw) throw offline();
    let data = jinaRaw;
    try { data = JSON.parse(jinaRaw); } catch { /* raw markdown with a "Title: ..." line */ }
    return { status: 200, data };
  }
  if (/jobs-guest\/jobs\/api\/jobPosting/.test(target)) {
    if (!guest) throw offline();
    return { status: 200, data: guest };
  }
  if (/boards-api\.greenhouse\.io|api\.lever\.co|api\.smartrecruiters\.com|api\.ashbyhq\.com|apply\.workable\.com\/api|\/api\/apply\/v2\/jobs/.test(target)) {
    if (!api) throw offline();
    return { status: 200, data: JSON.parse(api) };
  }
  if (!page) throw offline();       // Stage 2 direct HTML (also used for shortener lookups: no Location header => URL unchanged)
  return { status: 200, data: page, headers: {} };
};

(async () => {
  S.clearFailedUrlCache();
  try {
    const r = await S.scrapeJobPage(url);
    console.log('SOURCE:', r.source);
    console.log(JSON.stringify(r.job, null, 2));
  } catch (e) {
    console.log('ERROR', e.status, e.code, e.message);
  }
})();
```
Run it several ways to isolate the stage that is wrong:
1. `--page` only → exercises Stage 2 (JSON-LD → `source: 'jsonld'`, else HTML text → `source: 'html'` because Jina "fails" offline).
2. `--jina` only (plus `--page` to also reproduce the exact ordering) → exercises Stage 3 cleaning/parsing (`source: 'jina'`).
3. `--api` / `--guest` → exercises Stage 1 parsers.

For finer inspection call the pure helpers directly on the saved files (`extractJobPostingJsonLd`, `extractHtmlTitle`, `extractHtmlSiteName`, `parseRoleAndCompanyFromTitle`, `inferCompanyFallback`, `htmlToReadableText`, `cleanJinaMarkdown`, and each guard from `contentGuards.js`), as in the live script below.

If the offline output reproduces the user's wrong result, the bug is in our code and you can proceed to §3 without touching the network. If it does **not** reproduce (output looks correct), the difference is environmental (different HTML served to a datacenter IP, A/B variant, Jina output differing from the DOM copy): say so, ask for the Jina markdown or the exact failing output, and compare with §2c.

### 2b. Live, stage by stage (when the link is still available)
Create a throwaway script **outside the repo** (e.g. under the conversation scratch dir or `$env:TEMP`) and require the backend modules by absolute path, so nothing gets committed. Run it from `backend/` so `dotenv` loads `JINA_API_KEY`.

```js
// scratch-fetch.js  (run: node <path>\scratch-fetch.js "<url>")
const path = require('path');
const BE = 'C:/Users/karin/Desktop/JobPilot-WebApp/backend';
require(path.join(BE, 'node_modules/dotenv')).config({ path: path.join(BE, '.env') });
const axios = require(path.join(BE, 'node_modules/axios'));
const S = require(path.join(BE, 'utils/scraper.util'));
const M = require(path.join(BE, 'utils/scraper/metadataExtractors'));
const G = require(path.join(BE, 'utils/scraper/contentGuards'));
const { BROWSER_USER_AGENT } = require(path.join(BE, 'utils/scraper/urlSecurity'));
const fs = require('fs');

(async () => {
  const url = S.validateSafeHttpUrl(process.argv[2]);
  S.clearFailedUrlCache();
  console.log('URL:', url, '| canonical:', S.canonicalizeJobUrl(url));

  // Final result exactly as the API returns it
  try { console.log('RESULT', JSON.stringify(await S.scrapeJobPage(url), null, 2)); }
  catch (e) { console.log('ERROR', e.status, e.code, e.message); }
  S.clearFailedUrlCache();

  // Stage 2 raw
  try {
    const r = await axios.get(url, { headers: { 'User-Agent': BROWSER_USER_AGENT, Accept: 'text/html' }, timeout: 8000 });
    fs.writeFileSync('raw.html', r.data);
    console.log('HTML status', r.status, '| title:', M.extractHtmlTitle(r.data), '| site:', M.extractHtmlSiteName(r.data));
    console.log('JSON-LD:', JSON.stringify(M.extractJobPostingJsonLd(r.data))?.slice(0, 600));
    const text = G.cleanJinaMarkdown(G.htmlToReadableText(r.data));
    console.log('html guards:', { expired: G.isExpiredOrErrorJobPage(text, ''), blocked: G.isAuthWallOrBlocked(text, ''), cookie: G.isCookieConsentDump(text), code: G.isCodeOrConfigDump(text), listing: G.isJobDirectoryListing(text, '') });
  } catch (e) { console.log('HTML fetch failed', e.response?.status, e.message); }

  // Stage 3 raw (Jina)
  try {
    const h = { Accept: 'application/json', 'X-Return-Format': 'markdown' };
    if (process.env.JINA_API_KEY) h.Authorization = `Bearer ${process.env.JINA_API_KEY.trim()}`;
    const j = await axios.get(`https://r.jina.ai/${url}`, { headers: h, timeout: 25000 });
    fs.writeFileSync('raw-jina.json', JSON.stringify(j.data, null, 2));
    const d = j.data?.data || {};
    console.log('JINA title:', d.title, '\n--- first 1500 chars of markdown ---\n', String(d.content || '').slice(0, 1500));
    console.log('parsed title ->', M.parseRoleAndCompanyFromTitle(d.title, url, ''));
  } catch (e) { console.log('Jina failed', e.response?.status, e.message); }
})();
```
Adapt freely (e.g. call `tryFetchPublicAtsJob` from `publicAtsFetcher.js` for ATS URLs). The `raw.html` / `raw-jina.json` it writes can be fed straight into the §2a offline harness later (the link may be gone by then) and are the **source for the test fixture**; do not commit them whole, trim them (see §4).

### 2c. Compare with production when behavior differs
Sites often block datacenter IPs (the server is an Oracle Cloud VM) or rate-limit Jina. If local works but the user saw a failure (or vice versa), run the same check on the server (read-only, no DB):
```powershell
$r = @'
cd /home/ubuntu/JobPilot/backend
node -e '
require("dotenv").config();
const S = require("./utils/scraper.util");
S.scrapeJobPage(process.argv[1]).then(r => console.log(JSON.stringify(r, null, 2))).catch(e => console.log("ERROR", e.status, e.code, e.message));
' "<URL>"
'@
$r | ssh -i "C:\Users\karin\Desktop\JobPilot-WebApp\server\ssh-key-2026-05-07.key" -o StrictHostKeyChecking=no ubuntu@151.145.82.12 "bash -s"
```
(`server/` is gitignored; see `server/README.md`. Confirm the backend dir with `pm2 jlist` if the path changed. Never print `server/.env` contents.) If the only difference is IP blocking / a CAPTCHA, that is an environmental limit: report it, do not bypass.

## 3. Locate the failing stage
Decide **which stage produced the final job** (`source`) and **which input was wrong**:

| Symptom | First suspects |
|---|---|
| Company is the domain/ATS name, a slug, or `Careers` | `inferCompanyFallback`, `humanizeSlug`, `sanitizeMetadataField` (`isDomainOnlyLabel`, banned names), `GENERIC_ATS_HOST_STEMS`, `htmlSiteName` (og:site_name) vs JSON-LD `hiringOrganization` |
| Role has company/location/"Careers"/job id/` | LinkedIn` suffix | `parseRoleAndCompanyFromTitle` (separators `-`, `–`, `|`, `at`, `@`, Hebrew titles), `cleanRoleTitlePrefix` |
| Location wrong or empty | `extractLocationFromJsonLd`, `extractLocationFromHeaderLines`, `splitCompanyAndLocation`, `normalizeLocation` (seniority like "Junior" mistaken for location) |
| Description has nav/cookie/footer/form/JSON | `cleanJinaMarkdown` (boilerplate lists EN/HE), `stripInlineCookieBanners`, `stripEmbeddedCodeBlobs`, `htmlToReadableText` (HTML → text of `<br>/<li>/<p>`), `cleanMalformedBoldHeadings` |
| Description truncated / merged words / entities (`&amp;`, `&#39;`) | `htmlToReadableText`, `decodeHtmlEntities`, `MAX_DESC_LEN` (15000), ATS fetcher's HTML conversion |
| Valid job rejected as expired / listing / blocked | The specific guard in the table; check its phrase lists against the page text (EN + HE). Soft-404s (Workday), generic "no longer available" phrases in unrelated page chrome |
| Closed/garbage page accepted | Missing phrase in `isExpiredOrErrorJobPage`/`isNonJobMarketingHomepage`; `validateExtractedJob` thresholds |
| Works on ATS but not on the company's custom domain | URL pattern missing in `tryFetchPublicAtsJob` (Greenhouse `gh_jid`, Eightfold white-label, etc.), or the HTML embeds a token that `extractGreenhouseBoardTokenFromHtml` misses |
| Fails only on second try | Negative cache (`recordCachedFailure`) holding an earlier 422; tracking params affecting `normalizeUrlCacheKey` |

State the root cause as a short chain: input → stage → function → why the output is wrong (cite `file:line`).

## 4. Fix
1. New branch from `origin/main`.
2. Make the **smallest general fix** in the responsible function (phrase list, regex, parser rule). Preserve EN + HE behavior and existing guards; avoid loosening a guard in a way that lets login walls/cookie dumps through.
3. Add a **regression test in `backend/tests/utils/scraper.util.test.js`** that mocks `axios.get` with a **trimmed, representative fixture** of the real response (enough HTML/markdown to exercise the bug, no tracking junk, no personal data — replace any recruiter/contact names, personal emails, or user-identifying IDs with realistic fictional equivalents) and asserts the exact `source`, `roleTitle`, `company`, `location`, and key description properties (`toContain` / `not.toContain` for the junk that used to appear). For pure parsers, add a unit test calling the function directly (like the existing `parseRoleAndCompanyFromTitle` tests).
   - **Always build the test from the supplied/saved HTML** (not from a live fetch) so the test stays valid after the posting is removed. Keep only the parts that matter: `<title>`, `og:*` meta, the `application/ld+json` block, and the job content container; drop scripts/styles/analytics/tracking ids and any personal data. Order the `axios.get` mocks like the existing tests (Stage 2 HTML first, then Jina if the case needs it) or use `mockImplementation` keyed on URL.
   - Inline fixtures up to a few KB; for larger ones create `backend/tests/fixtures/scraper/<site>-<role>.html` (or `.md`/`.json`) and read it with `fs.readFileSync(path.join(__dirname, '../fixtures/scraper/...'))`.
   - Before fixing, confirm the new test **fails** on `origin/main` code with the same wrong output the user reported.
4. Run the new test first (`npx jest tests/utils/scraper.util.test.js -t "<name>"`), then re-run the live script against the URL to confirm the real output is now correct.
5. Update `backend/docs/DIRECTORY_MAP.md` only if you added/removed a file.
6. Validate (sequential, low-RAM machine; long runs as background tasks): `npm test` and `npm run test:integration` in `backend/`. If frontend files changed, also `npm run lint` + the touched Vitest files and run `.agents/skills/e2e-audit/SKILL.md`. For a full pre-push check use `.agents/skills/validate-changes/SKILL.md`.
7. Commit (`fix(scraper): ...`) and push only when the user asks.

## 5. Write the PR (final deliverable)
Produce ready-to-paste markdown (and the compare URL printed by `git push`, if pushed):

```markdown
**Title:** fix(scraper): <what now extracts/formats correctly> (<site or ATS>)

## Problem
Fetching `<url>` (<site/ATS>) returned <wrong output / error code>: <concise before-values, e.g. company "Careers", location "Junior">.
Root cause: <stage> — <function> <why> (`file:line`).

## Changes
- `<file>`: <one line each>

## Before / After
| Field | Before | After |
|---|---|---|
| company | ... | ... |
| roleTitle | ... | ... |
| location | ... | ... |
| description | <junk present> | <clean> |

## Tests
- `scraper.util.test.js`: <scenario with trimmed real fixture>
- Validation: backend unit N/N, integration N/N<, frontend if touched>.
- Offline check: ran the supplied HTML through the real pipeline (`scrapeJobPage` with stubbed `axios`) → <result> (link <still live | no longer available>).
- Live check (only if the link is still up): re-ran `<url>` locally (<and on prod VM if relevant>) → <result>.

## Notes
<Any environment limits, e.g. site blocks datacenter IPs / requires login: not bypassed.>

Closes #<ticket>
```
Include `Closes #<number>` only if the user provided an issue number; otherwise ask. Keep the final chat reply short: root cause, what changed, before/after, test counts, PR text/link.
