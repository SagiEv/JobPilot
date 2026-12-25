'use strict';

const { z } = require('zod');

const createRssFeedSchema = z
    .object({
        url: z.string().trim().min(1, 'Feed URL is required').max(2000),
        name: z.string().trim().max(200).optional().nullable(),
        category: z.string().trim().max(100).optional().nullable(),
        enabled: z.boolean().optional(),
    })
    .passthrough();

const updateRssFeedSchema = z
    .object({
        url: z.string().trim().min(1, 'Feed URL cannot be empty').max(2000).optional(),
        name: z.string().trim().max(200).optional().nullable(),
        category: z.string().trim().max(100).optional().nullable(),
        enabled: z.boolean().optional(),
    })
    .passthrough();

const patchRssJobSchema = z
    .object({
        seen: z.boolean().optional(),
        bookmarked: z.boolean().optional(),
    })
    .passthrough()
    .optional()
    .default({});

module.exports = {
    createRssFeedSchema,
    updateRssFeedSchema,
    patchRssJobSchema,
};
