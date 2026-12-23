'use strict';

const { z } = require('zod');
const {
    validateEntityName,
    validateOptionalEmail,
    validateOptionalPhone,
    validateOptionalUrl,
    stripInvisibleAndTrim,
} = require('../utils/inputValidation.util');

const requiredNameField = z
    .string({ required_error: 'Name is required.' })
    .transform((val, ctx) => {
        const check = validateEntityName(val, { label: 'Name', required: true, minLen: 2, maxLen: 120, requireLetter: true });
        if (!check.valid) {
            ctx.addIssue({ code: z.ZodIssueCode.custom, message: check.error });
            return z.NEVER;
        }
        return check.value;
    });

const optionalEntityField = ({ label, minLen = 2, maxLen = 120, requireLetter = false }) =>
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

const optionalEmailField = z
    .union([z.string(), z.null()])
    .optional()
    .transform((val, ctx) => {
        if (val === undefined || val === null) return val;
        const check = validateOptionalEmail(val, { label: 'Email' });
        if (!check.valid) {
            ctx.addIssue({ code: z.ZodIssueCode.custom, message: check.error });
            return z.NEVER;
        }
        return check.value;
    });

const optionalPhoneField = z
    .union([z.string(), z.null()])
    .optional()
    .transform((val, ctx) => {
        if (val === undefined || val === null) return val;
        const check = validateOptionalPhone(val, { label: 'Phone' });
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

const sharedContactFields = {
    email: optionalEmailField,
    phone: optionalPhoneField,
    company: optionalEntityField({ label: 'Company', minLen: 2, maxLen: 120 }),
    role: optionalEntityField({ label: 'Role', minLen: 2, maxLen: 120 }),
    relation: optionalEntityField({ label: 'Relation', minLen: 2, maxLen: 80, requireLetter: true }),
    connected_by: optionalEntityField({ label: 'Connected By', minLen: 2, maxLen: 120, requireLetter: true }),
    notes: z
        .union([z.string(), z.null()])
        .optional()
        .transform((val) => (val === undefined || val === null ? val : stripInvisibleAndTrim(val))),
    linkedin: optionalUrlField('LinkedIn'),
    link: optionalUrlField('Careers Link'),
    application_id: z.number().int().optional().nullable(),
};

const createContactSchema = z
    .object({
        name: requiredNameField,
        allowDuplicate: z.boolean().optional(),
        ...sharedContactFields,
    })
    .passthrough();

const updateContactSchema = z
    .object({
        name: z
            .union([z.string(), z.null()])
            .optional()
            .transform((val, ctx) => {
                if (val === undefined || val === null) return val;
                const check = validateEntityName(val, { label: 'Name', required: true, minLen: 2, maxLen: 120, requireLetter: true });
                if (!check.valid) {
                    ctx.addIssue({ code: z.ZodIssueCode.custom, message: check.error });
                    return z.NEVER;
                }
                return check.value;
            }),
        ...sharedContactFields,
    })
    .passthrough();

module.exports = {
    createContactSchema,
    updateContactSchema,
};
