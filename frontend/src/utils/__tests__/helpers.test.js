import { describe, it, expect, vi } from 'vitest';
import {
    getTextDirection,
    sanitizeTimezone,
    formatDate,
    formatTimeInTimezone,
    getTodayInTimezone,
    zonedDateTimeToIso,
    parseLocalizedDateInput,
    calculateCalendarDaysDiff,
} from '../helpers';

describe('getTextDirection', () => {
    it('returns rtl when Hebrew characters outnumber English characters, even with English prefix', () => {
        expect(getTextDirection('HR call: שיחה מצוינת עם המגייסת, ממשיכים לשלב הבא')).toBe('rtl');
    });

    it('returns ltr when English characters outnumber Hebrew characters, even with Hebrew word', () => {
        expect(getTextDirection('שלום - Great technical interview covering distributed systems and React')).toBe('ltr');
    });

    it('returns ltr for empty, numeric, or neutral text', () => {
        expect(getTextDirection('')).toBe('ltr');
        expect(getTextDirection(null)).toBe('ltr');
        expect(getTextDirection('12345 - 67890')).toBe('ltr');
    });
});

describe('timezone date helpers', () => {
    it('formats dates with slashes as DD/MM/YYYY for Israel/Europe/UTC and MM/DD/YYYY for US', () => {
        expect(formatDate('2026-04-15', 'Asia/Jerusalem')).toBe('15/04/2026');
        expect(formatDate('2026-04-15', 'Europe/London')).toBe('15/04/2026');
        expect(formatDate('2026-04-15', 'UTC')).toBe('15/04/2026');
        expect(formatDate('2026-04-15', 'America/New_York')).toBe('04/15/2026');
    });

    it('converts full ISO timestamps across UTC midnight into the user timezone', () => {
        // 2026-04-14 21:30 UTC === 2026-04-15 00:30 in Asia/Jerusalem (UTC+3)
        expect(formatDate('2026-04-14T21:30:00.000Z', 'Asia/Jerusalem')).toBe('15/04/2026');
        expect(formatTimeInTimezone('2026-04-14T21:30:00.000Z', 'Asia/Jerusalem')).toBe('00:30');
        expect(formatDate('2026-04-14T21:30:00.000Z', 'America/New_York')).toBe('04/14/2026');
    });

    it('computes today in the configured timezone and converts zoned datetime to UTC ISO', () => {
        const instant = new Date('2026-04-14T21:30:00.000Z');
        expect(getTodayInTimezone('Asia/Jerusalem', instant)).toBe('2026-04-15');
        expect(getTodayInTimezone('America/New_York', instant)).toBe('2026-04-14');

        // 2026-04-15 14:30 Asia/Jerusalem (UTC+3) === 2026-04-15T11:30:00.000Z
        expect(zonedDateTimeToIso('2026-04-15', '14:30', 'Asia/Jerusalem')).toBe('2026-04-15T11:30:00.000Z');
    });

    it('parses localized typed dates with slash, dash, or dot separators', () => {
        expect(parseLocalizedDateInput('05/08/2026', 'Asia/Jerusalem')).toBe('2026-08-05');
        expect(parseLocalizedDateInput('05-08-2026', 'Asia/Jerusalem')).toBe('2026-08-05');
        expect(parseLocalizedDateInput('05/08/2026', 'America/New_York')).toBe('2026-05-08');
    });

    it('sanitizes valid and invalid timezones and caches validation lookups', () => {
        const dtfSpy = vi.spyOn(Intl, 'DateTimeFormat');
        expect(sanitizeTimezone('Europe/Berlin')).toBe('Europe/Berlin');
        const callsAfterFirst = dtfSpy.mock.calls.length;
        expect(sanitizeTimezone('Europe/Berlin')).toBe('Europe/Berlin');
        expect(dtfSpy.mock.calls.length).toBe(callsAfterFirst);

        expect(sanitizeTimezone('Invalid/Not_A_Zone', 'UTC')).toBe('UTC');
        const callsAfterInvalid = dtfSpy.mock.calls.length;
        expect(sanitizeTimezone('Invalid/Not_A_Zone', 'UTC')).toBe('UTC');
        expect(dtfSpy.mock.calls.length).toBe(callsAfterInvalid);
        dtfSpy.mockRestore();
    });

    it('calculates exact calendar-day differences in the user timezone without Math.ceil off-by-one errors', () => {
        // Same calendar day in Asia/Jerusalem (01:00 vs 01:04 local) -> 0 days
        expect(
            calculateCalendarDaysDiff('2026-12-22T23:04:00.000Z', '2026-12-22T23:00:41.998Z', 'Asia/Jerusalem')
        ).toBe(0);

        // 25 hours apart across 1 calendar day boundary (22/12 00:00 -> 23/12 01:00 Israel) -> 1 day (NOT 2!)
        expect(
            calculateCalendarDaysDiff('2026-12-22T23:00:41.998Z', '2026-12-21T22:00:00.000Z', 'Asia/Jerusalem')
        ).toBe(1);

        // Future date is positive; past date is negative
        expect(calculateCalendarDaysDiff('2026-12-25', '2026-12-23', 'Asia/Jerusalem')).toBe(2);
        expect(calculateCalendarDaysDiff('2026-12-21', '2026-12-23', 'Asia/Jerusalem')).toBe(-2);
    });
});
