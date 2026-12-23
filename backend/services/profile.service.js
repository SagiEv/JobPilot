const profileRepository = require('../repositories/profile.repository');
const AppError = require('../utils/AppError');
const { sanitizeCvData } = require('../utils/cvInputGuard.util');
const {
    validateEntityName,
    validateOptionalEmail,
    validateOptionalPhone,
    validateOptionalUrl,
} = require('../utils/inputValidation.util');

const getProfile = async (userId, supabaseClient) => {
    const { data, error } = await profileRepository.findFirstProfile(userId, supabaseClient);

    if (error && error.code !== 'PGRST116') throw new AppError(error.message, error.status || 400, error.code);

    let profile = data || {};

    const { data: experiencesData, error: expError } = await profileRepository.findUserExperiences(userId, supabaseClient);
    if (expError) throw new AppError(expError.message, expError.status || 400, expError.code);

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
        ['cv', (v) => validateEntityName(v, { label: 'CV File Name', required: false, minLen: 2, maxLen: 120 })],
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

    const { data, error } = id
        ? await profileRepository.updateProfile(userId, updateData, supabaseClient)
        : await profileRepository.createProfile(userId, updateData, supabaseClient);

    if (error) throw new AppError(error.message, error.status || 400, error.code);

    if (experiences !== undefined) {
        if (experiences.filter(exp => exp.status === 'current').length > 1) {
            throw new AppError("Only one current experience is allowed.", 400);
        }
        await profileRepository.syncUserExperiences(userId, experiences, supabaseClient);
    }

    return data;
};

module.exports = {
    getProfile,
    upsertProfile
};
