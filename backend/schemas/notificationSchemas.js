'use strict';

const { z } = require('zod');

const revertNotificationSchema = z
    .object({
        scope: z.enum(['both', 'interview_only']).optional(),
    })
    .strict()
    .optional()
    .default({});

const acceptSuggestionSchema = z
    .object({
        applicationId: z
            .union([
                z.number().int().positive(),
                z.string().regex(/^\d+$/, 'applicationId must be a positive integer').transform(Number),
                z.null(),
            ])
            .optional(),
        updateStatus: z.boolean().optional(),
    })
    .strict()
    .optional()
    .default({});

module.exports = {
    revertNotificationSchema,
    acceptSuggestionSchema,
};
