'use strict';

const cvVersionsRepo = require('../repositories/cvVersions.repository');
const profileRepo = require('../repositories/profile.repository');
const AppError = require('../utils/AppError');
const logger = require('../utils/logger');
const {
    parsePdfBuffer,
    parseDocxBuffer,
    parsePdfTextToCvData,
    extractPersonalInfoHints,
} = require('../utils/cvPdfParser.util');
const {
    MAX_VERSION_NAME_LEN,
    validatePdfBuffer,
    validateCvFileBuffer,
    validateExtractedCvText,
    sanitizeCvData,
} = require('../utils/cvInputGuard.util');
const { validateCvFileName } = require('../utils/inputValidation.util');

const MAX_CV_VERSIONS = 10;

const EMPTY_CV_DATA = () => ({
    summary: '',
    technicalSkills: '',
    education: '',
    projects: '',
    experience: '',
    additionalInformation: '',
});

const isCvDataEmpty = (cvData) => {
    if (!cvData || typeof cvData !== 'object') return true;
    const contentKeys = ['summary', 'technicalSkills', 'education', 'projects', 'experience', 'additionalInformation'];
    return !contentKeys.some(
        (key) => typeof cvData[key] === 'string' && cvData[key].replace(/<[^>]+>/g, '').replace(/&nbsp;/gi, ' ').trim().length > 0
    );
};

const isUntouchedEmptyPlaceholder = (version) => {
    if (!version || version._fallback) return false;
    return version.source === 'manual' && isCvDataEmpty(version.cvData);
};

