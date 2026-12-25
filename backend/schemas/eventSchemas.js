'use strict';

const { z } = require('zod');

const eventStatusField = z
    .string()
    .trim()
    .transform((v) => v.toLowerCase())
    .refine((v) => v === 'scheduled' || v === 'canceled', {
        message: 'Status must be "scheduled" or "canceled"',
    });

const sharedOptionalFields = {
    type: z.string().trim().max(50).optional().nullable(),
    company: z.string().max(200).optional().nullable(),
    details: z.string().max(5000).optional().nullable(),
    link: z.string().max(2000).optional().nullable(),
    location: z.string().max(300).optional().nullable(),
    time: z.string().max(50).optional().nullable(),
    allDay: z.boolean().optional(),
    all_day: z.boolean().optional(),
    status: eventStatusField.optional(),
    cancelReason: z.string().max(300).optional().nullable(),
    cancel_reason: z.string().max(300).optional().nullable(),
    application_id: z.union([z.number().int(), z.string(), z.null()]).optional(),
};

const createEventSchema = z
    .object({
        title: z.string().trim().min(1, 'Event title is required').max(300),
        date: z.string().trim().min(1, 'Event date is required'),
        ...sharedOptionalFields,
    })
    .passthrough();

const updateEventSchema = z
    .object({
        title: z.string().trim().min(1, 'Event title cannot be empty').max(300).optional(),
        date: z.string().trim().min(1, 'Event date cannot be empty').optional(),
        ...sharedOptionalFields,
    })
    .passthrough();

module.exports = {
    createEventSchema,
    updateEventSchema,
};
