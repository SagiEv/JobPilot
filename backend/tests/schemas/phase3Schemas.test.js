'use strict';

const { createEventSchema, updateEventSchema } = require('../../schemas/eventSchemas');
const {
    updateSearchSettingsSchema,
    createSearchSiteSchema,
    updateSearchSiteSchema,
    updateScrapedJobSchema,
    bulkDeleteScrapedJobsSchema,
} = require('../../schemas/searchSettingsSchemas');
const {
    createRssFeedSchema,
    updateRssFeedSchema,
    patchRssJobSchema,
} = require('../../schemas/rssSchemas');
const { addHistoryNoteSchema } = require('../../schemas/applicationHistorySchemas');
const { loginSchema, refreshTokenSchema } = require('../../schemas/userSchemas');

describe('Phase 3B Zod Request Schemas', () => {
    describe('eventSchemas', () => {
        it('accepts valid create payload and normalizes status case', () => {
            const parsed = createEventSchema.parse({
                title: 'Technical Interview',
                date: '2026-05-01T10:00:00Z',
                type: 'interview',
                status: 'Scheduled',
                allDay: false,
                extraField: 'preserved',
            });
            expect(parsed.status).toBe('scheduled');
            expect(parsed.extraField).toBe('preserved');
        });

        it('rejects create without title or with invalid status', () => {
            expect(() => createEventSchema.parse({ date: '2026-05-01' })).toThrow();
            expect(() =>
                createEventSchema.parse({ title: 'Call', date: '2026-05-01', status: 'invalid' })
            ).toThrow();
        });

        it('accepts partial update payload (e.g. cancel)', () => {
            const parsed = updateEventSchema.parse({
                status: 'canceled',
                cancelReason: 'Rescheduled',
            });
            expect(parsed.status).toBe('canceled');
            expect(parsed.cancelReason).toBe('Rescheduled');
        });
    });

    describe('searchSettingsSchemas', () => {
        it('accepts valid search settings, sites, scraped job patches, and bulk delete IDs', () => {
            expect(
                updateSearchSettingsSchema.parse({
                    keywords: ['backend', 'node'],
                    exclude_keywords: ['senior'],
                    schedule_frequency: 'daily',
                }).schedule_frequency
            ).toBe('daily');

            expect(
                createSearchSiteSchema.parse({ name: 'Acme', url: 'https://acme.com/careers', enabled: true }).name
            ).toBe('Acme');

            expect(updateSearchSiteSchema.parse({ enabled: false }).enabled).toBe(false);
            expect(updateScrapedJobSchema.parse({ bookmarked: true }).bookmarked).toBe(true);
            expect(bulkDeleteScrapedJobsSchema.parse({ ids: [1, '2'] }).ids).toEqual([1, '2']);
        });

        it('rejects invalid schedule_frequency, missing site name, or empty bulk delete ids', () => {
            expect(() =>
                updateSearchSettingsSchema.parse({ schedule_frequency: 'hourly' })
            ).toThrow();
            expect(() =>
                createSearchSiteSchema.parse({ name: '   ', url: 'https://acme.com' })
            ).toThrow();
            expect(() => bulkDeleteScrapedJobsSchema.parse({ ids: [] })).toThrow();
            expect(() => bulkDeleteScrapedJobsSchema.parse({ ids: ['abc'] })).toThrow();
        });
    });

    describe('rssSchemas', () => {
        it('accepts valid feed create/update and empty/explicit job patch', () => {
            expect(
                createRssFeedSchema.parse({ url: 'https://example.com/feed.xml', category: 'Tech', enabled: true }).url
            ).toBe('https://example.com/feed.xml');
            expect(updateRssFeedSchema.parse({ enabled: false }).enabled).toBe(false);
            expect(patchRssJobSchema.parse({})).toEqual({});
            expect(patchRssJobSchema.parse(undefined)).toEqual({});
            expect(patchRssJobSchema.parse({ bookmarked: true }).bookmarked).toBe(true);
        });

        it('rejects feed creation without url or non-boolean job flags', () => {
            expect(() => createRssFeedSchema.parse({ category: 'Tech' })).toThrow();
            expect(() => patchRssJobSchema.parse({ seen: 'yes' })).toThrow();
        });
    });

    describe('applicationHistorySchemas', () => {
        it('accepts valid note and rejects empty note', () => {
            const parsed = addHistoryNoteSchema.parse({ notes: 'Followed up with recruiter', with_who: 'Dana' });
            expect(parsed.notes).toBe('Followed up with recruiter');
            expect(() => addHistoryNoteSchema.parse({ notes: '   ' })).toThrow();
        });
    });

    describe('userSchemas (login & refresh)', () => {
        it('validates login and refresh token payloads', () => {
            expect(
                loginSchema.parse({ email: ' user@example.com ', password: 'secret' }).email
            ).toBe('user@example.com');
            expect(
                refreshTokenSchema.parse({ refresh_token: 'tok-123' }).refresh_token
            ).toBe('tok-123');
            expect(() => loginSchema.parse({ email: 'not-an-email', password: 'secret' })).toThrow();
            expect(() => refreshTokenSchema.parse({ refresh_token: '   ' })).toThrow();
        });
    });
});
