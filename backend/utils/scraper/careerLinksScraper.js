'use strict';

const axios = require('axios');
const { validateSafeHttpUrl } = require('./urlSecurity');
const { scheduleJinaRequest, buildJinaHeaders } = require('./jinaClient');

/**
 * Scrape a career/jobs page and extract job listing links.
 * Strategy: Jina AI Reader (markdown mode) as primary, static HTML regex as fallback.
 * Returns structured diagnostics (`error`, `jinaRateLimited`) so callers can apply
 * backoff / auto-pause policies without silently swallowing broken or blocked sites.
 */
const scrapeCareerLinks = async (url, { skipJina = false } = {}) => {
    const { classifyFetchError, looksLikeBotOrLoginWall } = require('../sourceHealth.util');

    let cleanUrl;
    let parsedUrl;
    try {
        cleanUrl = validateSafeHttpUrl(url);
        parsedUrl = new URL(cleanUrl);
    } catch (urlErr) {
        const classified = classifyFetchError(urlErr, { sourceType: 'site' });
        return {
            links: [],
            totalFound: 0,
            filtered: 0,
            source: '',
            error: classified,
            jinaRateLimited: false,
        };
    }

    let links = [];
    let source = '';
    let jinaError = null;
    let staticError = null;
    let jinaRateLimited = false;
    let hadCleanHttp200 = false;

    // ── Primary: Jina AI Reader (markdown text mode) ─────────────
    if (!skipJina) {
        try {
            const jinaUrl = `https://r.jina.ai/${cleanUrl}`;
            const jinaRes = await scheduleJinaRequest(
                () =>
                    axios.get(jinaUrl, {
                        headers: buildJinaHeaders({ 'X-Gather-All-Links': 'true' }),
                        timeout: 30000,
                    }),
                { priority: 'normal' }
            );

            if (jinaRes.status === 200) {
                const markdown = typeof jinaRes.data === 'string' ? jinaRes.data : '';
                if (looksLikeBotOrLoginWall(markdown) && markdown.length < 8000) {
                    jinaError = classifyFetchError(new Error('Blocked by bot protection or login wall'), {
                        sourceType: 'site',
                        bodySnippet: markdown,
                    });
                } else {
                    hadCleanHttp200 = true;
                    const mdLinkRegex = /(!?)\[([^\]]+)\]\(([^)]+)\)/g;
                    let match;
                    while ((match = mdLinkRegex.exec(markdown)) !== null) {
                        if (match[1] === '!') continue;

                        const text = match[2]
                            .replace(/[*_`~#]+/g, ' ')
                            .replace(/\s*(Read More|Apply Now|Apply|View Details|Learn More|Details)\b/gi, '')
                            .replace(/\s+/g, ' ')
                            .trim();
                        const href = match[3].trim();

                        let absoluteUrl = href;
                        if (href.startsWith('/')) {
                            absoluteUrl = parsedUrl.origin + href;
                        } else if (!href.startsWith('http')) {
                            absoluteUrl = parsedUrl.origin + '/' + href;
                        }

                        if (text && absoluteUrl.startsWith('http')) {
                            links.push({ title: text, url: absoluteUrl });
                        }
                    }
                    source = 'jina';
                }
            }
        } catch (err) {
            const status = Number(err?.response?.status || 0);
            if (status === 429 || (status >= 500 && status <= 599)) {
                jinaRateLimited = true;
            }
            jinaError = classifyFetchError(err, { sourceType: 'site' });
        }
    }

    // ── Fallback: Static HTML fetch + regex ──────────────────────
    if (links.length === 0) {
        try {
            const htmlRes = await axios.get(cleanUrl, {
                headers: { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36' },
                timeout: 20000,
                maxRedirects: 5,
                maxContentLength: 5 * 1024 * 1024,
            });
            if (htmlRes.status === 200) {
                const html = typeof htmlRes.data === 'string' ? htmlRes.data : '';
                if (looksLikeBotOrLoginWall(html) && html.length < 15000) {
                    staticError = classifyFetchError(new Error('Blocked by bot protection or login wall'), {
                        sourceType: 'site',
                        bodySnippet: html,
                    });
                } else {
                    hadCleanHttp200 = true;
                    const aTagRegex = /<a\s+[^>]*href=["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi;
                    let m;
                    while ((m = aTagRegex.exec(html)) !== null) {
                        let href = m[1].trim();
                        const text = m[2].replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim();
                        if (href.startsWith('/')) {
                            href = parsedUrl.origin + href;
                        } else if (!href.startsWith('http')) {
                            href = parsedUrl.origin + '/' + href;
                        }
                        if (text && href.startsWith('http')) {
                            links.push({ title: text, url: href });
                        }
                    }
                    source = 'static';
                }
            }
        } catch (err) {
            staticError = classifyFetchError(err, { sourceType: 'site' });
        }
    }

    // ── Filter & deduplicate ─────────────────────────────────────
    const totalFound = links.length;

    const jobPatterns = ['/job/', '/jobs/', '/position', '/career', '/apply',
        '/opening', '/vacancy', '/role/', '/roles/',
        'greenhouse.io', 'lever.co', 'comeet.com', 'workday.com',
        'ashbyhq.com', 'bamboohr.com', 'smartrecruiters.com',
        'myworkday', 'icims.com', 'breezy.hr'];

    const noisePatterns = ['linkedin.com', 'twitter.com', 'facebook.com',
        'instagram.com', 'youtube.com', 'github.com',
        'mailto:', 'tel:', 'javascript:', '#',
        '/privacy', '/terms', '/cookie', '/about-us',
        '/contact', '/blog/', '/news/'];

    const filtered = links.filter(l => {
        const lowerUrl = l.url.toLowerCase();
        const lowerTitle = l.title.toLowerCase();

        if (noisePatterns.some(p => lowerUrl.includes(p))) return false;
        if (l.title.length < 3) return false;
        if (['home', 'about', 'contact', 'blog', 'news', 'login', 'signup', 'sign up'].includes(lowerTitle)) return false;

        if (jobPatterns.some(p => lowerUrl.includes(p))) return true;

        const jobTitleWords = ['engineer', 'developer', 'manager', 'designer', 'analyst',
            'specialist', 'coordinator', 'architect', 'lead', 'director',
            'consultant', 'advisor', 'associate', 'intern', 'scientist',
            'administrator', 'officer', 'executive', 'representative', 'accountant'];
        if (jobTitleWords.some(w => lowerTitle.includes(w))) return true;

        return false;
    });

    const seen = new Set();
    const deduplicated = filtered.filter(l => {
        const cleanForDedupe = l.url.split('?')[0].split('#')[0];
        if (seen.has(cleanForDedupe)) return false;
        seen.add(cleanForDedupe);
        return true;
    });

    deduplicated.forEach(l => {
        l.title = l.title.replace(/\s+/g, ' ').trim();
    });

    const resolvedError =
        deduplicated.length > 0 || hadCleanHttp200
            ? null
            : (staticError || jinaError || null);

    return {
        links: deduplicated,
        totalFound,
        filtered: deduplicated.length,
        source,
        error: resolvedError,
        jinaRateLimited,
    };
};

module.exports = {
    scrapeCareerLinks,
};
