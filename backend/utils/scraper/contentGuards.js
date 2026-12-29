'use strict';

const { normalizeMultilineText } = require('../textNormalizer');

const BLOCKED_TITLE_PATTERNS = [
    /\brobot\s+challenge\b/i,
    /\b(?:human|bot|security)\s+(?:verification|check|challenge)\b/i,
    /\bjust\s+a\s+moment\b/i,
    /\battention\s+required\b/i,
    /\baccess\s+denied\b/i,
    /\bpardon\s+our\s+interruption\b/i,
    /\bchecking\s+(?:your\s+browser|the\s+site\s+connection|if\s+the\s+site\s+connection)\b/i,
    /\b(?:403\s+forbidden|404\s+not\s+found|page\s+not\s+found|error\s+40[34])\b/i,
    /\b(?:are\s+you\s+a\s+robot|verify\s+you\s+are\s+human|ddos\s+protection|captcha)\b/i,
    /^(?:sign\s+in|log\s+in|login|blocked|forbidden|unavailable)\b/i,
];

const BLOCKED_BODY_SIGNALS = [
    'sign in to view',
    'join now to see',
    'authwall',
    'log in to continue',
    'security verification',
    'verify you are human',
    'confirm you are not a robot',
    'robot challenge',
    'checking the site connection security',
    'checking if the site connection is secure',
    'checking your browser',
    'requires cookies to be enabled',
    'enable javascript and cookies',
    'please enable cookies',
    'cookies are disabled',
    'attention required! | cloudflare',
    'pardon our interruption',
    'access denied',
    'request blocked',
    'unusual traffic',
    '403 forbidden',
];

const EXPIRED_TITLE_PATTERNS = [
    /\b(?:custom\s+job\s+error|page\s+not\s+found|404\s+not\s+found|error\s+404|job\s+not\s+found|position\s+(?:closed|filled|not\s+found)|job\s+expired|no\s+longer\s+available)\b/i,
    /(?:לא\s+נמצא(?:ה)?|המשרה\s+(?:נסגרה|אינה\s+פעילה|לא\s+זמינה))/,
];

const EXPIRED_BODY_SIGNALS = [
    "the page you are looking for doesn't exist",
    'the page you are looking for does not exist',
    'the job you are looking for is no longer available',
    'this job is no longer available',
    'this position is no longer available',
    'this position is no longer open',
    'position has been filled',
    'job has expired',
    'no longer accepting applications',
    "sorry, we couldn't find that job",
    'sorry, this job is closed',
    '404 not found',
    'המשרה אינה פעילה',
    'המשרה נסגרה',
    'הדף שחיפשת לא נמצא',
    'לא נמצאה משרה',
];

