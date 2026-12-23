'use strict';

const {
    computeDurationMonths,
    buildCareerProfile,
    buildCandidateContact,
} = require('../../utils/careerProfile.util');

describe('careerProfile.util', () => {
    it('flags Junior / Entry-Level with 0 verified years when no positions exist', () => {
        const res = buildCareerProfile({ roles: 'Junior Backend Engineer, Full Stack Engineer' }, []);
        expect(res.target_roles).toBe('Junior Backend Engineer, Full Stack Engineer');
        expect(res.current_positions).toEqual([]);
        expect(res.past_positions).toEqual([]);
        expect(res.total_verified_years).toBe(0);
        expect(res.is_junior_no_positions).toBe(true);
        expect(res.summary_note).toMatch(/0 verified years/i);
    });

    it('separates current and past positions and computes verified total years from dates and manual years', () => {
        const fixedNow = new Date('2026-12-01T00:00:00Z');
        const exps = [
            {
                status: 'current',
                role_id: 1,
                roles_dictionary: { name: 'Software Engineer' },
                start_date: '2025-12-01',
                years: 1,
            },
            {
                status: 'previous',
                role_id: 2,
                roles_dictionary: { name: 'QA Automation Intern' },
                start_date: '2024-06-01',
                end_date: '2025-06-01',
                years: null,
            },
        ];

        const res = buildCareerProfile({ roles: 'Backend Engineer' }, exps, fixedNow);
        expect(res.current_positions).toHaveLength(1);
        expect(res.current_positions[0].role).toBe('Software Engineer');
        expect(res.current_positions[0].computed_months).toBe(12);
        expect(res.past_positions).toHaveLength(1);
        expect(res.past_positions[0].role).toBe('QA Automation Intern');
        expect(res.past_positions[0].computed_months).toBe(12);
        expect(res.total_verified_years).toBe(2);
        expect(res.is_junior_no_positions).toBe(false);
    });

    it('handles invalid or inverted dates safely', () => {
        expect(computeDurationMonths('2026-10-01', '2025-01-01', false)).toBe(0);
        expect(computeDurationMonths(null, '2026-01-01', false)).toBe(0);
    });

    it('extracts only real contact fields and applies overrides', () => {
        const contact = buildCandidateContact(
            { name: 'Sagi Evroni', email: 'sagi@real.com', phone: '', website: 'https://github.com/sagiev' },
            { github: 'https://github.com/override' }
        );
        expect(contact).toEqual({
            name: 'Sagi Evroni',
            email: 'sagi@real.com',
            phone: '',
            linkedin: '',
            github: 'https://github.com/override',
        });
    });
});
