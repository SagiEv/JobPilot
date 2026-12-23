'use strict';

const { z } = require('zod');
const {
    validateEntityName,
    validateInsightLines,
} = require('../utils/inputValidation.util');

const requiredCompanyField = z
    .string({ required_error: 'Company Name is required.' })
    .transform((val, ctx) => {
        const check = validateEntityName(val, { label: 'Company Name', required: true, minLen: 2, maxLen: 120 });
        if (!check.valid) {
            ctx.addIssue({ code: z.ZodIssueCode.custom, message: check.error });
            return z.NEVER;
        }
        return check.value;
    });

const optionalCompanyField = z
    .union([z.string(), z.null()])
    .optional()
    .transform((val, ctx) => {
        if (val === undefined || val === null) return val;
        const check = validateEntityName(val, { label: 'Company Name', required: true, minLen: 2, maxLen: 120 });
        if (!check.valid) {
            ctx.addIssue({ code: z.ZodIssueCode.custom, message: check.error });
            return z.NEVER;
        }
        return check.value;
    });

const optionalStageField = z
    .union([z.string(), z.null()])
    .optional()
    .transform((val, ctx) => {
        if (val === undefined || val === null) return val;
        const check = validateEntityName(val, { label: 'Interview Round / Stage', required: false, minLen: 2, maxLen: 100 });
        if (!check.valid) {
            ctx.addIssue({ code: z.ZodIssueCode.custom, message: check.error });
            return z.NEVER;
        }
        return check.value || null;
    });

const insightLinesField = (label) =>
    z
        .union([z.array(z.string()), z.string(), z.null()])
        .optional()
        .transform((val, ctx) => {
            if (val === undefined || val === null) return val;
            const check = validateInsightLines(val, { label });
            if (!check.valid) {
                ctx.addIssue({ code: z.ZodIssueCode.custom, message: check.error });
                return z.NEVER;
            }
            return Array.isArray(val) ? check.lines : check.lines.join('\n');
        });

const countNonEmptyLines = (val) => {
    if (!val) return 0;
    if (Array.isArray(val)) return val.filter((s) => String(s || '').trim().length > 0).length;
    if (typeof val === 'string') return val.split(/\r?\n/).filter((s) => s.trim().length > 0).length;
    return 0;
};

const sharedOptionalFields = {
    application_id: z.number().int().optional().nullable(),
    role: z.string().optional().nullable(),
    stage: optionalStageField,
    date: z.string().optional().nullable(),
    decision: z.enum(['passed', 'failed']).optional().nullable(),
    keep: insightLinesField('Keep'),
    improve: insightLinesField('Improve'),
    questions: z.string().optional().nullable(),
    feedback: z.string().optional().nullable(),
    interview_date: z.string().optional().nullable(),
    interview_time: z.string().optional().nullable(),
    interview_type: z.string().optional(),
    with_who: z.string().optional(),
    notes: z.string().optional(),
    status: z.string().optional(),
};

const createInterviewSchema = z
    .object({
        company: requiredCompanyField,
        ...sharedOptionalFields,
    })
    .passthrough()
    .superRefine((data, ctx) => {
        if (countNonEmptyLines(data.keep) === 0 && countNonEmptyLines(data.improve) === 0) {
            ctx.addIssue({
                code: z.ZodIssueCode.custom,
                path: ['keep'],
                message: 'Please add at least one valid point in Keep or Improve.',
            });
        }
    });

const updateInterviewSchema = z
    .object({
        company: optionalCompanyField,
        ...sharedOptionalFields,
    })
    .passthrough()
    .superRefine((data, ctx) => {
        // When both keep and improve are present (full form edit), require at least one valid point.
        // Partial updates (e.g. quick decision toggle or link/unlink) omit keep/improve and pass cleanly.
        if (data.keep !== undefined && data.improve !== undefined) {
            if (countNonEmptyLines(data.keep) === 0 && countNonEmptyLines(data.improve) === 0) {
                ctx.addIssue({
                    code: z.ZodIssueCode.custom,
                    path: ['keep'],
                    message: 'Please add at least one valid point in Keep or Improve.',
                });
            }
        }
    });

module.exports = {
    createInterviewSchema,
    updateInterviewSchema,
};
