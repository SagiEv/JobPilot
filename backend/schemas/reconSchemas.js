'use strict';

const { z } = require('zod');

const ALLOWED_RECON_SOURCES = ['theworker'];
const CONTROL_CHARS_RE = /[\x00-\x1F\x7F]/g;
const MULTILINE_CONTROL_CHARS_RE = /[\x00-\x08\x0B\x0C\x0E-\x1F\x7F]/g;
const SAFE_THEWORKER_PATH_RE = /^\/company\/(?:interviews|reviews)\/[^\x00-\x1F\x7F\\<>?#"]+$/;
const SAFE_SOURCE_NAME_RE = /^[a-z0-9_-]{1,32}$/i;

const sanitizeSingleLine = (val) =>
    String(val || '')
        .replace(CONTROL_CHARS_RE, ' ')
        .replace(/\s+/g, ' ')
        .trim();

const sanitizeMultiline = (val) =>
    String(val || '')
        .replace(MULTILINE_CONTROL_CHARS_RE, '')
        .trim();

const reconTargetSchema = z
    .object({
        source: z.enum(ALLOWED_RECON_SOURCES).default('theworker'),
        sourceId: z
            .string({ required_error: 'Target sourceId is required.' })
            .trim()
            .min(1, 'Target sourceId is required.')
            .max(300, 'Target sourceId is too long.')
            .refine((v) => !v.includes('..') && !/^https?:\/\//i.test(v), {
                message: 'Invalid company target path.',
            })
            .refine((v) => SAFE_THEWORKER_PATH_RE.test(v), {
                message: 'Invalid company target path format.',
            }),
        displayName: z
            .string()
            .max(150, 'Display name is too long.')
            .transform(sanitizeSingleLine)
            .optional(),
        startPage: z.number().int().min(1).max(50).optional(),
    })
    .strict();

const applicationIdSchema = z
    .union([
        z.number().int().positive().max(Number.MAX_SAFE_INTEGER),
        z.string().trim().regex(/^\d{1,19}$/, 'Invalid applicationId format.'),
    ])
    .optional()
    .nullable();

const gatherReconSchema = z
    .object({
        applicationId: applicationIdSchema,
        roleTitle: z
            .string()
            .max(150, 'Role title must be 150 characters or fewer.')
            .transform(sanitizeSingleLine)
            .optional()
            .nullable(),
        jobInfo: z
            .string()
            .max(20000, 'Job info must be 20,000 characters or fewer.')
            .transform(sanitizeMultiline)
            .optional()
            .nullable(),
        forceRefresh: z.boolean().optional().default(false),
        startPage: z.number().int().min(1).max(50).optional().default(1),
        maxPages: z.number().int().min(1).max(20).optional().default(20),
        targets: z
            .array(reconTargetSchema)
            .min(1, 'Select at least one company target to run recon.')
            .max(5, 'You can run recon on at most 5 company listings at once.')
            .transform((list) => {
                const seen = new Set();
                return list.filter((item) => {
                    const key = `${item.source}:${item.sourceId}`;
                    if (seen.has(key)) return false;
                    seen.add(key);
                    return true;
                });
            }),
    })
    .strict();

const suggestReconQuerySchema = z.object({
    q: z
        .string()
        .max(120, 'Search query must be 120 characters or fewer.')
        .transform(sanitizeSingleLine)
        .optional()
        .default(''),
    limit: z
        .union([z.number(), z.string()])
        .optional()
        .transform((val, ctx) => {
            if (val === undefined || val === '') return 10;
            const num = Number(val);
            if (!Number.isInteger(num) || num < 1 || num > 25) {
                ctx.addIssue({
                    code: z.ZodIssueCode.custom,
                    message: 'Limit must be an integer between 1 and 25.',
                });
                return z.NEVER;
            }
            return num;
        }),
    sources: z
        .string()
        .max(100, 'Sources filter is too long.')
        .optional()
        .transform((val, ctx) => {
            if (!val || !val.trim()) return null;
            const list = val
                .split(',')
                .map((s) => s.trim().toLowerCase())
                .filter(Boolean);
            if (list.length > 5) {
                ctx.addIssue({
                    code: z.ZodIssueCode.custom,
                    message: 'Too many sources requested.',
                });
                return z.NEVER;
            }
            for (const s of list) {
                if (!SAFE_SOURCE_NAME_RE.test(s) || !ALLOWED_RECON_SOURCES.includes(s)) {
                    ctx.addIssue({
                        code: z.ZodIssueCode.custom,
                        message: `Unsupported recon source: ${s}`,
                    });
                    return z.NEVER;
                }
            }
            return Array.from(new Set(list));
        }),
});

const SAFE_SCOPE_KEY_RE = /^[^\x00-\x1F\x7F<>"]{1,320}$/;
const SAFE_EXTERNAL_ID_RE = /^[a-zA-Z0-9_.:-]{1,128}$/;

const curationQuerySchema = z.object({
    scopeKey: z
        .string()
        .trim()
        .min(1, 'scopeKey is required.')
        .max(320, 'scopeKey is too long.')
        .refine((v) => SAFE_SCOPE_KEY_RE.test(v), { message: 'Invalid scopeKey format.' })
        .optional()
        .default('global'),
});

const curationItemSchema = z
    .object({
        source: z.enum(ALLOWED_RECON_SOURCES).default('theworker'),
        externalId: z
            .string({ required_error: 'externalId is required.' })
            .trim()
            .min(1, 'externalId is required.')
            .max(128, 'externalId is too long.')
            .refine((v) => SAFE_EXTERNAL_ID_RE.test(v), { message: 'Invalid externalId format.' }),
        starred: z.boolean(),
        hidden: z.boolean(),
    })
    .strict();

const updateCurationSchema = z
    .object({
        scopeKey: z
            .string()
            .trim()
            .min(1, 'scopeKey is required.')
            .max(320, 'scopeKey is too long.')
            .refine((v) => SAFE_SCOPE_KEY_RE.test(v), { message: 'Invalid scopeKey format.' })
            .optional()
            .default('global'),
        items: z
            .array(curationItemSchema)
            .min(1, 'At least one curation item is required.')
            .max(200, 'Cannot update more than 200 items in a single batch.'),
    })
    .strict();

module.exports = {
    ALLOWED_RECON_SOURCES,
    reconTargetSchema,
    gatherReconSchema,
    suggestReconQuerySchema,
    curationQuerySchema,
    updateCurationSchema,
};
