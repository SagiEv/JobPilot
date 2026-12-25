'use strict';

const { z } = require('zod');

const addHistoryNoteSchema = z
    .object({
        notes: z.string().trim().min(1, 'Note cannot be empty').max(5000),
        with_who: z.string().max(200).optional().nullable(),
    })
    .passthrough();

module.exports = {
    addHistoryNoteSchema,
};
