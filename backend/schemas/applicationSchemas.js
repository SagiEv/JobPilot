'use strict';

const { z } = require('zod');
const {
    APPLICATION_STATUSES,
    INTERVIEW_STAGES,
    stripInvisibleAndTrim,
    validateEntityName,
    validateCvFileName,
    validateProseText,
    validateOptionalUrl,
    normalizeApplicationStatus,
    normalizeInterviewStage,
} = require('../utils/inputValidation.util');

const optionalCvFileField = (label = 'CV File Applied') =>
    z
        .union([z.string(), z.null()])
        .optional()
        .transform((val, ctx) => {
            if (val === undefined || val === null) return val;
            const check = validateCvFileName(val, { label, required: false });
            if (!check.valid) {
                ctx.addIssue({ code: z.ZodIssueCode.custom, message: check.error });
                return z.NEVER;
            }
            return check.value;
        });

const optionalTrimmedEntity = ({ label, minLen = 2, maxLen = 120, requireLetter = false }) =>
    z
        .union([z.string(), z.null()])
        .optional()
        .transform((val, ctx) => {
            if (val === undefined || val === null) return val;
            const check = validateEntityName(val, { label, required: false, minLen, maxLen, requireLetter });
            if (!check.valid) {
                ctx.addIssue({ code: z.ZodIssueCode.custom, message: check.error });
                return z.NEVER;
            }
            return check.value;
        });

const requiredTrimmedEntity = ({ label, minLen = 2, maxLen = 120, requireLetter = false }) =>
    z.string({ required_error: `${label} is required.` }).transform((val, ctx) => {
        const check = validateEntityName(val, { label, required: true, minLen, maxLen, requireLetter });
        if (!check.valid) {
            ctx.addIssue({ code: z.ZodIssueCode.custom, message: check.error });
            return z.NEVER;
        }
        return check.value;
    });

const optionalUrlField = (label) =>
    z
        .union([z.string(), z.null()])
        .optional()
        .transform((val, ctx) => {
            if (val === undefined || val === null) return val;
            const check = validateOptionalUrl(val, { label });
            if (!check.valid) {
                ctx.addIssue({ code: z.ZodIssueCode.custom, message: check.error });
                return z.NEVER;
            }
            return check.value;
        });

const statusField = z
    .string()
    .optional()
    .transform((val, ctx) => {
        if (val === undefined) return undefined;
        const canonical = normalizeApplicationStatus(val);
        if (!canonical) {
            ctx.addIssue({
                code: z.ZodIssueCode.custom,
                message: `Invalid status. Allowed values: ${APPLICATION_STATUSES.join(', ')}.`,
            });
            return z.NEVER;
        }
        return canonical;
    });

const stageField = z
    .union([z.string(), z.null()])
    .optional()
    .transform((val, ctx) => {
        if (val === undefined || val === null) return val;
        const canonical = normalizeInterviewStage(val);
        if (canonical === null) {
            ctx.addIssue({
                code: z.ZodIssueCode.custom,
                message: `Invalid stage. Choose a valid stage or leave blank ("No Stage"). Allowed stages: ${INTERVIEW_STAGES.join(', ')}.`,
            });
            return z.NEVER;
        }
        return canonical;
    });

const optionalDescriptionField = z
    .union([z.string(), z.null()])
    .optional()
    .transform((val, ctx) => {
        if (val === undefined || val === null) return val;
        const check = validateProseText(val, { label: 'Description', required: false, minLen: 10, maxLen: 20000 });
        if (!check.valid) {
            ctx.addIssue({ code: z.ZodIssueCode.custom, message: check.error });
            return z.NEVER;
        }
        return check.value;
    });

const optionalNotesField = z
    .union([z.string(), z.null()])
    .optional()
    .transform((val) => (val === undefined || val === null ? val : stripInvisibleAndTrim(val)));

const createApplicationSchema = z
    .object({
        company: requiredTrimmedEntity({ label: 'Company', minLen: 2, maxLen: 120 }),
        role_id: optionalTrimmedEntity({ label: 'Role ID / Title', minLen: 2, maxLen: 200 }),
        role: optionalTrimmedEntity({ label: 'Role', minLen: 2, maxLen: 200 }),
        position: optionalTrimmedEntity({ label: 'Position', minLen: 2, maxLen: 200 }),
        date: z.union([z.string(), z.null()]).optional(),
        status: statusField,
        stage: stageField,
        link: optionalUrlField('Job Link'),
        url: optionalUrlField('Job Link'),
        info: optionalDescriptionField,
        referal: optionalTrimmedEntity({ label: 'Referral Name', minLen: 2, maxLen: 120, requireLetter: true }),
        location: optionalTrimmedEntity({ label: 'Location', minLen: 2, maxLen: 120, requireLetter: true }),
        cv_file: optionalCvFileField('CV File Applied'),
        notes: optionalNotesField,
        salary_range: z.union([z.string(), z.null()]).optional(),
        color: z.union([z.string(), z.null()]).optional(),
    })
    .passthrough()
    .superRefine((data, ctx) => {
        const hasRole = Boolean(
            (data.role_id && data.role_id.length > 0) ||
            (data.role && data.role.length > 0) ||
            (data.position && data.position.length > 0)
        );
        if (!hasRole) {
            ctx.addIssue({
                code: z.ZodIssueCode.custom,
                path: ['role_id'],
                message: 'Role ID / Title is required.',
            });
        }
    });

const updateApplicationSchema = z
    .object({
        company: optionalTrimmedEntity({ label: 'Company', minLen: 2, maxLen: 120 }),
        role_id: optionalTrimmedEntity({ label: 'Role ID / Title', minLen: 2, maxLen: 200 }),
        role: optionalTrimmedEntity({ label: 'Role', minLen: 2, maxLen: 200 }),
        position: optionalTrimmedEntity({ label: 'Position', minLen: 2, maxLen: 200 }),
        date: z.union([z.string(), z.null()]).optional(),
        event_date: z.union([z.string(), z.null()]).optional(),
        conflict_resolution: z.enum(['keep_both', 'overwrite']).optional().nullable(),
        status: statusField,
        stage: stageField,
        link: optionalUrlField('Job Link'),
        url: optionalUrlField('Job Link'),
        info: optionalDescriptionField,
        referal: optionalTrimmedEntity({ label: 'Referral Name', minLen: 2, maxLen: 120, requireLetter: true }),
        location: optionalTrimmedEntity({ label: 'Location', minLen: 2, maxLen: 120, requireLetter: true }),
        cv_file: optionalCvFileField('CV File Applied'),
        notes: optionalNotesField,
        with_who: optionalTrimmedEntity({ label: 'With who', minLen: 2, maxLen: 120, requireLetter: true }),
        rejection_reason: optionalNotesField,
        automatic_rejection: z.boolean().optional(),
        salary_range: z.union([z.string(), z.null()]).optional(),
        color: z.union([z.string(), z.null()]).optional(),
    })
    .passthrough();

module.exports = {
    createApplicationSchema,
    updateApplicationSchema,
};
