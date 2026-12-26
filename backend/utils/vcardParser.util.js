'use strict';

const AppError = require('./AppError');
const {
    stripInvisibleAndTrim,
    validateOptionalEmail,
    validateOptionalPhone,
    validateOptionalUrl,
} = require('./inputValidation.util');

const MAX_VCF_CARDS = 5000;

const KNOWN_RELATIONS = new Map([
    ['colleague', 'Colleague'],
    ['friend', 'Friend'],
    ['recruiter', 'Recruiter'],
    ['friend of a friend', 'Friend of a friend'],
    ['friend of family', 'Friend of family'],
    ['contact', 'Contact'],
]);

const decodeQuotedPrintableUtf8 = (input = '') => {
    const cleaned = String(input || '').replace(/=\r?\n/g, '');
    const bytes = [];
    for (let i = 0; i < cleaned.length; i += 1) {
        const ch = cleaned[i];
        if (ch === '=' && /^[0-9A-Fa-f]{2}$/.test(cleaned.slice(i + 1, i + 3))) {
            bytes.push(parseInt(cleaned.slice(i + 1, i + 3), 16));
            i += 2;
        } else {
            const buf = Buffer.from(ch, 'utf8');
            for (const b of buf) bytes.push(b);
        }
    }
    return Buffer.from(bytes).toString('utf8');
};

const unescapeVcfValue = (val = '') =>
    String(val || '')
        .replace(/\\n/gi, '\n')
        .replace(/\\,/g, ',')
        .replace(/\\;/g, ';')
        .replace(/\\\\/g, '\\');

const unfoldVcfLines = (rawText = '') => {
    const text = String(rawText || '').replace(/^\uFEFF/, '');
    const rawLines = text.split(/\r?\n/);
    const unfolded = [];

    for (let i = 0; i < rawLines.length; i += 1) {
        const line = rawLines[i];
        if (unfolded.length > 0 && /^[ \t]/.test(line)) {
            // RFC 6350 / 2426 folded continuation line
            unfolded[unfolded.length - 1] += line.slice(1);
        } else if (
            unfolded.length > 0 &&
            /QUOTED-PRINTABLE/i.test(unfolded[unfolded.length - 1]) &&
            unfolded[unfolded.length - 1].endsWith('=')
        ) {
            // vCard 2.1 Quoted-Printable soft line break
            unfolded[unfolded.length - 1] = unfolded[unfolded.length - 1].slice(0, -1) + line;
        } else {
            unfolded.push(line);
        }
    }

    return unfolded;
};

const parsePropertyLine = (line = '') => {
    const colonIdx = line.indexOf(':');
    if (colonIdx <= 0) return null;

    const left = line.slice(0, colonIdx);
    const rawValue = line.slice(colonIdx + 1);
    const parts = left.split(';');
    const rawProp = parts[0].trim();

    let group = null;
    let propName = rawProp.toUpperCase();
    const dotIdx = rawProp.indexOf('.');
    if (dotIdx > 0) {
        group = rawProp.slice(0, dotIdx).toLowerCase();
        propName = rawProp.slice(dotIdx + 1).toUpperCase();
    }

    const params = {};
    const types = [];
    for (let i = 1; i < parts.length; i += 1) {
        const seg = parts[i].trim();
        if (!seg) continue;
        const eqIdx = seg.indexOf('=');
        if (eqIdx === -1) {
            types.push(seg.toUpperCase());
        } else {
            const key = seg.slice(0, eqIdx).trim().toUpperCase();
            const val = seg.slice(eqIdx + 1).trim().replace(/^"|"$/g, '');
            if (key === 'TYPE') {
                val.split(',').forEach((t) => {
                    const cleanT = t.trim().toUpperCase();
                    if (cleanT) types.push(cleanT);
                });
            } else {
                params[key] = val.toUpperCase();
            }
        }
    }

    const isQp = params.ENCODING === 'QUOTED-PRINTABLE' || types.includes('QUOTED-PRINTABLE');
    const decoded = isQp ? decodeQuotedPrintableUtf8(rawValue) : unescapeVcfValue(rawValue);

    return {
        group,
        prop: propName,
        params,
        types,
        rawValue,
        value: decoded,
    };
};

