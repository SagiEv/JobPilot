'use strict';

/**
 * Deterministic, bilingual (EN + HE) keyword relevance scorer for Interview Recon.
 * Runs in < 5ms with zero LLM tokens and produces explainable match scores (0-100).
 */

const HEBREW_NIKUD_RE = /[\u0591-\u05C7]/g;

// Generic seniority/role filler words that carry lower signal than specific domain/stack terms
const GENERIC_ROLE_WORDS = new Set([
    'senior', 'sr', 'junior', 'jr', 'mid', 'lead', 'staff', 'principal', 'intern', 'student',
    'head', 'vp', 'director', 'team', 'manager', 'specialist', 'associate', 'level', 'ii', 'iii',
    'בכיר', 'בכירה', 'גוניור', 'סטודנט', 'סטודנטית', 'ראש', 'צוות', 'מנהל', 'מנהלת', 'למשרת', 'תפקיד',
]);

// Bilingual EN <-> HE role synonym clusters
const ROLE_SYNONYM_GROUPS = [
    ['developer', 'engineer', 'programmer', 'swe', 'software', 'מפתח', 'מפתחת', 'מתכנת', 'מתכנתת', 'מהנדס', 'תוכנה', 'פיתוח'],
    ['fullstack', 'full stack', 'full-stack', 'פולסטאק', 'פול סטאק'],
    ['backend', 'back end', 'back-end', 'server', 'באקאנד', 'בקאנד', 'צד שרת', 'שרת'],
    ['frontend', 'front end', 'front-end', 'client', 'ui', 'פרונטאנד', 'צד לקוח'],
    ['devops', 'sre', 'infrastructure', 'cloud', 'דבאופס', 'תשתיות', 'ענן'],
    ['qa', 'automation', 'sdet', 'tester', 'testing', 'בודק', 'בדיקות', 'אוטומציה'],
    ['data', 'bi', 'analytics', 'analyst', 'דאטה', 'נתונים', 'אנליסט', 'אנליסטית'],
    ['product', 'pm', 'מוצר', 'מנהל מוצר', 'ניהול מוצר'],
    ['design', 'ux', 'ui', 'designer', 'מעצב', 'מעצבת', 'עיצוב'],
    ['mobile', 'ios', 'android', 'מובייל', 'אנדרואיד'],
    ['security', 'cyber', 'appsec', 'infosec', 'סייבר', 'אבטחת מידע'],
    ['trader', 'trading', 'broker', 'brokerage', 'investment', 'investments', 'capital', 'סוחר', 'מסחר', 'השקעות', 'שוק ההון', 'תיקים'],
    ['operations', 'backoffice', 'back office', 'ops', 'תפעול', 'מתפעל', 'בק אופיס'],
    ['finance', 'financial', 'economist', 'accountant', 'audit', 'כלכלן', 'כלכלה', 'רואה חשבון', 'ביקורת', 'פיננסים'],
    ['sales', 'sdr', 'bdr', 'account executive', 'מכירות', 'איש מכירות', 'מכירה'],
    ['hr', 'recruiter', 'talent', 'people', 'משאבי אנוש', 'גיוס', 'מגייסת'],
    ['support', 'helpdesk', 'noc', 'it', 'תמיכה', 'שירות', 'טכנאי'],
    ['algorithm', 'algorithms', 'ml', 'ai', 'machine learning', 'אלגוריתמים', 'למידת מכונה'],
    ['c#', '#c', 'csharp', 'סי שארפ'],
    ['.net', 'net.', 'asp.net', 'aspnet', 'dotnet', 'דוטנט', 'דוט נט'],
    ['c++', '++c', 'cpp'],
    ['leetcode', 'ליטקוד', '2sum', '3sum'],
];

// Curated high-signal technical & domain vocabulary extracted cleanly from job descriptions (`INFO`)
const TECH_AND_DOMAIN_VOCAB = [
    'C#', '.NET', 'ASP.NET', 'C++', 'Java', 'Python', 'JavaScript', 'TypeScript', 'Node.js', 'Node',
    'React', 'Angular', 'Vue', 'Next.js', 'Go', 'Golang', 'Rust', 'Ruby', 'PHP', 'Scala', 'Kotlin', 'Swift',
    'SQL', 'PostgreSQL', 'Postgres', 'MySQL', 'MSSQL', 'Oracle', 'MongoDB', 'Redis', 'Elasticsearch',
    'Kafka', 'RabbitMQ', 'Docker', 'Kubernetes', 'K8s', 'AWS', 'Azure', 'GCP', 'Terraform', 'Linux',
    'GraphQL', 'REST', 'gRPC', 'Microservices', 'CI/CD', 'Git', 'OOP', 'SOLID', 'CRM', 'AI',
    'System Design', 'Algorithms', 'Data Structures', 'LeetCode', 'Multithreading', 'Concurrency',
    'Playwright', 'Selenium', 'Cypress', 'Jest', 'Pytest', 'Jira',
    'Spark', 'Airflow', 'Snowflake', 'BigQuery', 'ETL', 'PowerBI', 'Tableau', 'Excel', 'VBA',
    'PyTorch', 'TensorFlow', 'LLM', 'NLP', 'RAG',
    'FinTech', 'Trading', 'Bloomberg', 'Portfolio', 'Risk', 'Compliance', 'Audit', 'IFRS',
    'פייתון', 'גאווה', 'ריאקט', 'אנגולר', 'דוקר', 'קוברנטיס', 'אלגוריתמים', 'מבני נתונים',
    'שוק ההון', 'אקסל', 'פסיפס', 'אבטחת מידע',
];

