import { describe, it, expect } from 'vitest';
import {
    normalizeToCalendarDay,
    detectCsvDuplicates,
    buildMergeOverwritePatch,
} from '../csvDuplicateDetector';

describe('csvDuplicateDetector', () => {
    const existingApps = [
        {
            id: 101,
            COMPANY: 'Google',
            ROLE_ID: 'Software Engineer',
            DATE: '2026-04-12T10:45:30.000Z',
            APPLIED_DATE: '2026-04-12',
            STATUS: 'Applied',
            STAGE: '',
            LOCATION: 'Tel Aviv',
            INFO: 'Saved detailed JD and personal notes',
            LINK: 'https://careers.google.com/jobs/123',
        },
        {
            id: 102,
            COMPANY: 'Meta',
            ROLE_ID: 'Backend Engineer',
            DATE: '2026-04-10T08:00:00.000Z',
            STATUS: 'Applied',
            STAGE: '',
            LOCATION: 'London',
            INFO: '',
            LINK: 'https://metacareers.com/456',
        },
    ];

    it('compares dates by calendar day only, ignoring exact hours/minutes', () => {
        expect(normalizeToCalendarDay('2026-04-12T10:45:30.000Z', 'UTC')).toBe('2026-04-12');
        expect(normalizeToCalendarDay('2026-04-12', 'UTC')).toBe('2026-04-12');

        const incoming = [
            {
                COMPANY: 'Google',
                ROLE_ID: 'Software Engineer',
                DATE: '2026-04-12',
                STATUS: 'Applied',
                STAGE: '',
                LOCATION: 'Tel Aviv',
                INFO: '', // blank in CSV -> should NOT flag diff under merge-overwrite
                LINK: 'https://careers.google.com/jobs/123',
            },
        ];

        const result = detectCsvDuplicates(incoming, existingApps, 'UTC');
        expect(result.hasConflicts).toBe(true);
        expect(result.identical).toHaveLength(1);
        expect(result.conflicting).toHaveLength(0);
        expect(result.uniqueNew).toHaveLength(0);
    });

    it('detects field-level differences and builds merge-overwrite patches preserving blank fields & timestamps', () => {
        const incoming = [
            {
                COMPANY: 'Google',
                ROLE_ID: 'Software Engineer',
                DATE: '2026-04-12', // same calendar day as stored timestamp
                STATUS: 'Interviewing',
                STAGE: 'Technical Interview',
                LOCATION: 'Tel Aviv',
                INFO: '', // blank in CSV: must NOT overwrite existing saved JD
            },
            {
                COMPANY: 'Stripe',
                ROLE_ID: 'Fullstack Engineer',
                DATE: '2026-04-15',
                STATUS: 'Applied',
            },
        ];

        const result = detectCsvDuplicates(incoming, existingApps, 'UTC');
        expect(result.conflicting).toHaveLength(1);
        expect(result.uniqueNew).toHaveLength(1);
        expect(result.conflicting[0].diffs.map((d) => d.field)).toEqual(['STATUS', 'STAGE']);

        const patch = buildMergeOverwritePatch(incoming[0], existingApps[0], 'UTC');
        expect(patch).toEqual({
            id: 101,
            status: 'Interviewing',
            stage: 'Technical Interview',
        });
        expect(patch.info).toBeUndefined();
        expect(patch.date).toBeUndefined();
    });
});
