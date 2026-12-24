'use strict';

const {
    RSS_EMPTY_SLOW_POLL_THRESHOLD,
    classifyFetchError,
    evaluateSourceHealth,
    isSourceDue,
    buildHealthResetPatch,
} = require('../../utils/sourceHealth.util');

describe('sourceHealth.util', () => {
    const fixedNow = new Date('2026-12-24T12:00:00.000Z');

    describe('classifyFetchError', () => {
        it('classifies SSRF / invalid URLs as invalid_url', () => {
            const res = classifyFetchError(new Error('Local or private network URLs cannot be fetched.'), { sourceType: 'rss' });
            expect(res.category).toBe('invalid_url');
            expect(res.status).toBe('invalid');
            expect(res.retryable).toBe(false);
        });

        it('classifies HTTP 404/410 and ENOTFOUND as not_found', () => {
            expect(classifyFetchError({ response: { status: 404 } }, { sourceType: 'rss' }).category).toBe('not_found');
            expect(classifyFetchError({ response: { status: 410 } }, { sourceType: 'site' }).category).toBe('not_found');
            expect(classifyFetchError({ code: 'ENOTFOUND', message: 'getaddrinfo ENOTFOUND dead.local' }, { sourceType: 'rss' }).category).toBe('not_found');
        });

        it('classifies HTTP 401/403/451 and Cloudflare challenge snippets as blocked', () => {
            expect(classifyFetchError({ response: { status: 403 } }, { sourceType: 'site' }).category).toBe('blocked');
            expect(
                classifyFetchError(new Error('Challenge'), {
                    sourceType: 'rss',
                    statusCode: 200,
                    contentType: 'text/html',
                    bodySnippet: '<html><title>Just a moment...</title>Checking your browser</html>',
                }).category
            ).toBe('blocked');
        });

        it('classifies HTML pages and XML parse failures on RSS as invalid_feed', () => {
            expect(
                classifyFetchError(new Error('Not XML'), {
                    sourceType: 'rss',
                    statusCode: 200,
                    contentType: 'text/html; charset=utf-8',
                    bodySnippet: '<html><body>Welcome to our careers page</body></html>',
                }).category
            ).toBe('invalid_feed');

            expect(
                classifyFetchError(new Error('Feed not recognized as RSS 1 or 2.'), { sourceType: 'rss' }).category
            ).toBe('invalid_feed');
        });

        it('classifies SSL, 429, 5xx, timeout, redirect loop, and >5MB errors accurately', () => {
            expect(classifyFetchError({ code: 'CERT_HAS_EXPIRED', message: 'cert expired' }, { sourceType: 'site' }).category).toBe('ssl_error');
            expect(classifyFetchError({ response: { status: 429 } }, { sourceType: 'site' }).category).toBe('rate_limited');
            expect(classifyFetchError({ response: { status: 503 } }, { sourceType: 'rss' }).category).toBe('transient');
            expect(classifyFetchError({ code: 'ETIMEDOUT', message: 'timeout' }, { sourceType: 'rss' }).category).toBe('transient');
            expect(classifyFetchError({ code: 'ERR_FR_TOO_MANY_REDIRECTS', message: 'Max redirects exceeded' }, { sourceType: 'rss' }).category).toBe('transient');
            expect(classifyFetchError({ message: 'maxContentLength size of 5242880 exceeded' }, { sourceType: 'rss' }).category).toBe('transient');
        });
    });

    describe('evaluateSourceHealth', () => {
        it('resets all counters on ok outcome (even when 0 jobs matched keywords)', () => {
            const { patch, autoPaused } = evaluateSourceHealth(
                { consecutive_failures: 2, consecutive_empty_polls: 15, last_error: 'prev err' },
                { kind: 'ok', itemCount: 7 },
                { sourceType: 'rss', now: fixedNow }
            );
            expect(autoPaused).toBe(false);
            expect(patch).toMatchObject({
                last_status: 'ok',
                last_item_count: 7,
                last_error: null,
                consecutive_failures: 0,
                consecutive_empty_polls: 0,
                next_retry_at: null,
            });
        });

        it('immediately auto-disables invalid_url on 1st failure', () => {
            const { patch, autoPaused } = evaluateSourceHealth(
                { consecutive_failures: 0 },
                { kind: 'error', category: 'invalid_url', message: 'Bad URL' },
                { sourceType: 'rss', now: fixedNow }
            );
            expect(autoPaused).toBe(true);
            expect(patch.enabled).toBe(false);
            expect(patch.last_status).toBe('invalid');
            expect(patch.next_retry_at).toBeNull();
        });

        it('backs off on 1st 404/invalid_feed and auto-disables on 2nd consecutive failure', () => {
            const first = evaluateSourceHealth(
                { consecutive_failures: 0 },
                { kind: 'error', category: 'not_found', message: 'HTTP 404' },
                { sourceType: 'rss', now: fixedNow }
            );
            expect(first.autoPaused).toBe(false);
            expect(first.patch.enabled).toBeUndefined();
            expect(first.patch.consecutive_failures).toBe(1);
            expect(first.patch.next_retry_at).toBe('2026-12-24T18:00:00.000Z');

            const second = evaluateSourceHealth(
                { consecutive_failures: 1 },
                { kind: 'error', category: 'not_found', message: 'HTTP 404' },
                { sourceType: 'rss', now: fixedNow }
            );
            expect(second.autoPaused).toBe(true);
            expect(second.patch.enabled).toBe(false);
            expect(second.patch.consecutive_failures).toBe(2);
        });

        it('backs off blocked / unsupported Auto Search sites and auto-disables on 3rd failure', () => {
            const r1 = evaluateSourceHealth({ consecutive_failures: 0 }, { kind: 'unsupported' }, { sourceType: 'site', now: fixedNow });
            expect(r1.autoPaused).toBe(false);
            expect(r1.patch.next_retry_at).toBe('2026-12-25T12:00:00.000Z');

            const r3 = evaluateSourceHealth({ consecutive_failures: 2 }, { kind: 'unsupported' }, { sourceType: 'site', now: fixedNow });
            expect(r3.autoPaused).toBe(true);
            expect(r3.patch.enabled).toBe(false);
            expect(r3.patch.last_status).toBe('unsupported');
        });

        it('throttles chronically empty RSS feeds to 6h slow-poll at >=12 empty polls without disabling', () => {
            const under = evaluateSourceHealth(
                { consecutive_empty_polls: RSS_EMPTY_SLOW_POLL_THRESHOLD - 2 },
                { kind: 'empty' },
                { sourceType: 'rss', now: fixedNow }
            );
            expect(under.autoPaused).toBe(false);
            expect(under.patch.next_retry_at).toBeNull();
            expect(under.patch.consecutive_empty_polls).toBe(RSS_EMPTY_SLOW_POLL_THRESHOLD - 1);

            const atThreshold = evaluateSourceHealth(
                { consecutive_empty_polls: RSS_EMPTY_SLOW_POLL_THRESHOLD - 1 },
                { kind: 'empty' },
                { sourceType: 'rss', now: fixedNow }
            );
            expect(atThreshold.autoPaused).toBe(false);
            expect(atThreshold.patch.enabled).toBeUndefined();
            expect(atThreshold.patch.next_retry_at).toBe('2026-12-24T18:00:00.000Z');
        });

        it('auto-disables transient RSS errors only on 5th failure (and site on 4th)', () => {
            expect(evaluateSourceHealth({ consecutive_failures: 3 }, { kind: 'error', category: 'transient', message: '503' }, { sourceType: 'rss', now: fixedNow }).autoPaused).toBe(false);
            expect(evaluateSourceHealth({ consecutive_failures: 4 }, { kind: 'error', category: 'transient', message: '503' }, { sourceType: 'rss', now: fixedNow }).autoPaused).toBe(true);
            expect(evaluateSourceHealth({ consecutive_failures: 3 }, { kind: 'error', category: 'transient', message: '503' }, { sourceType: 'site', now: fixedNow }).autoPaused).toBe(true);
        });
    });

    describe('isSourceDue & buildHealthResetPatch', () => {
        it('respects enabled flag and next_retry_at window', () => {
            expect(isSourceDue({ enabled: false }, fixedNow)).toBe(false);
            expect(isSourceDue({ enabled: true, next_retry_at: null }, fixedNow)).toBe(true);
            expect(isSourceDue({ enabled: true, next_retry_at: '2026-12-24T13:00:00.000Z' }, fixedNow)).toBe(false);
            expect(isSourceDue({ enabled: true, next_retry_at: '2026-12-24T11:00:00.000Z' }, fixedNow)).toBe(true);
        });

        it('builds clean reset patches for rss and site', () => {
            expect(buildHealthResetPatch('rss')).toEqual({
                last_status: null,
                last_error: null,
                consecutive_failures: 0,
                consecutive_empty_polls: 0,
                next_retry_at: null,
            });
            expect(buildHealthResetPatch('site')).toEqual({
                last_status: null,
                last_error: null,
                consecutive_failures: 0,
                next_retry_at: null,
            });
        });
    });
});
