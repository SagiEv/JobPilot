const profileRepository = require('../repositories/profile.repository');
const rolesRepository = require('../repositories/roles.repository');
const AppError = require('../utils/AppError');
const { sanitizeCvData } = require('../utils/cvInputGuard.util');
const {
    validateEntityName,
    validateCvFileName,
    validateOptionalEmail,
    validateOptionalPhone,
    validateOptionalUrl,
} = require('../utils/inputValidation.util');

const MAX_PAST_POSITIONS = 5;

const validateAndNormalizeExperiences = async (experiences, supabaseClient) => {
    if (!Array.isArray(experiences)) {
        throw new AppError('Experiences must be a list.', 400, 'INVALID_EXPERIENCES');
    }

    if (experiences.filter((exp) => exp?.status === 'current').length > 1) {
        throw new AppError('Only one current experience is allowed.', 400);
    }

    if (experiences.filter((exp) => exp?.status === 'previous').length > MAX_PAST_POSITIONS) {
        throw new AppError(
            `You can add up to ${MAX_PAST_POSITIONS} past positions.`,
            400,
            'MAX_PAST_POSITIONS_EXCEEDED'
        );
    }

    const needsRoleLookup = experiences.some(
        (exp) => exp && (typeof exp.custom_role === 'string' || typeof exp.role_name === 'string')
    );

    let roleByLowerName = new Map();
    if (needsRoleLookup && supabaseClient && typeof rolesRepository.findAll === 'function') {
        try {
            const { data: rolesData } = await rolesRepository.findAll(supabaseClient);
            for (const r of rolesData || []) {
                if (r?.id != null && r?.name && r.category !== 'tag') {
                    roleByLowerName.set(String(r.name).trim().toLowerCase(), r.id);
                }
            }
        } catch {
            // Non-fatal: fall back to storing custom_role directly
        }
    }

    return experiences.map((exp) => {
        if (!exp || typeof exp !== 'object') {
            throw new AppError('Invalid experience entry.', 400, 'INVALID_EXPERIENCE');
        }

        const status = exp.status === 'current' ? 'current' : 'previous';

        if (exp.years !== undefined && exp.years !== null && exp.years !== '') {
            const yrs = Number(exp.years);
            if (!Number.isFinite(yrs) || yrs < 0 || yrs > 50) {
                throw new AppError('Years of experience must be between 0 and 50.', 400, 'INVALID_EXPERIENCE_YEARS');
            }
        }

        if (status === 'previous' && exp.start_date && exp.end_date && String(exp.end_date) < String(exp.start_date)) {
            throw new AppError('End date cannot be before start date.', 400, 'INVALID_EXPERIENCE_DATES');
        }

        const hasRawText = typeof exp.custom_role === 'string' || typeof exp.role_name === 'string';
        if (hasRawText) {
            const rawTitle = typeof exp.role_name === 'string' ? exp.role_name : exp.custom_role;
            const check = validateEntityName(rawTitle, {
                label: 'Position',
                required: true,
                minLen: 2,
                maxLen: 80,
                requireLetter: true,
            });
            if (!check.valid) {
                throw new AppError(check.error, 400, 'INVALID_EXPERIENCE_ROLE');
            }
            const matchedId = roleByLowerName.get(check.value.toLowerCase()) || null;
            return {
                ...exp,
                status,
                role_id: matchedId,
                custom_role: matchedId ? null : check.value,
            };
        }

        const hasValidRoleId = Number.isInteger(Number(exp.role_id)) && Number(exp.role_id) > 0;
        if (!hasValidRoleId) {
            throw new AppError('Position is required.', 400, 'INVALID_EXPERIENCE_ROLE');
        }

        return exp;
    });
};

const getProfile = async (userId, supabaseClient, { includeCvData = true } = {}) => {
    const [profileRes, experiencesRes] = await Promise.all([
        profileRepository.findFirstProfile(userId, supabaseClient, { includeCvData }),
        profileRepository.findUserExperiences(userId, supabaseClient),
    ]);

    const { data, error } = profileRes || {};
    if (error && error.code !== 'PGRST116') throw new AppError(error.message, error.status || 400, error.code);

    const { data: experiencesData, error: expError } = experiencesRes || {};
    if (expError) throw new AppError(expError.message, expError.status || 400, expError.code);

    const profile = data ? { ...data } : {};
    profile.experiences = experiencesData || [];

    // Transformation logic
    if (profile.cv_data) {
        profile.cvData = profile.cv_data;
        delete profile.cv_data;
    }
    if (profile.website) {
        profile.github = profile.website;
    }

    return profile;
};

const upsertProfile = async (userId, payload, supabaseClient) => {
    const { id, experiences, ...updateData } = payload;

    // Mapping frontend keys to database keys
    if ('cvData' in updateData) {
        updateData.cv_data = sanitizeCvData(updateData.cvData);
        delete updateData.cvData;
    }
    if ('github' in updateData) {
        updateData.website = updateData.github;
        delete updateData.github;
    }

    // Validate & trim optional personal info fields when provided
    const personalChecks = [
        ['name', (v) => validateEntityName(v, { label: 'Full Name', required: false, minLen: 2, maxLen: 120, requireLetter: true })],
        ['email', (v) => validateOptionalEmail(v, { label: 'Email Address' })],
        ['phone', (v) => validateOptionalPhone(v, { label: 'Phone' })],
        ['linkedin', (v) => validateOptionalUrl(v, { label: 'LinkedIn URL' })],
        ['website', (v) => validateOptionalUrl(v, { label: 'GitHub URL' })],
        ['cv', (v) => validateCvFileName(v, { label: 'CV File Name', required: false })],
    ];
    for (const [field, validator] of personalChecks) {
        if (field in updateData && typeof updateData[field] === 'string') {
            const check = validator(updateData[field]);
            if (!check.valid) {
                throw new AppError(check.error, 400, 'INVALID_PROFILE_FIELD');
            }
            updateData[field] = check.value;
        }
    }

    let normalizedExperiences;
    if (experiences !== undefined) {
        normalizedExperiences = await validateAndNormalizeExperiences(experiences, supabaseClient);
    }

    const hasProfileFieldUpdates = Object.keys(updateData).length > 0;
    let data = null;

    if (hasProfileFieldUpdates || !id) {
        const res = id
            ? await profileRepository.updateProfile(userId, updateData, supabaseClient)
            : await profileRepository.createProfile(userId, updateData, supabaseClient);
        if (res?.error) throw new AppError(res.error.message, res.error.status || 400, res.error.code);
        data = res?.data ?? null;
    } else {
        data = { id };
    }

    if (normalizedExperiences !== undefined) {
        await profileRepository.syncUserExperiences(userId, normalizedExperiences, supabaseClient);
    }

    return data;
};

module.exports = {
    MAX_PAST_POSITIONS,
    getProfile,
    upsertProfile
};
