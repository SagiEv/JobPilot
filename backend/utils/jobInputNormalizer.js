const FIELD_ALIASES = {
    company: ['company', 'companyname', 'company_name', 'organization', 'employer'],
    roleTitle: ['roletitle', 'role_title', 'role', 'title', 'jobtitle', 'job_title', 'position'],
    jobLink: ['joblink', 'job_link', 'link', 'url', 'joburl', 'job_url', 'applyurl', 'apply_url'],
    location: ['location', 'joblocation', 'job_location', 'worklocation', 'work_location'],
    description: ['description', 'jobdescription', 'job_description', 'details', 'info', 'body'],
    responsibilities: ['responsibilities', 'duties'],
    requirements: ['requirements', 'qualifications', 'musthaves', 'must_haves'],
    skills: ['skills', 'techstack', 'tech_stack', 'technologies'],
};

const stripCodeFences = (text) => {
    const trimmed = String(text || '').trim();
    const fenceMatch = trimmed.match(/^```(?:json)?\s*([\s\S]*?)\s*```$/i);
    return fenceMatch ? fenceMatch[1].trim() : trimmed;
};

const extractString = (lowerMap, aliases, { preserveNewlines = false } = {}) => {
    for (const alias of aliases) {
        if (!lowerMap.has(alias)) continue;
        const raw = lowerMap.get(alias);
        if (typeof raw === 'string') {
            const cleaned = preserveNewlines
                ? raw.replace(/\r\n/g, '\n').trim()
                : raw.replace(/\s+/g, ' ').trim();
            if (cleaned) return cleaned;
        }
    }
    return '';
};

const extractListSection = (lowerMap, aliases) => {
    for (const alias of aliases) {
        if (!lowerMap.has(alias)) continue;
        const raw = lowerMap.get(alias);
        if (Array.isArray(raw)) {
            const items = raw
                .map((item) => (typeof item === 'string' ? item.trim() : ''))
                .filter(Boolean);
            if (items.length > 0) return items;
        }
    }
    return [];
};

/**
 * Attempts to parse pasted/raw text as a job posting JSON object.
 * Returns { roleTitle, company, location, jobLink, description } or null if not recognized job JSON.
 */
const parseJobJson = (rawText) => {
    if (typeof rawText !== 'string') return null;

    const cleaned = stripCodeFences(rawText);
    if (
        !(cleaned.startsWith('{') && cleaned.endsWith('}')) &&
        !(cleaned.startsWith('[') && cleaned.endsWith(']'))
    ) {
        return null;
    }

    let parsed;
    try {
        parsed = JSON.parse(cleaned);
    } catch {
        return null;
    }

    if (Array.isArray(parsed)) {
        if (parsed.length !== 1 || !parsed[0] || typeof parsed[0] !== 'object' || Array.isArray(parsed[0])) {
            return null;
        }
        parsed = parsed[0];
    }

    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
        return null;
    }

    const lowerMap = new Map();
    for (const [key, value] of Object.entries(parsed)) {
        const normalizedKey = key.trim().toLowerCase();
        if (!lowerMap.has(normalizedKey)) {
            lowerMap.set(normalizedKey, value);
        }
    }

    const company = extractString(lowerMap, FIELD_ALIASES.company);
    const roleTitle = extractString(lowerMap, FIELD_ALIASES.roleTitle);
    const jobLink = extractString(lowerMap, FIELD_ALIASES.jobLink);
    const location = extractString(lowerMap, FIELD_ALIASES.location);
    let description = extractString(lowerMap, FIELD_ALIASES.description, { preserveNewlines: true });

    const extraSections = [];
    const responsibilities = extractListSection(lowerMap, FIELD_ALIASES.responsibilities);
    if (responsibilities.length > 0 && !description.toLowerCase().includes('responsibilities')) {
        extraSections.push(`Responsibilities:\n${responsibilities.map((r) => `- ${r}`).join('\n')}`);
    }

    const requirements = extractListSection(lowerMap, FIELD_ALIASES.requirements);
    if (requirements.length > 0 && !description.toLowerCase().includes('requirements')) {
        extraSections.push(`Requirements:\n${requirements.map((r) => `- ${r}`).join('\n')}`);
    }

    const skills = extractListSection(lowerMap, FIELD_ALIASES.skills);
    if (skills.length > 0) {
        extraSections.push(`Skills: ${skills.join(', ')}`);
    }

    if (extraSections.length > 0) {
        description = [description, ...extraSections].filter(Boolean).join('\n\n');
    }

    const hasRecognizedField = Boolean(company || roleTitle || jobLink || location || description);
    if (!hasRecognizedField) {
        return null;
    }

    return {
        roleTitle,
        company,
        location,
        jobLink,
        description,
    };
};

/**
 * Formats normalized job metadata + description into clean natural-language text
 * ideal for RAG embeddings and LLM CV tailoring prompts.
 */
const formatJobInputForAi = ({ roleTitle = '', company = '', location = '', jobLink = '', description = '' } = {}) => {
    const headerLines = [];
    if (roleTitle) headerLines.push(`Role: ${roleTitle}`);
    if (company) headerLines.push(`Company: ${company}`);
    if (location) headerLines.push(`Location: ${location}`);
    if (jobLink) headerLines.push(`Job Link: ${jobLink}`);

    const cleanDesc = String(description || '').replace(/\r\n/g, '\n').trim();
    if (headerLines.length === 0) {
        return cleanDesc;
    }
    if (!cleanDesc) {
        return headerLines.join('\n');
    }
    return `${headerLines.join('\n')}\n\nJob Description:\n${cleanDesc}`;
};

/**
 * Normalizes any raw job input string (JSON or plain text) into AI-ready text.
 */
const normalizeJobInput = (rawText) => {
    const parsed = parseJobJson(rawText);
    if (parsed) {
        return {
            isJson: true,
            metadata: {
                roleTitle: parsed.roleTitle,
                company: parsed.company,
                location: parsed.location,
                jobLink: parsed.jobLink,
            },
            description: parsed.description,
            normalizedText: formatJobInputForAi(parsed),
        };
    }

    const plain = String(rawText || '').replace(/\r\n/g, '\n').trim();
    return {
        isJson: false,
        metadata: null,
        description: plain,
        normalizedText: plain,
    };
};

module.exports = {
    parseJobJson,
    formatJobInputForAi,
    normalizeJobInput,
};
