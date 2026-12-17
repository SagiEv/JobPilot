'use strict';

const { parsePdfTextToCvData } = require('../../utils/cvPdfParser.util');

describe('cvPdfParser.util — parsePdfTextToCvData', () => {
    it('splits plain resume PDF text into Quill HTML cvData buckets', () => {
        const pdfText = `Sagi Evroni
sagi@example.com | 050-0000000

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
`;
        const cvData = parsePdfTextToCvData(pdfText);
        expect(cvData.summary).toContain('Fullstack software engineer');
        expect(cvData.technicalSkills).toContain('Python, JavaScript, SQL');
        expect(cvData.experience).toContain('<ul><li>Built REST APIs with Node.js</li>');
        expect(cvData.projects).toContain('<li>Automated CV tailoring platform</li>');
        expect(cvData.education).toContain('B.Sc. Computer Science');
    });
});
