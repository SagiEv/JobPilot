'use strict';

const { parsePdfTextToCvData, extractPersonalInfoHints } = require('../../utils/cvPdfParser.util');

describe('cvPdfParser.util — parsePdfTextToCvData & extractPersonalInfoHints', () => {
    it('splits plain resume PDF text into Quill HTML cvData buckets and strips page count footers', () => {
        const pdfText = `Sagi Evroni
sagi@example.com | 050-0000000 | linkedin.com/in/sagievroni | github.com/SagiEv

Summary
Fullstack software engineer with Linux and cloud skills.

Technical Skills
Languages: Python, JavaScript, SQL

Experience
Software Engineer - Acme
• Built REST APIs with Node.js
• Optimized PostgreSQL queries

Projects
JobPilot
- Automated CV tailoring platform

Education
B.Sc. Computer Science

Additional Information
Hebrew (Native), English (Fluent)
-- 1 of 1 --
Page 1 of 1
`;
        const cvData = parsePdfTextToCvData(pdfText);
        expect(cvData.summary).toContain('Fullstack software engineer');
        expect(cvData.technicalSkills).toContain('Python, JavaScript, SQL');
        expect(cvData.experience).toContain('<ul><li>Built REST APIs with Node.js</li>');
        expect(cvData.projects).toContain('<li>Automated CV tailoring platform</li>');
        expect(cvData.education).toContain('B.Sc. Computer Science');
        expect(cvData.additionalInformation).toContain('Hebrew (Native), English (Fluent)');
        expect(cvData.additionalInformation).not.toContain('1 of 1');
        expect(cvData.additionalInformation).not.toContain('Page 1');

        const hints = extractPersonalInfoHints(pdfText);
        expect(hints).toEqual({
            name: 'Sagi Evroni',
            email: 'sagi@example.com',
            phone: '050-0000000',
            linkedin: 'https://linkedin.com/in/sagievroni',
            github: 'https://github.com/SagiEv',
        });
    });

    it('extracts name cleanly from Name | Title headers and skips generic headings', () => {
        const hints = extractPersonalInfoHints('Curriculum Vitae\nJane Doe | Backend Engineer\njane@corp.io');
        expect(hints.name).toBe('Jane Doe');
        expect(hints.email).toBe('jane@corp.io');
    });
});
