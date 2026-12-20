const axios = require('axios');
const AppError = require('./AppError');
const { normalizeMultilineText } = require('./textNormalizer');

const BROWSER_USER_AGENT =
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/122.0.0.0 Safari/537.36';

const PRIVATE_HOST_PATTERNS = [
    /^localhost$/i,
    /^127\./,
    /^10\./,
    /^192\.168\./,
    /^169\.254\./,
    /^0\.0\.0\.0$/,
    /^172\.(1[6-9]|2\d|3[0-1])\./,
    /^\[?::1\]?$/,
    /^\[?fc/i,
    /^\[?fd/i,
    /^\[?fe80/i,
    /\.local$/i,
    /\.internal$/i,
];

const validateSafeHttpUrl = (rawUrl) => {
    if (!rawUrl || typeof rawUrl !== 'string') {
        throw new AppError('Please provide a valid job URL.', 400);
    }

    let parsed;
    try {
        parsed = new URL(rawUrl.trim());
    } catch {
        throw new AppError('Invalid URL format. Include http:// or https://.', 400);
    }

    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
        throw new AppError('Only http:// and https:// URLs are supported.', 400);
    }

    const host = parsed.hostname.toLowerCase();
    if (!host || PRIVATE_HOST_PATTERNS.some((re) => re.test(host))) {
        throw new AppError('Local or private network URLs cannot be fetched.', 400);
    }

    return parsed.origin + parsed.pathname + parsed.search;
};

const decodeHtmlEntities = (text = '') =>
    String(text)
        .replace(/&nbsp;/gi, ' ')
        .replace(/&amp;/gi, '&')
        .replace(/&lt;/gi, '<')
        .replace(/&gt;/gi, '>')
        .replace(/&quot;/gi, '"')
        .replace(/&#39;|&apos;/gi, "'")
        .replace(/&#(\d+);/g, (_, num) => String.fromCharCode(Number(num)))
        .replace(/&#x([0-9a-f]+);/gi, (_, hex) => String.fromCharCode(parseInt(hex, 16)));

const htmlToReadableText = (html = '') => {
    if (!html) return '';
    return decodeHtmlEntities(
        String(html)
            .replace(/<script[\s\S]*?<\/script>/gi, ' ')
            .replace(/<style[\s\S]*?<\/style>/gi, ' ')
            .replace(/<noscript[\s\S]*?<\/noscript>/gi, ' ')
            .replace(/<svg[\s\S]*?<\/svg>/gi, ' ')
            .replace(/<nav[\s\S]*?<\/nav>/gi, ' ')
            .replace(/<footer[\s\S]*?<\/footer>/gi, ' ')
            .replace(/<header[\s\S]*?<\/header>/gi, ' ')
            .replace(/<li[^>]*>/gi, '\n- ')
            .replace(/<br\s*\/?>/gi, '\n')
            .replace(/<\/(p|div|h[1-6]|section|article|tr|ul|ol)>/gi, '\n\n')
            .replace(/<[^>]+>/g, ' ')
    )
        .replace(/[ \t]+/g, ' ')
        .replace(/\n[ \t]+/g, '\n')
        .replace(/\n{3,}/g, '\n\n')
        .trim();
};

const cleanJinaMarkdown = (markdown = '') => {
    if (!markdown) return '';
    let text = String(markdown)
        .replace(/\r\n/g, '\n')
        // Remove Jina metadata preamble if plain markdown mode was returned
        .replace(/^Title:.*\n/i, '')
        .replace(/^URL Source:.*\n/i, '')
        .replace(/^Markdown Content:\s*\n/i, '')
        // Strip markdown image embeds ![alt](url)
        .replace(/!\[[^\]]*\]\([^)]*\)/g, '')
        // Strip empty markdown links [](url) (nav logos, social icons)
        .replace(/\[\s*\]\([^)]*\)/g, '')
        // Keep link label text, drop long tracking URLs
        .replace(/\[([^\]]{1,120})\]\((https?:\/\/[^)]+)\)/g, '$1');

    // Drop bullets that are now empty (e.g. social share link lists) and trivial nav tokens
    let lines = text
        .split('\n')
        .map((line) => line.replace(/[ \t]+/g, ' ').trimEnd())
        .filter((line) => {
            const t = line.trim();
            if (/^[-*•]\s*$/.test(t)) return false;
            if (/^(?:<\s*back|share\s+(?:this\s+)?(?:position|job)|accessibility\s+mode)$/i.test(t)) return false;
            return true;
        });

    // If there's an H1 job title near the top, strip pre-title site navigation links
    const firstH1Index = lines.findIndex((l) => /^#\s+\S/.test(l.trim()));
    if (firstH1Index > 0 && firstH1Index <= 40) {
        const preText = lines.slice(0, firstH1Index).join(' ');
        // Only strip preamble if it's short nav menu boilerplate (< 600 chars)
        if (preText.length < 600) {
            lines = lines.slice(firstH1Index);
        }
    }

    // Trim trailing application forms & site footers once sufficient job content has been collected
    const FOOTER_OR_FORM_PATTERNS = [
        /^#{1,4}\s*apply\s+(?:here|now|for\s+this\s+(?:job|position|role))\b/i,
        /^#{1,4}\s*(?:cheers!|oops\.\.\.|similar\s+jobs|related\s+jobs)\b/i,
        /^(?:©|copyright)\s*20\d{2}\b/i,
        /^privacy\s+notice.*cookie/i,
        /^follow\s+us\s*$/i,
    ];

    let keptChars = 0;
    const trimmedLines = [];
    for (const line of lines) {
        const t = line.trim();
        if (keptChars >= 300 && FOOTER_OR_FORM_PATTERNS.some((re) => re.test(t))) {
            break;
        }
        trimmedLines.push(line);
        keptChars += t.length;
    }

    return trimmedLines
        .join('\n')
        .replace(/\n{3,}/g, '\n\n')
        .trim();
};

const isAuthWallOrBlocked = (text = '') => {
    const sample = String(text || '').slice(0, 1500).toLowerCase();
    if (!sample) return true;
    const blockSignals = [
        'sign in to view',
        'join now to see',
        'authwall',
        'security verification',
        'verify you are human',
        'checking if the site connection is secure',
        'attention required! | cloudflare',
        'enable javascript and cookies to continue',
    ];
    return blockSignals.some((sig) => sample.includes(sig)) && sample.length < 1800;
};

const extractLocationFromJsonLd = (jobLocation) => {
    const loc = Array.isArray(jobLocation) ? jobLocation[0] : jobLocation;
    if (!loc) return '';
    if (typeof loc === 'string') return loc.trim();
    const addr = loc.address;
    if (typeof addr === 'string') return addr.trim();
    if (addr && typeof addr === 'object') {
        return [addr.addressLocality, addr.addressRegion, addr.addressCountry]
            .filter((part) => typeof part === 'string' && part.trim())
            .join(', ');
    }
    return typeof loc.name === 'string' ? loc.name.trim() : '';
};

const findJobPostingNode = (node) => {
    if (!node) return null;
    if (Array.isArray(node)) {
        for (const item of node) {
            const found = findJobPostingNode(item);
            if (found) return found;
        }
        return null;
    }
    if (typeof node !== 'object') return null;
    const type = node['@type'];
    const isJobPosting =
        type === 'JobPosting' || (Array.isArray(type) && type.includes('JobPosting'));
    if (isJobPosting) return node;
    if (node['@graph']) return findJobPostingNode(node['@graph']);
    return null;
};

const extractJobPostingJsonLd = (html = '') => {
    const scriptRegex = /<script[^>]*type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi;
    let match;
    while ((match = scriptRegex.exec(html)) !== null) {
        try {
            const parsed = JSON.parse(match[1].trim());
            const posting = findJobPostingNode(parsed);
            if (posting) {
                const company =
                    typeof posting.hiringOrganization === 'string'
                        ? posting.hiringOrganization
                        : posting.hiringOrganization?.name || '';
                const roleTitle = typeof posting.title === 'string' ? posting.title.trim() : '';
                const location = extractLocationFromJsonLd(posting.jobLocation);
                const description = posting.description
                    ? htmlToReadableText(posting.description)
                    : '';
                return {
                    roleTitle: decodeHtmlEntities(roleTitle),
                    company: decodeHtmlEntities(company),
                    location: decodeHtmlEntities(location),
                    description,
                };
            }
        } catch {
            // Ignore malformed JSON-LD blocks
        }
    }
    return null;
};

const extractHtmlTitle = (html = '') => {
    const ogTitle = html.match(/<meta[^>]+property=["']og:title["'][^>]+content=["']([^"']+)["']/i);
    if (ogTitle?.[1]) return decodeHtmlEntities(ogTitle[1]).trim();
    const titleTag = html.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
    return titleTag?.[1] ? decodeHtmlEntities(titleTag[1]).replace(/\s+/g, ' ').trim() : '';
};

const parseRoleAndCompanyFromTitle = (pageTitle = '') => {
    if (!pageTitle) return { roleTitle: '', company: '' };
    const cleaned = pageTitle
        .replace(/\s*\|\s*(LinkedIn|Glassdoor|Indeed|Greenhouse|Lever|Workday|Comeet|Ashby).*$/i, '')
        .trim();

    // e.g. "Fullstack Developer at Gini-Apps" or "Fullstack Developer - Gini-Apps"
    const atMatch = cleaned.match(/^(.+?)\s+(?:at|@)\s+(.+?)(?:\s+in\s+.+)?$/i);
    if (atMatch) {
        return { roleTitle: atMatch[1].trim(), company: atMatch[2].trim() };
    }
    const dashParts = cleaned.split(/\s+[–—\-|]\s+/).map((p) => p.trim()).filter(Boolean);
    if (dashParts.length >= 2) {
        return { roleTitle: dashParts[0], company: dashParts[1] };
    }
    return { roleTitle: cleaned, company: '' };
};

/**
 * Scrape a single job posting page and return structured metadata + clean description text.
 * Strategy: Jina AI Reader primary + static HTML (JSON-LD JobPosting + cleaned body) fallback.
 */
const scrapeJobPage = async (rawUrl) => {
    const cleanUrl = validateSafeHttpUrl(rawUrl);

    let jinaContent = '';
    let jinaTitle = '';
    let jinaBlocked = false;

    // ── Primary: Jina AI Reader ──────────────────────────────────
    try {
        const jinaUrl = `https://r.jina.ai/${cleanUrl}`;
        const jinaRes = await axios.get(jinaUrl, {
            headers: {
                Accept: 'application/json',
                'X-Return-Format': 'markdown',
            },
            timeout: 25000,
        });

        if (jinaRes.status === 200 && jinaRes.data) {
            if (typeof jinaRes.data === 'object' && jinaRes.data.data) {
                jinaTitle = String(jinaRes.data.data.title || '').trim();
                jinaContent = cleanJinaMarkdown(jinaRes.data.data.content || '');
            } else if (typeof jinaRes.data === 'string') {
                const titleLine = jinaRes.data.match(/^Title:\s*(.+)$/im);
                jinaTitle = titleLine ? titleLine[1].trim() : '';
                jinaContent = cleanJinaMarkdown(jinaRes.data);
            }
            jinaBlocked = isAuthWallOrBlocked(jinaContent);
        }
    } catch {
        // Fall through to direct HTML fetch
    }

    // ── Fallback / JSON-LD metadata enrichment: Static HTML ──────
    let htmlJsonLd = null;
    let htmlText = '';
    let htmlTitle = '';

    const needsStaticFetch = !jinaContent || jinaContent.length < 150 || jinaBlocked;
    if (needsStaticFetch) {
        try {
            const htmlRes = await axios.get(cleanUrl, {
                headers: { 'User-Agent': BROWSER_USER_AGENT },
                timeout: 15000,
                maxContentLength: 2 * 1024 * 1024,
            });
            if (htmlRes.status === 200 && typeof htmlRes.data === 'string') {
                htmlTitle = extractHtmlTitle(htmlRes.data);
                htmlJsonLd = extractJobPostingJsonLd(htmlRes.data);
                htmlText = htmlToReadableText(htmlRes.data);
            }
        } catch {
            // Static fallback also failed
        }
    }

    const MAX_DESC_LEN = 15000;

    if (htmlJsonLd && htmlJsonLd.description && htmlJsonLd.description.length >= 80) {
        return {
            source: 'jsonld',
            job: {
                roleTitle: htmlJsonLd.roleTitle || parseRoleAndCompanyFromTitle(htmlTitle).roleTitle,
                company: htmlJsonLd.company || parseRoleAndCompanyFromTitle(htmlTitle).company,
                location: htmlJsonLd.location || '',
                jobLink: cleanUrl,
                description: normalizeMultilineText(htmlJsonLd.description).slice(0, MAX_DESC_LEN),
            },
            warning: null,
        };
    }

    if (jinaContent && jinaContent.length >= 150 && !jinaBlocked) {
        const parsedTitle = parseRoleAndCompanyFromTitle(jinaTitle);
        return {
            source: 'jina',
            job: {
                roleTitle: parsedTitle.roleTitle,
                company: parsedTitle.company,
                location: '',
                jobLink: cleanUrl,
                description: normalizeMultilineText(jinaContent).slice(0, MAX_DESC_LEN),
            },
            warning: null,
        };
    }

    if (htmlText && htmlText.length >= 150 && !isAuthWallOrBlocked(htmlText)) {
        const parsedTitle = parseRoleAndCompanyFromTitle(htmlTitle);
        return {
            source: 'html',
            job: {
                roleTitle: htmlJsonLd?.roleTitle || parsedTitle.roleTitle,
                company: htmlJsonLd?.company || parsedTitle.company,
                location: htmlJsonLd?.location || '',
                jobLink: cleanUrl,
                description: normalizeMultilineText(htmlText).slice(0, MAX_DESC_LEN),
            },
            warning: null,
        };
    }

    if (jinaBlocked || isAuthWallOrBlocked(htmlText)) {
        throw new AppError(
            'This job page requires login or blocked automated scraping (common on LinkedIn). Please paste the job description or JSON directly.',
            422
        );
    }

    throw new AppError(
        'Could not extract job description from this URL. Please paste the job description or JSON directly.',
        422
    );
};

/**
 * Scrape a career/jobs page and extract job listing links.
 * Strategy: Jina AI Reader (markdown mode) as primary, static HTML regex as fallback.
 */
const scrapeCareerLinks = async (url) => {
    // Normalise the URL
    const parsedUrl = new URL(url);
    const cleanUrl = parsedUrl.origin + parsedUrl.pathname + parsedUrl.search;

    let links = [];
    let source = '';

    // ── Primary: Jina AI Reader (markdown text mode) ─────────────
    try {
        const jinaUrl = `https://r.jina.ai/${cleanUrl}`;
        const jinaRes = await axios.get(jinaUrl, {
            headers: { 'X-Gather-All-Links': 'true' },
            timeout: 30000
        });

        if (jinaRes.status === 200) {
            const markdown = jinaRes.data;
            const mdLinkRegex = /(!?)\[([^\]]+)\]\(([^)]+)\)/g;
            let match;
            while ((match = mdLinkRegex.exec(markdown)) !== null) {
                // Ignore markdown image embeds ![alt](src)
                if (match[1] === '!') continue;

                const text = match[2]
                    .replace(/[*_`~#]+/g, ' ')
                    .replace(/\s*(Read More|Apply Now|Apply|View Details|Learn More|Details)\b/gi, '')
                    .replace(/\s+/g, ' ')
                    .trim();
                const href = match[3].trim();
                
                // Construct absolute URL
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
    } catch (e) {
        // Jina failed — fall through to static fallback
    }

    // ── Fallback: Static HTML fetch + regex ──────────────────────
    if (links.length === 0) {
        try {
            const htmlRes = await axios.get(cleanUrl, {
                headers: { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36' },
                timeout: 20000
            });
            if (htmlRes.status === 200) {
                const html = htmlRes.data;
                const aTagRegex = /<a\s+[^>]*href=["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi;
                let m;
                while ((m = aTagRegex.exec(html)) !== null) {
                    let href = m[1].trim();
                    const text = m[2].replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim();
                    // Resolve relative URLs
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
        } catch (e) {
            // Both strategies failed
        }
    }

    // ── Filter & deduplicate ─────────────────────────────────────
    const totalFound = links.length;

    // Job-related URL patterns
    const jobPatterns = ['/job/', '/jobs/', '/position', '/career', '/apply',
        '/opening', '/vacancy', '/role/', '/roles/',
        'greenhouse.io', 'lever.co', 'comeet.com', 'workday.com',
        'ashbyhq.com', 'bamboohr.com', 'smartrecruiters.com',
        'myworkday', 'icims.com', 'breezy.hr'];

    // Navigation / noise patterns to exclude
    const noisePatterns = ['linkedin.com', 'twitter.com', 'facebook.com',
        'instagram.com', 'youtube.com', 'github.com',
        'mailto:', 'tel:', 'javascript:', '#',
        '/privacy', '/terms', '/cookie', '/about-us',
        '/contact', '/blog/', '/news/'];

    const filtered = links.filter(l => {
        const lowerUrl = l.url.toLowerCase();
        const lowerTitle = l.title.toLowerCase();

        // Exclude noise
        if (noisePatterns.some(p => lowerUrl.includes(p))) return false;
        // Exclude empty / very short titles
        if (l.title.length < 3) return false;
        // Exclude generic nav links
        if (['home', 'about', 'contact', 'blog', 'news', 'login', 'signup', 'sign up'].includes(lowerTitle)) return false;

        // Include if URL matches job patterns
        if (jobPatterns.some(p => lowerUrl.includes(p))) return true;

        // If no pattern matched, include links whose titles look like job postings
        // (contains words like engineer, manager, designer, analyst, etc.)
        const jobTitleWords = ['engineer', 'developer', 'manager', 'designer', 'analyst',
            'specialist', 'coordinator', 'architect', 'lead', 'director',
            'consultant', 'advisor', 'associate', 'intern', 'scientist',
            'administrator', 'officer', 'executive', 'representative', 'accountant'];
        if (jobTitleWords.some(w => lowerTitle.includes(w))) return true;

        return false;
    });

    // Deduplicate by URL (stripping tracking params and hashes)
    const seen = new Set();
    const deduplicated = filtered.filter(l => {
        const cleanForDedupe = l.url.split('?')[0].split('#')[0];
        if (seen.has(cleanForDedupe)) return false;
        seen.add(cleanForDedupe);
        return true;
    });

    // Clean up titles — remove excessive whitespace
    deduplicated.forEach(l => {
        l.title = l.title.replace(/\s+/g, ' ').trim();
    });

    return {
        links: deduplicated,
        totalFound,
        filtered: deduplicated.length,
        source
    };
};

module.exports = { scrapeCareerLinks, scrapeJobPage, validateSafeHttpUrl };
