'use strict';

const {
    getTodayInTimezone,
    formatDayInTimezone,
    parseDateToDay,
    resolveTimestampInTimezone,
} = require('../../utils/timezone.util');

describe('timezone.util', () => {
    describe('getTodayInTimezone & formatDayInTimezone', () => {
        it('computes Israel local day across UTC midnight boundary', () => {
            // 2026-04-14 21:30 UTC === 2026-04-15 00:30 Asia/Jerusalem (IDT, UTC+3)
            const instant = new Date('2026-04-14T21:30:00.000Z');
            expect(getTodayInTimezone('Asia/Jerusalem', instant)).toBe('2026-04-15');
            expect(getTodayInTimezone('UTC', instant)).toBe('2026-04-14');
            expect(formatDayInTimezone(instant.toISOString(), 'Asia/Jerusalem')).toBe('2026-04-15');
            expect(formatDayInTimezone(instant.toISOString(), 'America/New_York')).toBe('2026-04-14');
        });

        it('does not shift pure YYYY-MM-DD strings or legacy UTC midnight stamps', () => {
            expect(formatDayInTimezone('2026-04-15', 'America/New_York')).toBe('2026-04-15');
            expect(formatDayInTimezone('2026-04-15T00:00:00.000Z', 'America/New_York')).toBe('2026-04-15');
        });
    });

    describe('resolveTimestampInTimezone', () => {
        it('stamps current instant when date matches today in Asia/Jerusalem even if UTC is yesterday', () => {
            // 2026-04-15 00:30 Israel time
            const now = new Date('2026-04-14T21:30:00.000Z');
            expect(resolveTimestampInTimezone('2026-04-15', now, 'Asia/Jerusalem')).toBe('2026-04-14T21:30:00.000Z');
        });

        it('anchors retro-filled dates to start of day in the user timezone', () => {
            const now = new Date('2026-04-20T10:00:00.000Z');
            // 2026-04-10 00:00 Asia/Jerusalem (UTC+3) => 2026-04-09T21:00:00.000Z
            const ilTs = resolveTimestampInTimezone('2026-04-10', now, 'Asia/Jerusalem');
            expect(ilTs).toBe('2026-04-09T21:00:00.000Z');
            expect(formatDayInTimezone(ilTs, 'Asia/Jerusalem')).toBe('2026-04-10');

            // 2026-04-10 00:00 America/New_York (EDT, UTC-4) => 2026-04-10T04:00:00.000Z
            const nyTs = resolveTimestampInTimezone('2026-04-10', now, 'America/New_York');
            expect(nyTs).toBe('2026-04-10T04:00:00.000Z');
            expect(formatDayInTimezone(nyTs, 'America/New_York')).toBe('2026-04-10');
        });
    });

    describe('parseDateToDay', () => {
        it('prioritizes DD/MM/YYYY for Israel/Europe and MM/DD/YYYY for US', () => {
            expect(parseDateToDay('05/08/2026', 'Asia/Jerusalem')).toBe('2026-08-05');
            expect(parseDateToDay('05/08/2026', 'Europe/London')).toBe('2026-08-05');
            expect(parseDateToDay('05/08/2026', 'America/New_York')).toBe('2026-05-08');
            expect(parseDateToDay('20-12-2026', 'Asia/Jerusalem')).toBe('2026-12-20');
        });

        it('parses Excel serial dates and rejects prices or plain numbers', () => {
            // 46000 => 2025-12-09
            expect(parseDateToDay('46000', 'Asia/Jerusalem')).toBe('2025-12-09');
            expect(parseDateToDay('$12.99', 'Asia/Jerusalem')).toBeNull();
            expect(parseDateToDay('₪45', 'Asia/Jerusalem')).toBeNull();
            expect(parseDateToDay('450', 'Asia/Jerusalem')).toBeNull();
            expect(parseDateToDay('Margherita Pizza', 'Asia/Jerusalem')).toBeNull();
        });
    });
});