const normalizeForMatch = (value = '') =>
    String(value || '')
        .replace(HEBREW_NIKUD_RE, '')
        .toLowerCase()
        .replace(/['"`״׳]/g, '')
        .replace(/\s+/g, ' ')
        .trim();

const escapeRegex = (str) => str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

const HEBREW_CHAR_RE = /[\u0590-\u05FF]/;

/**
 * Word-safe matcher that handles special tech symbols like `C#`, `.NET`, `C++`, `Node.js`
 * as well as Hebrew words with optional single-letter prepositions (`ב`, `ל`, `מ`, `ה`, `ו`, `כ`, `ש`).
 */
const containsTerm = (normalizedHaystack, rawTerm) => {
    const term = normalizeForMatch(rawTerm);
    if (!term || !normalizedHaystack) return false;

    const startsWithHebrew = HEBREW_CHAR_RE.test(term[0]);
    const hePrefix = startsWithHebrew ? '[בלמהוכש]?' : '';
    const re = new RegExp(
        `(?:^|[^a-z0-9\\u0590-\\u05FF])${hePrefix}${escapeRegex(term)}(?:$|[^a-z0-9\\u0590-\\u05FF])`,
        'i'
    );
    return re.test(normalizedHaystack);
};

const extractRoleTokens = (roleTitle = '') => {
    const norm = normalizeForMatch(roleTitle);
    if (!norm) return { strongTokens: [], genericTokens: [], expandedSynonyms: [] };

    // Keep symbols inside tech tokens like c#, .net, c++, node.js
    const rawTokens = norm
        .replace(/[,/\\|()[\]{}:;!?–—-]+/g, ' ')
        .split(/\s+/)
        .map((t) => t.replace(/^\.+|\.+$/g, (m) => (t.startsWith('.net') ? '.net' : '')))
        .filter((t) => t.length >= 2 || t === 'c#');

    // Re-preserve `.net` if present in roleTitle
    if (containsTerm(norm, '.net') && !rawTokens.includes('.net')) {
        rawTokens.push('.net');
    }

    const strongTokens = [];
    const genericTokens = [];
    const seen = new Set();

    for (const token of rawTokens) {
        if (seen.has(token)) continue;
        seen.add(token);
        if (GENERIC_ROLE_WORDS.has(token)) {
            genericTokens.push(token);
        } else {
            strongTokens.push(token);
        }
    }

    // Expand bilingual synonyms for any group matched by the role title
    const expandedSet = new Set();
    for (const group of ROLE_SYNONYM_GROUPS) {
        const matchedGroup = group.some((syn) => containsTerm(norm, syn));
        if (matchedGroup) {
            for (const syn of group) {
                expandedSet.add(syn);
            }
        }
    }

    return {
        strongTokens,
        genericTokens,
        expandedSynonyms: Array.from(expandedSet),
    };
};

const extractInfoKeywords = (jobInfo = '', roleTitle = '') => {
    const combinedNorm = normalizeForMatch(`${roleTitle || ''} ${jobInfo || ''}`);
    if (!combinedNorm) return [];

    const found = [];
    const seenLower = new Set();

    for (const term of TECH_AND_DOMAIN_VOCAB) {
        const direct = containsTerm(combinedNorm, term);
        let groupHit = false;
        if (!direct && (term === '.NET' || term === 'C#' || term === 'C++')) {
            const group = ROLE_SYNONYM_GROUPS.find((g) => g.some((syn) => normalizeForMatch(syn) === normalizeForMatch(term)));
            if (group) {
                groupHit = group.some((syn) => containsTerm(combinedNorm, syn));
            }
        }
        if (direct || groupHit) {
            const key = term.toLowerCase();
            if (!seenLower.has(key)) {
                seenLower.add(key);
                found.push(term);
            }
        }
    }

    return found.slice(0, 25);
};

const tierFromScore = (score) => {
    if (score >= 70) return 'strong';
    if (score >= 35) return 'related';
    if (score >= 1) return 'weak';
    return 'none';
};

const scoreSingleItem = (item, roleCtx, infoKeywords) => {
    const itemRoleNorm = normalizeForMatch(item.role || '');
    const itemBodyNorm = normalizeForMatch(
        `${item.questions || ''} ${item.processDetails || ''} ${(item.answers || []).join(' ')}`
    );
    const fullNorm = `${itemRoleNorm} ${itemBodyNorm}`.trim();

    let score = 0;
    const matchedRoleTerms = [];
    const matchedInfoKeywords = [];

    // 1. Role-to-role strong match (up to 65 pts)
    if (roleCtx.roleNorm && itemRoleNorm) {
        if (itemRoleNorm === roleCtx.roleNorm) {
            score += 65;
            matchedRoleTerms.push(item.role);
        } else {
            const strongHits = roleCtx.strongTokens.filter((t) => containsTerm(itemRoleNorm, t));
            const synonymHits = roleCtx.expandedSynonyms.filter((s) => containsTerm(itemRoleNorm, s));
            const genericHits = roleCtx.genericTokens.filter((t) => containsTerm(itemRoleNorm, t));

            const uniqueRoleHits = Array.from(new Set([...strongHits, ...synonymHits]));
            matchedRoleTerms.push(...uniqueRoleHits.slice(0, 6));

            if (strongHits.length > 0 && roleCtx.strongTokens.length > 0) {
                // Count both direct strong token matches and distinct bilingual synonym hits (e.g. מפתח for developer)
                const effectiveHits = Math.min(
                    roleCtx.strongTokens.length,
                    strongHits.length + synonymHits.filter((s) => !strongHits.includes(s)).length
                );
                const ratio = effectiveHits / roleCtx.strongTokens.length;
                score += Math.round(38 + ratio * 27); // 38..65
            } else if (synonymHits.length > 0) {
                // Bilingual synonym hit (e.g., "C# Developer" -> "מפתח תוכנה")
                score += Math.min(54, 34 + (synonymHits.length - 1) * 10);
            } else if (genericHits.length > 0) {
                score += 12;
            }
        }
    }

    // 2. Role strong terms appearing in interview questions / process (up to 15 pts)
    if (roleCtx.strongTokens.length > 0 && itemBodyNorm) {
        const bodyRoleHits = roleCtx.strongTokens.filter((t) => containsTerm(itemBodyNorm, t));
        if (bodyRoleHits.length > 0) {
            score += Math.min(15, bodyRoleHits.length * 8);
            for (const h of bodyRoleHits) {
                if (!matchedRoleTerms.includes(h)) matchedRoleTerms.push(h);
            }
        }
    }

    // 3. Application INFO keywords appearing anywhere in the report (up to 35 pts)
    if (infoKeywords.length > 0 && fullNorm) {
        for (const kw of infoKeywords) {
            const directHit = containsTerm(fullNorm, kw);
            let synonymHit = false;
            if (!directHit) {
                const group = ROLE_SYNONYM_GROUPS.find((g) => g.some((syn) => normalizeForMatch(syn) === normalizeForMatch(kw)));
                if (group) {
                    synonymHit = group.some((syn) => containsTerm(fullNorm, syn));
                }
            }
            if (directHit || synonymHit) {
                matchedInfoKeywords.push(kw);
            }
        }
        if (matchedInfoKeywords.length > 0) {
            score += Math.min(35, matchedInfoKeywords.length * 10);
        }
    }

    const clamped = Math.max(0, Math.min(100, Math.round(score)));
    return {
        score: clamped,
        tier: tierFromScore(clamped),
        matchedRoleTerms: Array.from(new Set(matchedRoleTerms)).slice(0, 6),
        matchedInfoKeywords: Array.from(new Set(matchedInfoKeywords)).slice(0, 8),
    };
};

/**
 * Score a list of ReconInterviewItems given optional roleTitle and jobInfo.
 * Always returns ALL items (never drops/hides items).
 */
const scoreReconItems = (items = [], { roleTitle = '', jobInfo = '' } = {}) => {
    const cleanRole = String(roleTitle || '').trim();
    const cleanInfo = String(jobInfo || '').trim();

    if (!cleanRole && !cleanInfo) {
        return {
            scoringContext: null,
            items: items.map((item) => ({ ...item, relevance: null })),
        };
    }

    const roleTokens = extractRoleTokens(cleanRole);
    const roleCtx = {
        roleNorm: normalizeForMatch(cleanRole),
        ...roleTokens,
    };
    const infoKeywords = extractInfoKeywords(cleanInfo, cleanRole);

    const scoredItems = items.map((item) => ({
        ...item,
        relevance: scoreSingleItem(item, roleCtx, infoKeywords),
    }));

    return {
        scoringContext: {
            roleTitle: cleanRole || null,
            extractedKeywords: infoKeywords,
        },
        items: scoredItems,
    };
};

module.exports = {
    extractRoleTokens,
    extractInfoKeywords,
    scoreReconItems,
};