const sanitizeVersionName = (name, fallback = 'Main_CV.pdf') => {
    const cleaned = String(name || '')
        .trim()
        .replace(/[\\/:*?"<>|]+/g, '_')
        .trim()
        .slice(0, MAX_VERSION_NAME_LEN);
    return cleaned || fallback;
};

/**
 * Resolves a clean initial version name for an imported CV file.
 * Never rejects a valid CV upload because of an invalid OS filename (e.g. "x.pdf", "1.docx", "____.pdf"):
 * falls back cleanly to "CV.pdf" / "CV.docx" (which is then deduplicated via resolveUniqueVersionName).
 */
const resolveImportedVersionName = (rawName, format = 'pdf') => {
    const fallback = format === 'docx' ? 'CV.docx' : 'CV.pdf';
    const cleaned = sanitizeVersionName(rawName, '');
    if (!cleaned) return fallback;
    const check = validateCvFileName(cleaned, { label: 'CV File Name', required: true });
    return check.valid ? cleaned : fallback;
};

const splitNameExtension = (filename = '') => {
    const match = String(filename).match(/^(.*?)(\.(?:pdf|docx?))$/i);
    if (match && match[1]) {
        return { stem: match[1], ext: match[2] };
    }
    return { stem: String(filename), ext: '' };
};

const resolveUniqueVersionName = (desiredName, existingVersions = [], excludeId = null) => {
    const cleaned = sanitizeVersionName(desiredName, 'Main_CV.pdf');
    const used = new Set(
        (existingVersions || [])
            .filter((v) => v && v.id !== excludeId)
            .map((v) => sanitizeVersionName(v.name, '').toLowerCase())
            .filter(Boolean)
    );

    if (!used.has(cleaned.toLowerCase())) {
        return cleaned;
    }

    const { stem, ext } = splitNameExtension(cleaned);
    const baseStem = stem.replace(/\s+\(\d+\)$/, '').trim() || stem;

    for (let counter = 1; counter <= 1000; counter++) {
        const suffix = ` (${counter})`;
        const maxStemLen = Math.max(1, MAX_VERSION_NAME_LEN - suffix.length - ext.length);
        const candidate = `${baseStem.slice(0, maxStemLen).trimEnd()}${suffix}${ext}`;
        if (!used.has(candidate.toLowerCase())) {
            return candidate;
        }
    }

    return cleaned;
};

const isTableMissingError = (error) => {
    if (!error) return false;
    const code = String(error.code || '');
    const msg = String(error.message || '').toLowerCase();
    return (
        code === '42P01' ||
        code === 'PGRST205' ||
        msg.includes('cv_versions') && (msg.includes('does not exist') || msg.includes('schema cache'))
    );
};

const toClientVersion = (row) => ({
    id: row.id,
    name: row.name,
    cvData: row.cv_data || EMPTY_CV_DATA(),
    isDefault: Boolean(row.is_default),
    source: row.source || 'manual',
    sourceMeta: row.source_meta || null,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
});

const mirrorDefaultToProfile = async (userId, name, cvData, client) => {
    try {
        const { data: existing } = await profileRepo.findFirstProfile(userId, client);
        if (existing) {
            await profileRepo.updateProfile(userId, { cv: name, cv_data: cvData }, client);
        } else if (typeof profileRepo.createProfile === 'function') {
            await profileRepo.createProfile(userId, { cv: name, cv_data: cvData }, client);
        }
    } catch (err) {
        logger.warn({ err: err.message, userId }, '[cvVersions] Failed to mirror default version to profile');
    }
};

const seedDefaultFromProfile = async (userId, client) => {
    const { data: profile } = await profileRepo.findFirstProfile(userId, client);
    const defaultName = sanitizeVersionName(
        profile?.cv,
        `${(profile?.name || 'Main').replace(/\s+/g, '_')}_CV.pdf`
    );
    const initialCvData = profile?.cv_data && typeof profile.cv_data === 'object'
        ? profile.cv_data
        : EMPTY_CV_DATA();

    const { data: seeded, error } = await cvVersionsRepo.create(
        userId,
        {
            name: defaultName,
            cv_data: initialCvData,
            is_default: true,
            source: 'manual',
        },
        client
    );

    if (error) {
        if (isTableMissingError(error)) {
            return [{
                id: 'profile-fallback',
                name: defaultName,
                cvData: initialCvData,
                isDefault: true,
                source: 'manual',
                sourceMeta: null,
                createdAt: null,
                updatedAt: null,
                _fallback: true,
            }];
        }
        throw new AppError(error.message, 400);
    }

    return [toClientVersion(seeded)];
};

const listVersions = async (userId, client) => {
    const { data, error } = await cvVersionsRepo.findAllByUser(userId, client);
    if (error) {
        if (isTableMissingError(error)) {
            const { data: profile } = await profileRepo.findFirstProfile(userId, client);
            return [{
                id: 'profile-fallback',
                name: sanitizeVersionName(profile?.cv, 'Main_CV.pdf'),
                cvData: profile?.cv_data || EMPTY_CV_DATA(),
                isDefault: true,
                source: 'manual',
                sourceMeta: null,
                createdAt: null,
                updatedAt: null,
                _fallback: true,
            }];
        }
        throw new AppError(error.message, 400);
    }

    if (!data || data.length === 0) {
        return await seedDefaultFromProfile(userId, client);
    }

    return data.map(toClientVersion);
};

const getDefaultVersion = async (userId, client) => {
    const { data, error } = await cvVersionsRepo.findDefaultByUser(userId, client);
    if (error) {
        if (isTableMissingError(error)) return null;
        throw new AppError(error.message, 400);
    }
    if (data) return toClientVersion(data);

    const all = await listVersions(userId, client);
    return all.find((v) => v.isDefault) || all[0] || null;
};

const getVersionOrDefault = async (userId, versionId, client) => {
    if (versionId && versionId !== 'profile-fallback') {
        const { data, error } = await cvVersionsRepo.findById(userId, versionId, client);
        if (!error && data) {
            return toClientVersion(data);
        }
    }
    return await getDefaultVersion(userId, client);
};

const createVersion = async (userId, payload = {}, client) => {
    const {
        name,
        mode = 'blank', // 'blank' | 'clone' | 'tailored'
        sourceVersionId = null,
        cvData = null,
        setAsDefault = false,
        source = null,
        sourceMeta = null,
        replaceVersionId = null,
    } = payload;

    const existing = await listVersions(userId, client);
    if (existing.some((v) => v._fallback)) {
        throw new AppError(
            'CV versioning table is not migrated yet. Run backend/migrations/005_add_cv_versions.sql in Supabase.',
            503
        );
    }

    let resolvedCvData = EMPTY_CV_DATA();
    let resolvedSource = source || 'manual';

    if (mode === 'clone' && sourceVersionId) {
        const src = existing.find((v) => v.id === sourceVersionId);
        if (!src) throw new AppError('Source CV version not found.', 404);
        resolvedCvData = sanitizeCvData({ ...src.cvData });
        resolvedSource = source || 'cloned';
    } else if (cvData && typeof cvData === 'object') {
        resolvedCvData = { ...EMPTY_CV_DATA(), ...sanitizeCvData(cvData) };
        resolvedSource = source || (mode === 'tailored' ? 'tailored' : 'manual');
    }

    const isImported = mode === 'imported' || source === 'imported';
    let validatedName = null;
    if (name !== undefined && name !== null && String(name).trim() !== '') {
        const cleanedInput = sanitizeVersionName(name, '');
        const nameCheck = validateCvFileName(cleanedInput, { label: 'CV File Name', required: true });
        if (!nameCheck.valid) {
            if (isImported) {
                validatedName = /\.docx$/i.test(String(name)) ? 'CV.docx' : 'CV.pdf';
            } else {
                throw new AppError(nameCheck.error, 400, 'INVALID_CV_NAME');
            }
        } else {
            validatedName = cleanedInput;
        }
    }

    // Replace existing version path (allowed even when at MAX_CV_VERSIONS)
    if (replaceVersionId) {
        const target = existing.find((v) => v.id === replaceVersionId);
        if (!target) throw new AppError('Target CV version to replace not found.', 404);
        const rawNextName = validatedName || target.name;
        const nextName = resolveUniqueVersionName(rawNextName, existing, replaceVersionId);
        return await updateVersion(
            userId,
            replaceVersionId,
            {
                name: nextName,
                cvData: resolvedCvData,
                source: resolvedSource,
                sourceMeta,
                setAsDefault: Boolean(setAsDefault),
            },
            client
        );
    }

    if (existing.length >= MAX_CV_VERSIONS) {
        throw new AppError(
            `Maximum of ${MAX_CV_VERSIONS} CV versions reached. Delete or replace an existing version first.`,
            400,
            'MAX_VERSIONS_REACHED'
        );
    }

    const baseName = validatedName || `CV_Version_${existing.length + 1}.pdf`;
    const versionName = resolveUniqueVersionName(baseName, existing);
    const makeDefault = Boolean(setAsDefault) || existing.length === 0;

    if (makeDefault) {
        await cvVersionsRepo.clearDefaultForUser(userId, client);
    }

    const { data: created, error } = await cvVersionsRepo.create(
        userId,
        {
            name: versionName,
            cv_data: resolvedCvData,
            is_default: makeDefault,
            source: resolvedSource,
            source_meta: sourceMeta || null,
        },
        client
    );

    if (error) throw new AppError(error.message, 400);

    if (makeDefault) {
        await mirrorDefaultToProfile(userId, versionName, resolvedCvData, client);
    }

    return toClientVersion(created);
};

const fillEmptyProfileFields = async (userId, hints = {}, client) => {
    if (!hints || Object.keys(hints).length === 0) return [];
    try {
        const { data: existing } = await profileRepo.findFirstProfile(userId, client);
        const patch = {};
        const filledLabels = [];

        if (hints.name && !String(existing?.name || '').trim()) {
            patch.name = hints.name;
            filledLabels.push('Full Name');
        }
        if (hints.email && !String(existing?.email || '').trim()) {
            patch.email = hints.email;
            filledLabels.push('Email');
        }
        if (hints.phone && !String(existing?.phone || '').trim()) {
            patch.phone = hints.phone;
            filledLabels.push('Phone');
        }
        if (hints.linkedin && !String(existing?.linkedin || '').trim()) {
            patch.linkedin = hints.linkedin;
            filledLabels.push('LinkedIn');
        }
        // Note: `profile` DB column for GitHub URL is `website` (mapped to `github` by profile.service)
        if (hints.github && !String(existing?.website || '').trim()) {
            patch.website = hints.github;
            filledLabels.push('GitHub');
        }

        if (Object.keys(patch).length > 0) {
            const res = existing
                ? await profileRepo.updateProfile(userId, patch, client)
                : await profileRepo.createProfile(userId, patch, client);
            if (res?.error) {
                logger.warn({ err: res.error.message, userId }, '[cvVersions] Failed to prefill empty profile fields');
                return [];
            }
        }
        return filledLabels;
    } catch (err) {
        logger.warn({ err: err.message, userId }, '[cvVersions] Failed to prefill empty profile fields');
        return [];
    }
};

const importCvFileVersion = async (userId, file, options = {}, client) => {
    const format = validateCvFileBuffer(file);

    let parsedText = '';
    let parsedLinks = [];
    try {
        const parsed = format === 'docx'
            ? await parseDocxBuffer(file.buffer)
            : await parsePdfBuffer(file.buffer);
        parsedText = parsed?.text || '';
        parsedLinks = Array.isArray(parsed?.links) ? parsed.links : [];
    } catch (_err) {
        const label = format === 'docx' ? 'DOCX' : 'PDF';
        throw new AppError(`Failed to parse uploaded ${label} file. Please ensure it is a valid ${label}.`, 400);
    }

    validateExtractedCvText(parsedText);
    const cvData = parsePdfTextToCvData(parsedText);
    const personalInfoHints = extractPersonalInfoHints(parsedText, parsedLinks);
    const defaultName = resolveImportedVersionName(options.name || file.originalname, format);

    let effectiveReplaceId = options.replaceVersionId || null;
    let effectiveSetAsDefault = options.setAsDefault === true || options.setAsDefault === 'true';
    if (!effectiveReplaceId && effectiveSetAsDefault) {
        const existing = await listVersions(userId, client);
        if (existing.length === 1 && isUntouchedEmptyPlaceholder(existing[0])) {
            effectiveReplaceId = existing[0].id;
        }
    }

    const created = await createVersion(
        userId,
        {
            name: defaultName,
            mode: 'imported',
            cvData,
            source: 'imported',
            setAsDefault: effectiveSetAsDefault,
            replaceVersionId: effectiveReplaceId,
        },
        client
    );

    const shouldFillProfile = options.fillEmptyProfile !== false && options.fillEmptyProfile !== 'false';
    const filledProfileFields = shouldFillProfile
        ? await fillEmptyProfileFields(userId, personalInfoHints, client)
        : [];

    return {
        ...created,
        personalInfoHints,
        filledProfileFields,
    };
};

const importPdfVersion = async (userId, file, options = {}, client) => {
    validatePdfBuffer(file);

    let parsedText = '';
    let parsedLinks = [];
    try {
        const pdfData = await parsePdfBuffer(file.buffer);
        parsedText = pdfData?.text || '';
        parsedLinks = Array.isArray(pdfData?.links) ? pdfData.links : [];
    } catch (_err) {
        throw new AppError('Failed to parse uploaded PDF file. Please ensure it is a valid PDF.', 400);
    }

    validateExtractedCvText(parsedText);
    const cvData = parsePdfTextToCvData(parsedText);
    const personalInfoHints = extractPersonalInfoHints(parsedText, parsedLinks);
    const defaultName = resolveImportedVersionName(options.name || file.originalname, 'pdf');

    let effectiveReplaceId = options.replaceVersionId || null;
    let effectiveSetAsDefault = options.setAsDefault === true || options.setAsDefault === 'true';
    if (!effectiveReplaceId && effectiveSetAsDefault) {
        const existing = await listVersions(userId, client);
        if (existing.length === 1 && isUntouchedEmptyPlaceholder(existing[0])) {
            effectiveReplaceId = existing[0].id;
        }
    }

    const created = await createVersion(
        userId,
        {
            name: defaultName,
            mode: 'imported',
            cvData,
            source: 'imported',
            setAsDefault: effectiveSetAsDefault,
            replaceVersionId: effectiveReplaceId,
        },
        client
    );

    const shouldFillProfile = options.fillEmptyProfile !== false && options.fillEmptyProfile !== 'false';
    const filledProfileFields = shouldFillProfile
        ? await fillEmptyProfileFields(userId, personalInfoHints, client)
        : [];

    return {
        ...created,
        personalInfoHints,
        filledProfileFields,
    };
};

const updateVersion = async (userId, versionId, patch = {}, client) => {
    const { data: current, error: fetchErr } = await cvVersionsRepo.findById(userId, versionId, client);
    if (fetchErr || !current) {
        throw new AppError('CV version not found.', 404);
    }

    const dbPatch = {};
    if (patch.name !== undefined) {
        const nameCheck = validateCvFileName(patch.name, { label: 'CV File Name', required: true });
        if (!nameCheck.valid) {
            throw new AppError(nameCheck.error, 400, 'INVALID_CV_NAME');
        }
        dbPatch.name = sanitizeVersionName(nameCheck.value, current.name);
    }
    if (patch.cvData !== undefined && typeof patch.cvData === 'object') {
        dbPatch.cv_data = sanitizeCvData(patch.cvData);
    }
    if (patch.source !== undefined) {
        dbPatch.source = patch.source;
    }
    if (patch.sourceMeta !== undefined) {
        dbPatch.source_meta = patch.sourceMeta;
    }

    let becomingDefault = Boolean(patch.setAsDefault) && !current.is_default;
    if (becomingDefault) {
        await cvVersionsRepo.clearDefaultForUser(userId, client);
        dbPatch.is_default = true;
    }

    const { data: updated, error } = await cvVersionsRepo.updateById(userId, versionId, dbPatch, client);
    if (error) throw new AppError(error.message, 400);

    if (updated.is_default) {
        await mirrorDefaultToProfile(userId, updated.name, updated.cv_data, client);
    }

    return toClientVersion(updated);
};

const setDefaultVersion = async (userId, versionId, client) => {
    const { data: target, error: fetchErr } = await cvVersionsRepo.findById(userId, versionId, client);
    if (fetchErr || !target) {
        throw new AppError('CV version not found.', 404);
    }

    if (!target.is_default) {
        await cvVersionsRepo.clearDefaultForUser(userId, client);
        const { data: updated, error } = await cvVersionsRepo.updateById(
            userId,
            versionId,
            { is_default: true },
            client
        );
        if (error) throw new AppError(error.message, 400);
        await mirrorDefaultToProfile(userId, updated.name, updated.cv_data, client);
        return toClientVersion(updated);
    }

    await mirrorDefaultToProfile(userId, target.name, target.cv_data, client);
    return toClientVersion(target);
};

const deleteVersion = async (userId, versionId, client) => {
    const all = await listVersions(userId, client);
    const target = all.find((v) => v.id === versionId);
    if (!target) {
        throw new AppError('CV version not found.', 404);
    }
    if (all.length <= 1) {
        throw new AppError('Cannot delete your only CV version.', 400);
    }

    const { error } = await cvVersionsRepo.deleteById(userId, versionId, client);
    if (error) throw new AppError(error.message, 400);

    let newDefaultId = null;
    if (target.isDefault) {
        const remaining = all.filter((v) => v.id !== versionId);
        if (remaining.length > 0) {
            const promoted = await setDefaultVersion(userId, remaining[0].id, client);
            newDefaultId = promoted.id;
        }
    }

    return { deletedId: versionId, newDefaultId };
};

module.exports = {
    MAX_CV_VERSIONS,
    resolveUniqueVersionName,
    resolveImportedVersionName,
    listVersions,
    getDefaultVersion,
    getVersionOrDefault,
    createVersion,
    importPdfVersion,
    importCvFileVersion,
    updateVersion,
    setDefaultVersion,
    deleteVersion,
};
