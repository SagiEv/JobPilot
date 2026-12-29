'use strict';

const fs = require('fs');
const os = require('os');
const path = require('path');

const {
    createTheWorkerCatalogStore,
    normalizeText,
    compactText,
    toInterviewPath,
} = require('../../utils/recon/theworkerCatalog');
const {
    parseTheWorkerInterviewsPage,
    decodeHtmlEntities,
    extractPageLinks,
} = require('../../utils/recon/theworkerParser');
const {
    createTheWorkerAdapter,
    validateTheWorkerInterviewPath,
} = require('../../utils/recon/theworkerAdapter');
const { scoreReconItems } = require('../../utils/recon/relevanceScorer');

const makeSyntheticCatalog = (extra = []) => {
    const base = [
        { value: 'IBI בית השקעות', data: '/company/reviews/IBI בית השקעות/IBI investment house' },
        { value: 'אי.בי.אי בית השקעות', data: '/company/reviews/אי.בי.אי בית השקעות/Ibi' },
        { value: 'ליבי', data: '/company/reviews/ליבי/Libi' },
        { value: "צ'קפוינט", data: "/company/reviews/צ\\'קפוינט/Check Point" },
        { value: 'נייס', data: '/company/reviews/נייס/NICE' },
        ...extra,
    ];
    // Pad to >= 105 unique entries so sanity guard passes
    for (let i = 0; i < 105; i += 1) {
        base.push({ value: `חברה ${i}`, data: `/company/reviews/חברה ${i}/Company ${i}` });
    }
    return { suggestions: base };
};

const makeInterviewBlockHtml = ({
    id = '66342',
    role = 'מפתח C#',
    interviewDate = 'יולי 2024',
    postedDate = '01.05.2026',
    process = '- ראיון טלפוני<br />- ראיון טכני בזום',
    questions = 'שאלות על C# &amp; .NET<br />שאלות 2sum מליטקוד',
    answerText = '',
} = {}) => `
<table class="container-interview" cellspacing="4" cellpadding="6">
  <tr>
    <td colspan="2" class="noselect">
      <img src="/images/v2/quest-blue.png"> ראיון לתפקיד <a href="/interview/role/rev/dev">${role}</a>
      <span>${interviewDate}</span>
      <span style="float:left;">${postedDate}</span>
    </td>
  </tr>
  <tr>
    <td>פרטים כלליים לגבי התהליך</td>
    <td class="noselect">${process}</td>
  </tr>
  <tr>
    <td>שאלות מתוך הראיון</td>
    <td class="noselect">${questions}</td>
  </tr>
  <tr>
    <td>תשובות</td>
    <td><span id="new_answer_${id}">הוסף תשובה</span></td>
  </tr>
  ${answerText ? `<tr class="row_show_answer_${id}"><td>${answerText}</td></tr>` : ''}
</table>
`;

