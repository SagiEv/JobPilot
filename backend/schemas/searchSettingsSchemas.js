'use strict';

const { z } = require('zod');

const updateSearchSettingsSchema = z
    .object({
        id: z.union([z.number().int(), z.string(), z.null()]).optional(),
        keywords: z.array(z.string()).optional(),
        exclude_keywords: z.array(z.string()).optional(),
        schedule_frequency: z
            .enum(['Manual only', 'daily', 'weekly', '2 weeks', 'monthly'])
            .optional(),
        last_results: z.array(z.any()).optional(),
    })
    .passthrough();

const createSearchSiteSchema = z
    .object({
        name: z.string().trim().min(1, 'Site name is required').max(200),
        url: z.string().trim().min(1, 'Site URL is required').max(2000),
        enabled: z.boolean().optional(),
    })
    .passthrough();

const updateSearchSiteSchema = z
    .object({
        name: z.string().trim().min(1, 'Site name cannot be empty').max(200).optional(),
        url: z.string().trim().min(1, 'Site URL cannot be empty').max(2000).optional(),
        enabled: z.boolean().optional(),
    })
    .passthrough();

const updateScrapedJobSchema = z
    .object({
        seen: z.boolean().optional(),
        bookmarked: z.boolean().optional(),
        dismissed: z.boolean().optional(),
    })
    .passthrough();

const bulkDeleteScrapedJobsSchema = z.object({
    ids: z
        .array(z.union([z.number().int().positive(), z.string().regex(/^\d+$/)]))
        .min(1, 'At least one job ID is required'),
});

module.exports = {
    updateSearchSettingsSchema,
    createSearchSiteSchema,
    updateSearchSiteSchema,
    updateScrapedJobSchema,
    bulkDeleteScrapedJobsSchema,
};
