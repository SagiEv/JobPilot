'use strict';

const { Document, Packer, Paragraph, TextRun } = require('docx');
const {
    parseDocxBuffer,
    parsePdfTextToCvData,
    extractPersonalInfoHints,
} = require('../../utils/cvPdfParser.util');
const { validateCvFileBuffer, validateExtractedCvText } = require('../../utils/cvInputGuard.util');

const buildSampleDocxBuffer = async () => {
    const doc = new Document({
        sections: [
            {
                children: [
                    new Paragraph({ children: [new TextRun('Dana Cohen')] }),
                    new Paragraph({ children: [new TextRun('dana.cohen@example.com | +972-50-123-4567 | linkedin.com/in/danacohen | github.com/danacohen')] }),
                    new Paragraph({ children: [new TextRun('Summary')] }),
                    new Paragraph({ children: [new TextRun('Full-stack software engineer with 5 years of experience building scalable web applications.')] }),
                    new Paragraph({ children: [new TextRun('Technical Skills')] }),
                    new Paragraph({ children: [new TextRun('JavaScript, TypeScript, React, Node.js, PostgreSQL, Docker')] }),
                    new Paragraph({ children: [new TextRun('Experience')] }),
                    new Paragraph({ children: [new TextRun('Senior Software Engineer at Acme Corp (2021 - Present)')] }),
                    new Paragraph({
                        text: 'Built REST APIs and React dashboards serving 50k active users',
                        bullet: { level: 0 },
                    }),
                    new Paragraph({ children: [new TextRun('Education')] }),
                    new Paragraph({ children: [new TextRun('B.Sc. Computer Science, Tel Aviv University (2017 - 2020)')] }),
                ],
            },
        ],
    });
    return await Packer.toBuffer(doc);
};

describe('DOCX CV parsing & guards', () => {
    it('extracts text, sections, bullets, and personal info hints from a real .docx buffer', async () => {
        const buffer = await buildSampleDocxBuffer();
        const file = {
            originalname: 'Dana_Cohen_CV.docx',
            mimetype: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
            buffer,
        };

        expect(validateCvFileBuffer(file)).toBe('docx');

        const { text } = await parseDocxBuffer(buffer);
        expect(text).toContain('Dana Cohen');
        expect(text).toContain('Built REST APIs and React dashboards');

        validateExtractedCvText(text);

        const cvData = parsePdfTextToCvData(text);
        expect(cvData.summary).toContain('Full-stack software engineer');
        expect(cvData.technicalSkills).toContain('React');
        expect(cvData.experience).toContain('<li>Built REST APIs and React dashboards');
        expect(cvData.education).toContain('Tel Aviv University');

        const hints = extractPersonalInfoHints(text);
        expect(hints.email).toBe('dana.cohen@example.com');
        expect(hints.phone).toContain('972-50-123-4567');
        expect(hints.linkedin).toBe('https://linkedin.com/in/danacohen');
        expect(hints.github).toBe('https://github.com/danacohen');
    });

    it('rejects a spoofed .docx file without ZIP signature', () => {
        const fakeFile = {
            originalname: 'fake.docx',
            mimetype: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
            buffer: Buffer.from('not a real docx file'),
        };
        expect(() => validateCvFileBuffer(fakeFile)).toThrow(/Invalid DOCX file/i);
    });

    it('rejects unsupported file types', () => {
        const txtFile = {
            originalname: 'resume.txt',
            mimetype: 'text/plain',
            buffer: Buffer.from('plain text resume'),
        };
        expect(() => validateCvFileBuffer(txtFile)).toThrow(/Only PDF/i);
    });
});