describe('Interview Recon — TheWorker Catalog Store', () => {
    let tmpDir;

    beforeEach(() => {
        tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'recon-cat-'));
    });

    afterEach(() => {
        fs.rmSync(tmpDir, { recursive: true, force: true });
    });

    it('normalizes Hebrew punctuation and converts review paths to interview paths', () => {
        expect(normalizeText('אי.בי.אי בית השקעות')).toBe('אי בי אי בית השקעות');
        expect(compactText('אי.בי.אי')).toBe('איביאי');
        expect(toInterviewPath("/company/reviews/צ\\'קפוינט/Check Point")).toBe("/company/interviews/צ'קפוינט/Check Point");
        expect(toInterviewPath('https://evil.com/company/reviews/a/b')).toBe('');
    });

    it('ranks both IBI variants above substring matches like Libi and persists/reloads disk snapshot', async () => {
        const cacheFile = path.join(tmpDir, 'catalog.json');
        const fetcher = jest.fn().mockResolvedValue(makeSyntheticCatalog());

        const store1 = createTheWorkerCatalogStore({ cacheFile, fetcher });
        const results = await store1.searchCatalog('IBI', { limit: 5 });

        expect(fetcher).toHaveBeenCalledTimes(1);
        expect(results[0].displayName).toBe('אי.בי.אי בית השקעות');
        expect(results[1].displayName).toBe('IBI בית השקעות');
        expect(results[0].matchScore).toBeGreaterThan(results[2].matchScore);
        expect(fs.existsSync(cacheFile)).toBe(true);

        // Cold restart: second store reads from disk snapshot with 0 network calls
        const fetcher2 = jest.fn().mockResolvedValue(makeSyntheticCatalog());
        const store2 = createTheWorkerCatalogStore({ cacheFile, fetcher: fetcher2 });
        const results2 = await store2.searchCatalog('איביאי', { limit: 3 });

        expect(fetcher2).not.toHaveBeenCalled();
        expect(results2[0].displayName).toBe('אי.בי.אי בית השקעות');
    });

    it('uses stale-while-revalidate and single-flight lock when TTL expires', async () => {
        const cacheFile = path.join(tmpDir, 'swr.json');
        let callCount = 0;
        let resolveRefresh;
        const fetcher = jest.fn().mockImplementation(() => {
            callCount += 1;
            if (callCount === 1) return Promise.resolve(makeSyntheticCatalog());
            return new Promise((resolve) => {
                resolveRefresh = () => resolve(makeSyntheticCatalog([{ value: 'חדש בעמ', data: '/company/reviews/חדש בעמ/NewCo' }]));
            });
        });

        const store = createTheWorkerCatalogStore({ cacheFile, ttlMs: -1, fetcher });
        // Initial load
        await store.searchCatalog('IBI');
        expect(callCount).toBe(1);

        // Two concurrent stale queries should return immediately and trigger only 1 background refresh
        const [r1, r2] = await Promise.all([store.searchCatalog('IBI'), store.searchCatalog('NICE')]);
        expect(r1.length).toBeGreaterThan(0);
        expect(r2.length).toBeGreaterThan(0);
        expect(callCount).toBe(2);

        resolveRefresh();
        await new Promise((r) => setTimeout(r, 10));

        const rNew = await store.searchCatalog('NewCo');
        expect(rNew[0].displayName).toBe('חדש בעמ');
    });

    it('rejects corrupted/truncated refresh payloads and keeps last-known-good catalog', async () => {
        const fetcher = jest.fn()
            .mockResolvedValueOnce(makeSyntheticCatalog())
            .mockResolvedValueOnce({ suggestions: [{ value: 'Broken', data: '/company/reviews/Broken/Broken' }] });

        const store = createTheWorkerCatalogStore({ enableDisk: false, fetcher });
        await store.ensureLoaded();
        expect(store.getCatalogMeta().count).toBeGreaterThanOrEqual(105);

        await expect(store.refreshCatalog({ force: true })).rejects.toThrow(/sanity check/i);
        expect(store.getCatalogMeta().count).toBeGreaterThanOrEqual(105);
    });
});

describe('Interview Recon — TheWorker HTML Parser', () => {
    it('extracts unblurred interview fields, entities, answers, and pagination links', () => {
        const html = `
            <div>
              ${makeInterviewBlockHtml({ id: '101', answerText: 'להשתמש ב-HashMap' })}
              ${makeInterviewBlockHtml({ id: '102', role: 'מתפעל', questions: 'ספר על עצמך' })}
              <a href="/company/interviews/IBI/IBI/page/2">2</a>
              <a href="/company/interviews/IBI/IBI/page/5">5</a>
            </div>
        `;
        const parsed = parseTheWorkerInterviewsPage(html, {
            companyDisplay: 'IBI בית השקעות',
            pageUrl: 'https://www.theworker.co.il/company/interviews/IBI/IBI',
        });

        expect(parsed.blockCount).toBe(2);
        expect(parsed.items).toHaveLength(2);
        expect(parsed.items[0]).toMatchObject({
            source: 'theworker',
            externalId: '101',
            role: 'מפתח C#',
            interviewDate: 'יולי 2024',
            postedDate: '01.05.2026',
            answers: ['להשתמש ב-HashMap'],
        });
        expect(parsed.items[0].questions).toContain('C# & .NET');
        expect(parsed.items[0].questions).toContain('\n');
        expect(parsed.pageLinks).toEqual([2, 5]);
        expect(parsed.maxPageLink).toBe(5);
        expect(decodeHtmlEntities('A &amp; B &#39;ok&#39;')).toBe("A & B 'ok'");
        expect(extractPageLinks('<a href="/x/page/3">3</a><a href="/x/page/2">2</a>')).toEqual([2, 3]);
    });
});

