import { describe, it, expect } from 'vitest';
import { parseApplicationJson } from '../applicationJsonParser';

const EXTENSION_SAMPLE = JSON.stringify({
    company: 'TSG',
    roleTitle: 'Java Developer - 2142',
    jobLink: 'https://www.linkedin.com/jobs/view/4498149799/',
    description:
        'TSG is hiring a Java Developer\n\nWhat you’ll do\n\n- Develop and maintain Java software components\n\n• 2+ years of work experience with Java',
    location: 'Or Yehuda, Tel Aviv District, Israel (On-site)',
});

describe('parseApplicationJson', () => {
    it('parses the extension JSON payload and preserves multiline description', () => {
        const result = parseApplicationJson(EXTENSION_SAMPLE);
        expect(result).toEqual({
            fields: {
                COMPANY: 'TSG',
                ROLE_ID: 'Java Developer - 2142',
                LINK: 'https://www.linkedin.com/jobs/view/4498149799/',
                INFO: 'TSG is hiring a Java Developer\n\nWhat you’ll do\n\n- Develop and maintain Java software components\n\n• 2+ years of work experience with Java',
                LOCATION: 'Or Yehuda, Tel Aviv District, Israel (On-site)',
            },
            cvFile: null,
            matchedCount: 5,
        });
    });

    it('supports case-insensitive aliases, numeric roleId, and optional fields', () => {
        const payload = JSON.stringify({
            CompanyName: '  Stripe  ',
            role_id: 9876,
            url: 'https://stripe.com/jobs/9876',
            notes: 'Great team\r\nRemote friendly',
            job_location: 'Remote',
            referral: 'Jane Doe',
            appliedDate: '2026-05-12T10:30:00Z',
            status: 'interviewing',
            stage: 'technical interview',
            cvFile: 'Resume_Stripe.pdf',
        });

        const result = parseApplicationJson(payload);
        expect(result).toEqual({
            fields: {
                COMPANY: 'Stripe',
                ROLE_ID: '9876',
                LINK: 'https://stripe.com/jobs/9876',
                INFO: 'Great team\nRemote friendly',
                LOCATION: 'Remote',
                REFERAL: 'Jane Doe',
                DATE: '2026-05-12',
                STATUS: 'Interviewing',
                STAGE: 'Technical Interview',
            },
            cvFile: 'Resume_Stripe.pdf',
            matchedCount: 10,
        });
    });

    it('strips markdown json code fences', () => {
        const fenced = '```json\n{"company": "Acme", "roleTitle": "SWE"}\n```';
        const result = parseApplicationJson(fenced);
        expect(result).toEqual({
            fields: {
                COMPANY: 'Acme',
                ROLE_ID: 'SWE',
            },
            cvFile: null,
            matchedCount: 2,
        });
    });

    it('ignores invalid status, stage, and date while keeping valid fields', () => {
        const payload = JSON.stringify({
            company: 'Meta',
            status: 'NotARealStatus',
            stage: 'MadeUpStage',
            date: 'not-a-date',
        });

        const result = parseApplicationJson(payload);
        expect(result).toEqual({
            fields: {
                COMPANY: 'Meta',
            },
            cvFile: null,
            matchedCount: 1,
        });
    });

    it('returns null for non-JSON text, malformed JSON, arrays, primitives, and unrelated objects', () => {
        expect(parseApplicationJson('')).toBeNull();
        expect(parseApplicationJson('   ')).toBeNull();
        expect(parseApplicationJson('just some text')).toBeNull();
        expect(parseApplicationJson('https://www.linkedin.com/jobs/view/123/')).toBeNull();
        expect(parseApplicationJson('{"company": "TSG",')).toBeNull();
        expect(parseApplicationJson('["TSG", "Java"]')).toBeNull();
        expect(parseApplicationJson('"hello"')).toBeNull();
        expect(parseApplicationJson('123')).toBeNull();
        expect(parseApplicationJson('null')).toBeNull();
        expect(parseApplicationJson('{}')).toBeNull();
        expect(parseApplicationJson('{"foo": "bar", "count": 42}')).toBeNull();
        expect(parseApplicationJson(null)).toBeNull();
    });
});