const pickPreferred = (items = [], preferredTypes = []) => {
    if (!items.length) return '';
    for (const pref of preferredTypes) {
        const hit = items.find((item) => item.types.includes(pref));
        if (hit && hit.value) return hit.value;
    }
    return items[0].value || '';
};

const normalizeStructuredName = (rawN = '') => {
    // N:Family;Given;Additional;Prefix;Suffix
    const parts = String(rawN || '').split(';').map((p) => stripInvisibleAndTrim(unescapeVcfValue(p)));
    const [family = '', given = '', additional = ''] = parts;
    return [given, additional, family].filter(Boolean).join(' ').trim();
};

const normalizeCompanyFromOrg = (rawOrg = '') => {
    const primary = String(rawOrg || '').split(';')[0] || '';
    return stripInvisibleAndTrim(unescapeVcfValue(primary)).slice(0, 120);
};

const normalizeUrlCandidate = (rawUrl = '') => {
    const cleaned = stripInvisibleAndTrim(rawUrl);
    if (!cleaned) return '';
    const check = validateOptionalUrl(cleaned, { label: 'URL' });
    if (!check.valid) return '';
    return /^https?:\/\//i.test(check.value) ? check.value : `https://${check.value}`;
};

const parseSingleCard = (lines = []) => {
    const groupLabels = new Map();
    const parsedProps = [];

    for (const line of lines) {
        const parsed = parsePropertyLine(line);
        if (!parsed) continue;
        if (parsed.prop === 'X-ABLABEL' && parsed.group) {
            groupLabels.set(parsed.group, stripInvisibleAndTrim(parsed.value).toLowerCase());
        } else {
            parsedProps.push(parsed);
        }
    }

    let fn = '';
    let structuredName = '';
    let company = '';
    let title = '';
    const emails = [];
    const phones = [];
    const urls = [];
    const notes = [];

    for (const item of parsedProps) {
        const { prop, group, types, value, rawValue } = item;
        if (prop === 'FN' && !fn) {
            fn = stripInvisibleAndTrim(value);
        } else if (prop === 'N' && !structuredName) {
            structuredName = normalizeStructuredName(
                item.params.ENCODING === 'QUOTED-PRINTABLE' || types.includes('QUOTED-PRINTABLE')
                    ? decodeQuotedPrintableUtf8(rawValue)
                    : rawValue
            );
        } else if (prop === 'ORG' && !company) {
            company = normalizeCompanyFromOrg(
                item.params.ENCODING === 'QUOTED-PRINTABLE' || types.includes('QUOTED-PRINTABLE')
                    ? decodeQuotedPrintableUtf8(rawValue)
                    : rawValue
            );
        } else if (prop === 'TITLE' && !title) {
            title = stripInvisibleAndTrim(value);
        } else if (prop === 'EMAIL') {
            const clean = stripInvisibleAndTrim(value);
            if (clean && validateOptionalEmail(clean).valid) {
                emails.push({ value: clean, types });
            }
        } else if (prop === 'TEL') {
            const clean = stripInvisibleAndTrim(value.replace(/^tel:/i, ''));
            if (clean && validateOptionalPhone(clean).valid) {
                phones.push({ value: clean, types });
            }
        } else if (prop === 'URL' || prop === 'X-SOCIALPROFILE') {
            const urlVal = normalizeUrlCandidate(value);
            if (urlVal) {
                const label = group ? (groupLabels.get(group) || '') : '';
                const isLinkedin =
                    /linkedin\.com/i.test(urlVal) ||
                    types.includes('LINKEDIN') ||
                    label.includes('linkedin');
                const isCareers = types.includes('CAREERS') || label.includes('careers');
                urls.push({ value: urlVal, isLinkedin, isCareers });
            }
        } else if (prop === 'NOTE') {
            const clean = stripInvisibleAndTrim(value);
            if (clean) notes.push(clean);
        }
    }

    const name = (fn || structuredName || company || '').slice(0, 120);
    if (!name || name.length < 2) {
        return null;
    }

    const email = pickPreferred(emails, ['WORK', 'PREF', 'INTERNET']);
    const phone = pickPreferred(phones, ['CELL', 'MOBILE', 'PREF', 'WORK']);
    const linkedin = urls.find((u) => u.isLinkedin)?.value || '';
    const careersUrl =
        urls.find((u) => !u.isLinkedin && u.isCareers)?.value ||
        urls.find((u) => !u.isLinkedin)?.value ||
        '';

    const combinedNotes = notes.join('\n');
    let connectedBy = '';
    const viaMatch = combinedNotes.match(/Connected via:\s*([^|\r\n]+)/i);
    if (viaMatch) {
        connectedBy = stripInvisibleAndTrim(viaMatch[1]).slice(0, 120);
    }

    const isJobPilotExport = /Exported from JobPilot/i.test(combinedNotes);
    const knownRelation = KNOWN_RELATIONS.get(title.toLowerCase()) || '';
    const relation = knownRelation || (isJobPilotExport && title ? title.slice(0, 80) : 'Contact');

    return {
        Contact: name,
        Company: company,
        Phone: phone,
        Email: email,
        LinkedIn: linkedin,
        Link: careersUrl,
        Relation: relation,
        'Connected By': connectedBy,
    };
};