describe('Interview Recon — TheWorker Adapter (Wave Pagination & LRU Cache)', () => {
    it('validates SSRF path allowlist strictly', () => {
        expect(() => validateTheWorkerInterviewPath('https://evil.com/company/interviews/a/b')).toThrow();
        expect(() => validateTheWorkerInterviewPath('/company/interviews/../../etc/passwd')).toThrow();
        expect(validateTheWorkerInterviewPath('/company/reviews/IBI/Ibi')).toBe('/company/interviews/IBI/Ibi');
    });

    it('fetches sliding-window waves in parallel, stops cleanly when blocks < 10, and caches results', async () => {
        const makePageHtml = (pageNum, count, pageLinks) => {
            const blocks = Array.from({ length: count }, (_, idx) =>
                makeInterviewBlockHtml({ id: `${pageNum}0${idx}`, role: `Role P${pageNum}-${idx}` })
            ).join('\n');
            const pager = pageLinks.map((p) => `<a href="/company/interviews/IBI/IBI/page/${p}">${p}</a>`).join('');
            return `${blocks}\n${pager}`;
        };

        const requestedUrls = [];
        const pageFetcher = jest.fn().mockImplementation(async (url) => {
            requestedUrls.push(url);
            if (url.endsWith('/page/2')) return { status: 200, html: makePageHtml(2, 10, [1, 2, 3]) };
            if (url.endsWith('/page/3')) return { status: 200, html: makePageHtml(3, 4, [1, 2, 3]) };
            if (url.endsWith('/page/4')) return { status: 500, html: 'Server Error' };
            return { status: 200, html: makePageHtml(1, 10, [2, 3]) };
        });

        const adapter = createTheWorkerAdapter({ pageFetcher, waveDelayMs: 0, cacheMaxEntries: 2 });
        const target = { source: 'theworker', sourceId: '/company/interviews/IBI/IBI', displayName: 'IBI' };

        const first = await adapter.fetchInterviews(target);
        expect(first.pagesFetched).toBe(3);
        expect(first.items).toHaveLength(24);
        expect(first.hasMorePages).toBe(false);
        expect(first.cached).toBe(false);
        // Never attempted /page/4 (which would 500)
        expect(requestedUrls.some((u) => u.endsWith('/page/4'))).toBe(false);

        // Second call hits LRU cache with 0 additional fetches
        const second = await adapter.fetchInterviews(target);
        expect(second.cached).toBe(true);
        expect(second.items).toHaveLength(24);
        expect(pageFetcher).toHaveBeenCalledTimes(3);
    });

    it('reports hasMorePages when hitting maxPages cap on large companies and handles HTTP 500 gracefully', async () => {
        const makeFullPage = (pageNum, links) =>
            Array.from({ length: 10 }, (_, idx) => makeInterviewBlockHtml({ id: `${pageNum}00${idx}` })).join('') +
            links.map((p) => `<a href="/company/interviews/NICE/NICE/page/${p}">${p}</a>`).join('');

        const pageFetcher = jest.fn().mockImplementation(async (url) => {
            if (url.endsWith('/page/2')) return { status: 200, html: makeFullPage(2, [1, 2, 3, 4, 5]) };
            return { status: 200, html: makeFullPage(1, [2, 3, 4, 5]) };
        });

        const adapter = createTheWorkerAdapter({ pageFetcher, waveDelayMs: 0 });
        const res = await adapter.fetchInterviews(
            { sourceId: '/company/interviews/NICE/NICE', displayName: 'NICE' },
            { maxPages: 2 }
        );

        expect(res.pagesFetched).toBe(2);
        expect(res.items).toHaveLength(20);
        expect(res.hasMorePages).toBe(true);
        expect(res.nextPage).toBe(3);

        // HTTP 500 on page 2 stops cleanly without throwing
        const adapter500 = createTheWorkerAdapter({
            waveDelayMs: 0,
            pageFetcher: jest.fn().mockImplementation(async (url) => {
                if (url.endsWith('/page/2')) return { status: 500, html: '' };
                return { status: 200, html: makeFullPage(1, [2]) };
            }),
        });
        const res500 = await adapter500.fetchInterviews({ sourceId: '/company/interviews/X/X', displayName: 'X' });
        expect(res500.items).toHaveLength(10);
        expect(res500.hasMorePages).toBe(false);
    });
});

