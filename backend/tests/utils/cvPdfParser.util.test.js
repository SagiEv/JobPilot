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

    it('extracts banner personal info, maps Expertise to technicalSkills, and auto-bolds experience/education headings', () => {
        const bannerResume = `OREN SAVICH   Phone: +972 50-9112342
LinkedIn: www.linkedin.com/in/oren-savich
Email: orensavich@gmail.com
Summary
Passionate technology professional with Python, Java, and C++.
Experience
Tango Me - 05/2022 to 10/2022
FinOps Fraud Prevention Analyst, Tel Aviv
• Analyzed payments data to find trends.
Education
Reichman University - Computer Science student - 10/2022 to 07/2025.
• Studying towards a B.Sc. in Computer Science.
Expertise
• Java
• Python + Flask
• SQL
Languages
Hebrew – Mother tongue
English - High proficiency
`;
        const hints = extractPersonalInfoHints(bannerResume);
        expect(hints.name).toBe('OREN SAVICH');
        expect(hints.phone).toBe('+972 50-9112342');
        expect(hints.email).toBe('orensavich@gmail.com');
        expect(hints.linkedin).toBe('https://www.linkedin.com/in/oren-savich');

        const cvData = parsePdfTextToCvData(bannerResume);
        expect(cvData.technicalSkills).toContain('<li>Java</li>');
        expect(cvData.technicalSkills).toContain('<li>Python + Flask</li>');
        expect(cvData.education).not.toContain('Python + Flask');
        expect(cvData.experience).toContain('<strong>Tango Me - 05/2022 to 10/2022</strong>');
        expect(cvData.education).toContain('<strong>Reichman University - Computer Science student - 10/2022 to 07/2025.</strong>');
        expect(cvData.additionalInformation).toContain('Hebrew – Mother tongue');
    });
});