const NON_COMPANY_TITLE_SEGMENT =
    /^(?:(?:careers?|jobs?|open\s+positions?|openings?|hiring|join\s+us|apply|junior|senior|mid[- ]?level|staff|lead|intern|student|full[- ]?time|part[- ]?time|hybrid|remote|on[- ]?site)$|(?:job\s*id|req\s*id)\b.*|רמה\s*[א-ת]['׳]?$|(?:משרה|מס['׳"]?\s*משרה|מספר\s*משרה)(?:[\s:#-]|$).*)/i;

const PLACEHOLDER_SITE_NAME =
    /^(?:(?:my\s+)?(?:framer|wix|webflow|squarespace|wordpress|carrd|notion|canva|shopify|ghost)\s+(?:site|website|page|blog|portfolio)|untitled(?:\s+(?:site|page|document))?|home(?:\s*page)?|welcome(?:\s+to\s+my\s+site)?|website)$/i;

const JOB_PROSE_SIGNAL_REGEX =
    /\b(?:responsibilities|requirements|qualifications|what you(?:'|’)ll do|what you bring|about the role|who you are|experience with|years of experience|b\.?sc\.?|computer science|software engineer|developer)\b|(?:תיאור\s+התפקיד|דרישות(?:\s+התפקיד)?|ניסיון\s+ב|פיתוח\s+תוכנה|תואר\s+במדעי|היקף\s+משרה)/i;

const GENERIC_NON_ROLE_TITLES = /^(?:(?:job\s+)?opportunit(?:y|ies)|careers?|jobs?|open\s+positions?|current\s+openings?|all\s+jobs?|home|search\s+jobs?|work\s+with\s+us|join\s+(?:us|our\s+team))$/i;

const COOKIE_BANNER_HEADING =
    /^(?:#{1,4}\s*)?(?:we\s+value\s+your\s+privacy|your\s+privacy\s+choices|your\s+privacy\.\s*your\s+choice\.|cookie\s+(?:preferences|consent|settings|policy|notice|banner)|this\s+website\s+uses\s+(?:cookies|information-collection\s+technologies)|notice\s+of\s+right\s+to\s+opt[- ]out|customi[sz]e\s+consent\s+preferences|manage\s+consent\s+preferences|privacy\s+preference\s+center|כל\s+העוגיות\s+על\s+השולחן)\b/i;

const COOKIE_LINE_NOISE =
    /^(?:we\s+use\s+cookies\b|.*uses\s+(?:cookies|information-collection\s+technologies)\b|by\s+clicking\s+["']?accept\b|by\s+continuing\s+to\s+browse\s+the\s+site,\s+you\s+consent\b|(?:customi[sz]e|reject\s+all|accept\s+all|decline\s+all|confirm\s+my\s+choices|allow\s+all|manage\s+preferences|cookies?\s+settings|save\s+(?:my\s+)?preferences|ok)(?:\s+(?:reject\s+all|accept\s+all|decline\s+all|cancel|apply|ok))*$|-\s*\[[x ]\]\s*(?:(?:necessary|essential|functional|performance|analytics|marketing|advertising|uncategori[sz]ed|checkbox\s+label)\b.*)?$|powered\s+by\s*$|אנחנו\s+משתמשים\s+בעוגיות|המשך\s+גלישה\s+באתר\s+יסמן\s+לנו|אישור$|סגירה$)/i;

const decodeHtmlEntities = (text = '') =>
    String(text)
        .replace(/\u00a0/g, ' ')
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

const stripEmbeddedCodeBlobs = (text = '') => {
    return String(text || '')
        // Strip large backticked JSON / SPA hydration blobs (e.g. Eightfold `{"themeOptions":...}`)
        .replace(/`\{\s*"[^`]{120,}`/g, '')
        // Strip fenced JSON/CSS/JS blocks if present
        .replace(/```(?:json|css|javascript|js|html)\s*[\s\S]*?```/gi, '');
};

const cleanMalformedBoldHeadings = (text = '') => {
    return String(text || '')
        // Strip leading standalone "**Description**" glued onto another heading
        .replace(/^\s*\*\*Description\*\*\s*(?=\*\*)/i, '')
        // Convert 3+ asterisk wrapped headings like "****What to Expect - The Role****" or "****Requirements:****" into clean bold headings
        .replace(/\*{3,}([^*\n]{2,140}?)\*{3,}/g, '\n\n**$1**\n')
        // Separate bold heading glued directly to next sentence (e.g. "**Compensation And Benefits**Along with...")
        .replace(/\*\*([^*\n]{2,100}?)\*\*(?=[A-Z\u0590-\u05FF])/g, '**$1**\n');
};

const stripInlineCookieBanners = (lines = []) => {
    const out = [];
    let inCookieBlock = false;
    let cookieBlockLines = 0;

    for (let i = 0; i < lines.length; i++) {
        const t = lines[i].trim();
        if (!t) {
            if (!inCookieBlock) out.push(lines[i]);
            continue;
        }

        if (!inCookieBlock && COOKIE_BANNER_HEADING.test(t)) {
            inCookieBlock = true;
            cookieBlockLines = 0;
            continue;
        }

        if (inCookieBlock) {
            cookieBlockLines += 1;
            if (/^top\s+of\s+page$/i.test(t)) {
                inCookieBlock = false;
                continue;
            }
            // Exit cookie block once a real job H1/H2 heading or job prose starts
            const isRealJobHeading =
                /^#{1,3}\s+\S/.test(t) &&
                !COOKIE_BANNER_HEADING.test(t) &&
                !/^#{1,4}\s*(?:essential|necessary|functional|performance|analytics|marketing|advertising|advertisement|uncategori[sz]ed|cookie|privacy|consent|details|about)\b/i.test(t);

            if (isRealJobHeading || JOB_PROSE_SIGNAL_REGEX.test(t) || cookieBlockLines > 70) {
                inCookieBlock = false;
                out.push(lines[i]);
            }
            continue;
        }

        if (COOKIE_LINE_NOISE.test(t)) continue;
        out.push(lines[i]);
    }

    return out;
};

const cleanJinaMarkdown = (markdown = '') => {
    if (!markdown) return '';
    let text = stripEmbeddedCodeBlobs(String(markdown))
        .replace(/\u00a0/g, ' ')
        .replace(/\r\n/g, '\n')
        // Remove Jina metadata preamble if plain markdown mode was returned
        .replace(/^Title:.*\n/i, '')
        .replace(/^URL Source:.*\n/i, '')
        .replace(/^Markdown Content:\s*\n/i, '')
        // Strip markdown image embeds ![alt](url)
        .replace(/!\[[^\]]*\]\([^)]*\)/g, '')
        // Strip empty markdown links [](url) (nav logos, social icons)
        .replace(/\[\s*\]\([^)]*\)/g, '')
        // Separate directly adjacent markdown links (e.g. "[Careers Homepage](url)[Current Openings](url)")
        .replace(/(\]\(https?:\/\/[^)]+\))(?=\[)/g, '$1\n')
        // Keep link label text, drop long tracking URLs
        .replace(/\[([^\]]{1,120})\]\((https?:\/\/[^)]+)\)/g, '$1');

    text = cleanMalformedBoldHeadings(text);

    // Drop bullets that are now empty (e.g. social share link lists) and trivial nav tokens
    let lines = text
        .split('\n')
        .map((line) => line.replace(/[ \t]+/g, ' ').trimEnd())
        .filter((line) => {
            const t = line.trim();
            if (/^[-*•]\s*$/.test(t)) return false;
            if (/^(?:<\s*back|back|skip\s+to\s+main\s+content\.?|top\s+of\s+page|bottom\s+of\s+page|use\s+tab\s+to\s+navigate\s+through\s+the\s+menu\s+items\.?|sign\s+in|log\s+in|search\s+for\s+jobs|apply|apply\s+now|save|(?:apply(?:\s+now)?\s+)?share\s+(?:this\s+)?(?:position|job)|accessibility\s+mode|all\s+jobs|careers?\s+homepage|current\s+openings?|terms\s*&\s*policies(?:·cookies)?)$/i.test(t)) return false;
            if (/^.{1,80}\s+page\s+is\s+loaded$/i.test(t)) return false;
            if (/^(?:"?(?:facebook|twitter|linkedin|email|whatsapp)"?\s*\)?\s*){2,}$/i.test(t)) return false;
            return true;
        });

    // Clean top-of-page SPA chrome (e.g. HiBob's "Back <Role Title>", "Overview" / "Application" tabs, "About this job")
    const TOP_CHROME_TABS = /^(?:overview|application|about\s+this\s+job)$/i;
    let seenBodyProse = false;
    let nonEmptySeen = 0;
    lines = lines.reduce((acc, line) => {
        let cleanedLine = line;
        const t = cleanedLine.trim();
        if (!t) {
            acc.push(cleanedLine);
            return acc;
        }
        nonEmptySeen += 1;
        if (!seenBodyProse && nonEmptySeen <= 12) {
            if (TOP_CHROME_TABS.test(t)) {
                return acc;
            }
            if (nonEmptySeen <= 5) {
                const backStripped = t.replace(
                    /^(?:<\s*|←\s*|‹\s*)?Back\s+(?!(?:End|Office|Stage|Up|Log|Bone|Ground|Pack|Track)\b)(?=[A-Z\u0590-\u05FF])/,
                    ''
                );
                if (backStripped !== t) {
                    cleanedLine = backStripped;
                }
            }
        }
        if (cleanedLine.trim().length > 100) {
            seenBodyProse = true;
        }
        acc.push(cleanedLine);
        return acc;
    }, []);

    lines = stripInlineCookieBanners(lines);

    // If there's an H1 job title near the top, strip pre-title site navigation links
    const firstH1Index = lines.findIndex((l) => /^#\s+\S/.test(l.trim()));
    if (firstH1Index > 0 && firstH1Index <= 40) {
        const preText = lines.slice(0, firstH1Index).join(' ');
        if (preText.length < 600) {
            lines = lines.slice(firstH1Index);
        }
    }

    // Trim trailing application forms, chatbots, accessibility widgets & site footers once sufficient job content has been collected
    const FOOTER_OR_FORM_PATTERNS = [
        /^#{0,4}\s*apply\s+(?:here|now|this\s+role|for\s+this\s+(?:job|position|role))\b/i,
        /^#{0,4}\s*submit\s+your\s+application\b/i,
        /^#{0,4}\s*thanks\s+for\s+submitting!?$/i,
        /^(?:first\s+name|cv\s+upload|upload\s+supported\s+file|tell\s+us\s+about\s+yourself)\s*$/i,
        /^#{1,4}\s*(?:cheers!|oops\.\.\.|similar\s+jobs|related\s+jobs|follow\s+us|sitemap)\b/i,
        /^(?:©|copyright(?:\s*©)?)\s*(?:20\d{2}\b|\S)/i,
        /^privacy\s+(?:notice|policy)\s*(?:terms\s+of\s+use|.*cookie)/i,
        /^terms\s+of\s+use\s*\|\s*privacy\s+policy/i,
        /^applicant\s+privacy\s+policy/i,
        /^terms\s*&\s*policies/i,
        /^powered\s+by\s+/i,
        /^follow\s+us\s*$/i,
        /^bottom\s+of\s+page\s*$/i,
        /^join\s+our\s+talents?\s+network\b/i,
        /^(?:bot\s+message|chatbot\s+user\s+input\s+box)\b/i,
        /^(?:\*\s*)?[❓︎⚠︎►︎➕︎➖︎✔︎\uFE0E\uFE0F]*\s*(?:ניווט\s+מהיר|הגדלת\s+זום|הקראה\s+קולית|סמן\s+עכבר|ניווט\s+מקלדת|הסתרת\s+הטקסט\s+בדף|סימון\s+כל\s+הקישורים|תפריט\s+נגישות)/,
        /^במסירת\s+הפרטים\s+אני\s+מסכים/,
    ];

    let keptChars = 0;
    const trimmedLines = [];
    for (const line of lines) {
        const t = line.trim();
        if (keptChars >= 300 && FOOTER_OR_FORM_PATTERNS.some((re) => re.test(t))) {
            while (trimmedLines.length > 0 && !trimmedLines[trimmedLines.length - 1].trim()) {
                trimmedLines.pop();
            }
            if (trimmedLines.length > 0 && /^#{0,4}\s*join\s+us\s*$/i.test(trimmedLines[trimmedLines.length - 1].trim())) {
                trimmedLines.pop();
            }
            break;
        }
        trimmedLines.push(line);
        keptChars += t.length;
    }

    return normalizeMultilineText(trimmedLines.join('\n'));
};

const cleanRoleTitlePrefix = (title = '') =>
    String(title || '')
        .replace(/^(?:job\s+opportunity|job\s+opening|career\s+opportunity|open\s+position|position|role|hiring|apply\s+for)\s*[:\-–—]\s*/i, '')
        .trim();

const isCookieConsentDump = (text = '') => {
    const raw = String(text || '');
    if (!raw) return false;
    const lower = raw.toLowerCase();

    const storageDurationHits = (lower.match(/maximum storage duration/g) || []).length;
    const cookieTypeHits = (lower.match(/type:\s*(?:http cookie|html local storage|indexeddb|pixel tracker)/g) || []).length;
    const providerHits = (lower.match(/learn more about this provider/g) || []).length;
    const checkboxLabelHits = (lower.match(/checkbox label/g) || []).length;

    if (storageDurationHits >= 2 || cookieTypeHits >= 2 || providerHits >= 3 || checkboxLabelHits >= 3) {
        return true;
    }

    const head = lower.slice(0, 700);
    const hasCookieBanner =
        head.includes('this website uses cookies') ||
        head.includes('consent selection') ||
        head.includes('cookiebot') ||
        head.includes('onetrust') ||
        head.includes('your privacy choices') ||
        head.includes('your privacy. your choice.') ||
        head.includes('כל העוגיות על השולחן') ||
        head.includes('אנחנו משתמשים בעוגיות');

    if (hasCookieBanner && !JOB_PROSE_SIGNAL_REGEX.test(lower)) {
        return true;
    }

    return false;
};

const isExpiredOrErrorJobPage = (text = '', title = '') => {
    const cleanTitle = String(title || '').trim();
    if (cleanTitle && EXPIRED_TITLE_PATTERNS.some((re) => re.test(cleanTitle))) {
        return true;
    }

    const raw = String(text || '').trim();
    if (!raw) return false;
    const lower = raw.toLowerCase();
    const hasJobProse = JOB_PROSE_SIGNAL_REGEX.test(lower);

    if ((!hasJobProse || raw.length < 1200) && EXPIRED_BODY_SIGNALS.some((sig) => lower.includes(sig))) {
        return true;
    }

    return false;
};

const isNonJobMarketingHomepage = (text = '', title = '', cleanUrl = '') => {
    if (!cleanUrl) return false;
    try {
        const parsed = new URL(cleanUrl);
        const path = parsed.pathname.toLowerCase();
        const looksLikeJobPath = /\/(?:careers?\/co\/|jobs?\/|job-offers?\/|positions?\/|vacancy\/|career\/[^/]+)/i.test(path);
        if (!looksLikeJobPath) return false;
    } catch {
        return false;
    }

    const raw = String(text || '');
    if (JOB_PROSE_SIGNAL_REGEX.test(raw)) return false;

    const lower = raw.toLowerCase();
    const marketingHits = [
        'trusted by hundreds of enterprises',
        'request a demo',
        'book a demo',
        'get started free',
        'schedule a demo',
        'start free trial',
        'powered by runtime ai',
    ].filter((phrase) => lower.includes(phrase)).length;

    return marketingHits >= 1;
};

const isCodeOrConfigDump = (text = '') => {
    const raw = String(text || '').trim();
    if (!raw) return false;

    const head = raw.slice(0, 1500);
    if (
        /^`?\{\s*"(?:themeOptions|navbarData|customTheme|configPath|stylesheets|__NEXT_DATA__|props)"/i.test(head) ||
        (head.includes('!important') && (head.match(/!important/g) || []).length >= 3)
    ) {
        return true;
    }

    const cssDeclHits = (raw.slice(0, 4000).match(/(?:!important|background-color\s*:|font-size\s*:|margin-top\s*:|display\s*:\s*(?:flex|none|block))/gi) || []).length;
    if (cssDeclHits >= 5) {
        return true;
    }

    const sample = raw.slice(0, 3000);
    const syntaxChars = (sample.match(/[{}"';]/g) || []).length;
    if (sample.length >= 200 && syntaxChars / sample.length > 0.14) {
        return true;
    }

    return false;
};

const isJobDirectoryListing = (text = '', title = '') => {
    const raw = String(text || '');
    if (!raw) return false;
    const lower = raw.toLowerCase();

    const hasSingleJobSections =
        /\b(?:responsibilities|requirements|qualifications|what you(?:'|’)ll do|what you bring|about the role|who you are)\b/i.test(lower);
    if (hasSingleJobSections) return false;

    let signals = 0;
    if (/^#{1,3}\s*(?:current\s+openings|open\s+positions|all\s+open\s+roles|open\s+jobs|job\s+openings)\b/im.test(raw)) {
        signals += 2;
    }
    if (/^\d+\s+jobs?\s*$/im.test(raw)) {
        signals += 2;
    }
    const postedDaysHits = (raw.match(/posted\s+\d+\s+days?\s+ago/gi) || []).length;
    if (postedDaysHits >= 3) {
        signals += 2;
    }
    const filterCheckboxHits = (raw.match(/\[\s*x?\s*\]\s*[^\n]+\(\d+\)/gi) || []).length;
    if (filterCheckboxHits >= 3) {
        signals += 2;
    }
    if (/\bselect all\s+clear\b/i.test(raw)) {
        signals += 1;
    }
    const jobRowBullets = (raw.match(/^\*\s+[^\n]+\s+\*\s+[^\n]+$/gm) || []).length;
    if (jobRowBullets >= 5) {
        signals += 2;
    }
    if (GENERIC_NON_ROLE_TITLES.test(String(title || '').trim())) {
        signals += 1;
    }

    return signals >= 3;
};

const isNonJobLinkedInUrl = (cleanUrl = '') => {
    try {
        const parsed = new URL(cleanUrl);
        if (!/(?:^|\.)linkedin\.com$/i.test(parsed.hostname)) return false;
        return /^\/(?:company|in|school|showcase|posts|feed|pulse|events|groups)(?:\/|$)/i.test(parsed.pathname);
    } catch {
        return false;
    }
};

const isLinkedInCompanyPage = (text = '') => {
    const raw = String(text || '');
    if (!raw) return false;
    const lower = raw.toLowerCase();
    const hasSingleJobSections =
        /\b(?:responsibilities|requirements|qualifications|what you(?:'|’)ll do|what you bring|about the role|who you are)\b/i.test(lower);
    if (hasSingleJobSections) return false;

    let signals = 0;
    if (/\breport this company\b/i.test(raw)) signals += 2;
    if (/\bview all [\d,]+ employees\b/i.test(raw)) signals += 2;
    if (/\bemployees at\b/i.test(raw)) signals += 1;
    if (/\bsimilar pages\b/i.test(raw)) signals += 1;
    if (/\bbrowse jobs\b/i.test(raw) && /\bopen jobs\b/i.test(raw)) signals += 2;
    return signals >= 3;
};

const isBlockedTitle = (title = '') => {
    const clean = String(title || '').trim();
    if (!clean) return false;
    return BLOCKED_TITLE_PATTERNS.some((re) => re.test(clean));
};

const isAuthWallOrBlocked = (text = '', title = '') => {
    if (isBlockedTitle(title)) return true;

    const fullText = String(text || '').trim();
    if (!fullText) return true;

    const sample = fullText.slice(0, 2500).toLowerCase();
    const isShortOrMedium = fullText.length < 3000;

    if (isShortOrMedium && BLOCKED_BODY_SIGNALS.some((sig) => sample.includes(sig))) {
        return true;
    }

    if (isShortOrMedium && /\bcloudflare\b[\s\S]{0,400}\bray\s+id\b/i.test(sample)) {
        return true;
    }

    if (fullText.length < 1800 && /\bcaptcha\b/i.test(sample)) {
        return true;
    }

    return false;
};

const countMeaningfulWords = (text = '') => {
    const cleaned = String(text || '')
        .replace(/https?:\/\/\S+/gi, ' ')
        .replace(/[^A-Za-z0-9\u0590-\u05FF\u0600-\u06FF]+/g, ' ')
        .trim();
    if (!cleaned) return 0;
    return cleaned.split(/\s+/).filter((w) => w.length >= 2).length;
};

const isDomainOnlyLabel = (val = '') => {
    const trimmed = String(val || '').trim();
    return /^(?:https?:\/\/)?(?:www\.)?[a-z0-9-]+(?:\.[a-z0-9-]+)+$/i.test(trimmed);
};

const sanitizeMetadataField = (val = '', { isRole = false, isCompany = false } = {}) => {
    let trimmed = String(val || '')
        .replace(/\u00a0/g, ' ')
        .replace(/\s+/g, ' ')
        .trim();
    if (!trimmed) return '';
    if (isRole) {
        trimmed = cleanRoleTitlePrefix(trimmed);
        trimmed = trimmed.replace(/^[\s|–—\-:]+|[\s|–—\-:]+$/g, '').trim();
        if (/^(?:in|at|for|of|the)$/i.test(trimmed)) return '';
    }
    if (!trimmed) return '';
    if (isBlockedTitle(trimmed) || isDomainOnlyLabel(trimmed)) return '';
    if (isRole && GENERIC_NON_ROLE_TITLES.test(trimmed)) return '';
    if (isCompany && (NON_COMPANY_TITLE_SEGMENT.test(trimmed) || PLACEHOLDER_SITE_NAME.test(trimmed))) return '';
    return trimmed;
};

module.exports = {
    NON_COMPANY_TITLE_SEGMENT,
    PLACEHOLDER_SITE_NAME,
    JOB_PROSE_SIGNAL_REGEX,
    GENERIC_NON_ROLE_TITLES,
    decodeHtmlEntities,
    htmlToReadableText,
    stripEmbeddedCodeBlobs,
    cleanMalformedBoldHeadings,
    stripInlineCookieBanners,
    cleanJinaMarkdown,
    cleanRoleTitlePrefix,
    isCookieConsentDump,
    isExpiredOrErrorJobPage,
    isNonJobMarketingHomepage,
    isCodeOrConfigDump,
    isJobDirectoryListing,
    isNonJobLinkedInUrl,
    isLinkedInCompanyPage,
    isBlockedTitle,
    isAuthWallOrBlocked,
    countMeaningfulWords,
    isDomainOnlyLabel,
    sanitizeMetadataField,
};
