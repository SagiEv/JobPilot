'use strict';

const cleanString = (val = '', maxLen = 500) =>
    String(val || '')
        .replace(/[ \t]+/g, ' ')
        .replace(/\n\s*\n/g, '\n')
        .trim()
        .slice(0, maxLen);

const parseIsoDate = (raw) => {
    if (!raw || typeof raw !== 'string') return null;
    const ms = Date.parse(raw);
    if (!Number.isFinite(ms)) return null;
    return new Date(ms);
};

/**
 * Compute non-negative duration in whole months between start and end (or now if current).
 */
const computeDurationMonths = (startDateStr, endDateStr, isCurrent = false, now = new Date()) => {
    const start = parseIsoDate(startDateStr);
    if (!start) return 0;

    const end = isCurrent ? now : parseIsoDate(endDateStr);
    if (!end || end < start) return 0;

    const months =
        (end.getFullYear() - start.getFullYear()) * 12 +
        (end.getMonth() - start.getMonth());
    return Math.max(0, months);
};

const normalizePosition = (exp = {}, now = new Date()) => {
    const status = String(exp.status || 'previous').toLowerCase();
    const isCurrent = status === 'current';
    const role = cleanString(
        exp.custom_role || exp.roles_dictionary?.name || exp.role_name || exp.role || exp.role_id || '',
        160
    );
    const rawYears = exp.years !== null && exp.years !== undefined && exp.years !== ''
        ? Number(exp.years)
        : null;
    const years = Number.isFinite(rawYears) && rawYears >= 0 ? Math.min(rawYears, 50) : null;
    const startDate = exp.start_date ? String(exp.start_date).split('T')[0] : null;
    const endDate = !isCurrent && exp.end_date ? String(exp.end_date).split('T')[0] : null;

    let computedMonths = computeDurationMonths(startDate, endDate, isCurrent, now);
    if (computedMonths === 0 && years !== null && years > 0) {
        computedMonths = Math.round(years * 12);
    }

    return {
        role: role || 'Unspecified Role',
        status: isCurrent ? 'current' : 'previous',
        years,
        start_date: startDate,
        end_date: endDate,
        computed_months: computedMonths,
    };
};

/**
 * Build a deterministic, verified Career & Goals ground-truth summary from
 * Supabase `profile` + `user_experiences` rows to anchor AI prompts and prevent
 * hallucinated years of experience or fabricated seniority.
 */
const buildCareerProfile = (profile = {}, experiences = [], now = new Date()) => {
    const safeProfile = profile && typeof profile === 'object' ? profile : {};
    const safeExps = Array.isArray(experiences) ? experiences : [];

    const normalized = safeExps
        .filter((e) => e && typeof e === 'object')
        .map((e) => normalizePosition(e, now));

    const currentPositions = normalized.filter((p) => p.status === 'current');
    const pastPositions = normalized.filter((p) => p.status !== 'current');

    const totalMonths = normalized.reduce((sum, pos) => sum + (pos.computed_months || 0), 0);
    const totalVerifiedYears = Math.min(50, Math.round((totalMonths / 12) * 10) / 10);

    const hasAnyPosition = currentPositions.length > 0 || pastPositions.length > 0;
    const isJuniorNoPositions = !hasAnyPosition || totalVerifiedYears === 0;

    let summaryNote;
    if (!hasAnyPosition) {
        summaryNote =
            'Junior / Entry-Level candidate with NO current or past industry positions listed (0 verified years of professional experience). Never claim multi-year professional experience.';
    } else if (totalVerifiedYears === 0) {
        summaryNote =
            'Junior / Early-Career candidate (0 verified years of experience listed in Career & Goals). Do not inflate experience duration.';
    } else {
        summaryNote = `Verified total professional tenure from Career & Goals: ~${totalVerifiedYears} year(s). Do not claim more years than verified here or explicitly stated in the base CV.`;
    }

    return {
        target_roles: cleanString(safeProfile.roles || '', 500),
        current_positions: currentPositions,
        past_positions: pastPositions,
        total_verified_years: totalVerifiedYears,
        is_junior_no_positions: isJuniorNoPositions,
        summary_note: summaryNote,
    };
};

/**
 * Extract only real, non-empty candidate contact fields so AI outreach generators
 * never invent placeholder emails, phone numbers, or GitHub URLs.
 */
const buildCandidateContact = (profile = {}, overrides = {}) => {
    const safeProfile = profile && typeof profile === 'object' ? profile : {};
    const safeOverrides = overrides && typeof overrides === 'object' ? overrides : {};

    return {
        name: cleanString(safeOverrides.name || safeProfile.name || '', 120),
        email: cleanString(safeOverrides.email || safeProfile.email || '', 160),
        phone: cleanString(safeOverrides.phone || safeProfile.phone || '', 60),
        linkedin: cleanString(safeOverrides.linkedin || safeProfile.linkedin || '', 250),
        github: cleanString(
            safeOverrides.github || safeProfile.github || safeProfile.website || '',
            250
        ),
    };
};

module.exports = {
    computeDurationMonths,
    buildCareerProfile,
    buildCandidateContact,
};