/**
 * Parse a vCard (.vcf) file string (vCard 2.1 / 3.0 / 4.0) into canonical contact row objects.
 */
const parseVcfText = (rawVcfText) => {
    const unfoldedLines = unfoldVcfLines(rawVcfText);
    const cards = [];
    let currentCard = null;

    for (const rawLine of unfoldedLines) {
        const trimmed = rawLine.trim();
        if (!trimmed) continue;
        const upper = trimmed.toUpperCase();
        if (upper === 'BEGIN:VCARD') {
            currentCard = [];
            continue;
        }
        if (upper === 'END:VCARD') {
            if (currentCard) {
                cards.push(currentCard);
                if (cards.length > MAX_VCF_CARDS) {
                    throw new AppError(
                        `vCard file exceeds the maximum limit of ${MAX_VCF_CARDS.toLocaleString()} contacts per upload.`,
                        400,
                        'VCF_TOO_MANY_CONTACTS'
                    );
                }
            }
            currentCard = null;
            continue;
        }
        if (currentCard) {
            currentCard.push(rawLine);
        }
    }

    if (cards.length === 0) {
        throw new AppError('Invalid vCard file: no valid VCARD entries found.', 400, 'INVALID_VCF');
    }

    const records = [];
    let skippedCount = 0;

    for (const cardLines of cards) {
        const contact = parseSingleCard(cardLines);
        if (contact) {
            records.push(contact);
        } else {
            skippedCount += 1;
        }
    }

    if (records.length === 0) {
        throw new AppError('vCard file contained no contacts with a valid name.', 400, 'EMPTY_VCF');
    }

    const headers = ['Contact', 'Company', 'Phone', 'Email', 'LinkedIn', 'Link', 'Relation', 'Connected By'];
    const parseWarning =
        skippedCount > 0
            ? `Skipped ${skippedCount} vCard entr${skippedCount === 1 ? 'y' : 'ies'} without a valid name.`
            : null;

    return { records, headers, parseWarning, skippedCount };
};

module.exports = {
    MAX_VCF_CARDS,
    parseVcfText,
    decodeQuotedPrintableUtf8,
    unfoldVcfLines,
};