describe('Interview Recon — Bilingual Relevance Scorer', () => {
    it('scores bilingual role + Hebrew-prefixed tech keywords strongly and separates unrelated roles', () => {
        const items = [
            {
                externalId: '1',
                role: 'מפתח C#',
                questions: 'שאלות על C# ושאלות 2sum מליטקוד ועבודה עם SQL',
                processDetails: 'ראיון טכני בזום',
                answers: [],
            },
            {
                externalId: '2',
                role: 'פיתוח',
                questions: 'שאלות על .NET Framework ו-OOP',
                processDetails: 'מבחן בזום',
                answers: [],
            },
            {
                externalId: '3',
                role: 'מתפעל',
                questions: 'ספר על עצמך ומבחני פסיפס',
                processDetails: 'שיחת HR',
                answers: [],
            },
        ];

        const { scoringContext, items: scored } = scoreReconItems(items, {
            roleTitle: 'C# Backend Developer',
            jobInfo: 'Looking for a strong C# and .NET engineer with SQL and LeetCode problem solving skills.',
        });

        expect(scoringContext.roleTitle).toBe('C# Backend Developer');
        expect(scoringContext.extractedKeywords).toEqual(expect.arrayContaining(['C#', '.NET', 'SQL', 'LeetCode']));

        expect(scored[0].relevance.tier).toBe('strong');
        expect(scored[0].relevance.score).toBeGreaterThanOrEqual(70);
        expect(scored[0].relevance.matchedInfoKeywords).toEqual(expect.arrayContaining(['C#', 'SQL', 'LeetCode']));

        expect(scored[1].relevance.score).toBeGreaterThan(scored[2].relevance.score);
        expect(scored[2].relevance.score).toBe(0);
        expect(scored[2].relevance.tier).toBe('none');
    });

    it('matches RTL-reversed Hebrew tech tokens (#C, NET.), ASP.NET -> .NET Framework, SQL, AI, and CRM', () => {
        const info = `Bachelor’s degree in Computer Science – Mandatory
Knowledge of SQL – Mandatory
Knowledge of C# or Java – Mandatory
Familiarity with AI tools – Mandatory
Familiarity with ASP.NET and Angular – Advantage
Familiarity with CRM systems – Advantage`;

        const items = [
            { externalId: 'a', role: 'מפתח', questions: 'בשפת #C', processDetails: '' },
            { externalId: 'b', role: 'פיתוח', questions: 'הסבר על .NET Framework', processDetails: '' },
            { externalId: 'c', role: "ג'וניור כמתכנת NET.", questions: 'שאלות כלליות', processDetails: '' },
            { externalId: 'd', role: 'מתכנת', questions: 'SQL , C#', processDetails: '' },
        ];

        const { scoringContext, items: scored } = scoreReconItems(items, {
            roleTitle: 'Junior Software Developer',
            jobInfo: info,
        });

        expect(scoringContext.extractedKeywords).toEqual(
            expect.arrayContaining(['C#', '.NET', 'ASP.NET', 'SQL', 'Java', 'Angular', 'AI', 'CRM'])
        );
        expect(scored[0].relevance.matchedInfoKeywords).toContain('C#');
        expect(scored[1].relevance.matchedInfoKeywords).toEqual(expect.arrayContaining(['.NET', 'ASP.NET']));
        expect(scored[2].relevance.matchedInfoKeywords).toEqual(expect.arrayContaining(['.NET', 'ASP.NET']));
        expect(scored[3].relevance.matchedInfoKeywords).toEqual(expect.arrayContaining(['C#', 'SQL']));
    });

    it('returns null relevance when no role or job info is provided', () => {
        const { scoringContext, items } = scoreReconItems([{ externalId: '1', role: 'Dev', questions: 'Hi' }], {});
        expect(scoringContext).toBeNull();
        expect(items[0].relevance).toBeNull();
    });
});
