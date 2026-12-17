import { describe, it, expect } from 'vitest';
import {
    markdownToTailoredCvData,
    tailoredCvDataToMarkdown,
    markdownBlockToQuillHtml,
} from '../tailoredCvMapper';

const SAMPLE_CV_MD = `# Alex Morgan
alex@example.com | 555-0100

## Summary
Senior Fullstack Engineer specializing in **React** and **Node.js**.

## Technical Skills
Frontend: React, TypeScript, Vite
Backend: Node.js, PHP, Laravel, PostgreSQL

## Experience
### Fullstack Developer – Acme Corp (01/2022 – Present)
- Built end-to-end features using **React** and **Laravel**
- Reduced API latency by 40%

## Projects
### JobPilot (React, Node.js)
- Designed automated CV tailoring workflow

## Education
B.Sc. in Computer Science, Tel Aviv University (2018 – 2021)

## Certifications
- AWS Certified Developer
`;

describe('tailoredCvMapper', () => {
    it('maps standard AI markdown sections into JobPilot cvData HTML fields', () => {
        const cvData = markdownToTailoredCvData(SAMPLE_CV_MD);

        expect(cvData.summary).toContain('<strong>React</strong>');
        expect(cvData.technicalSkills).toContain('Frontend: React, TypeScript, Vite');
        expect(cvData.experience).toContain('<strong>Fullstack Developer – Acme Corp</strong> (01/2022 – Present)');
        expect(cvData.experience).toContain('<ul><li>Built end-to-end features');
        expect(cvData.projects).toContain('<strong>JobPilot</strong> (React, Node.js)');
        expect(cvData.education).toContain('Tel Aviv University');
        expect(cvData.additionalInformation).toContain('<strong>Certifications</strong>');
        expect(cvData.additionalInformation).toContain('AWS Certified Developer');
    });

    it('escapes raw HTML tags to prevent XSS while allowing safe links', () => {
        const html = markdownBlockToQuillHtml(
            'Check [Portfolio](https://example.com) and [Bad](javascript:alert(1)) <script>evil()</script>'
        );
        expect(html).toContain('<a href="https://example.com"');
        expect(html).not.toContain('javascript:');
        expect(html).not.toContain('<script>');
        expect(html).toContain('&lt;script&gt;');
    });

    it('maps H3 sections under an H2 role subtitle into proper buckets instead of Additional Information', () => {
        const h3Output = `# Sagi Evroni
## Developer Support Engineer

### Professional Summary
Experienced software engineer with Linux and CI/CD background.

### Skills
- **Languages:** Python, Java, SQL

### Professional Experience
#### Backend Developer – RealCorp (2022 – Present)
* Built scalable APIs and debugged production incidents.

### Education
- B.Sc. in Computer Science, Example University
`;
        const cvData = markdownToTailoredCvData(h3Output);

        expect(cvData.summary).toContain('Linux and CI/CD');
        expect(cvData.technicalSkills).toContain('Python, Java, SQL');
        expect(cvData.experience).toContain('Backend Developer – RealCorp');
        expect(cvData.experience).toContain('Built scalable APIs');
        expect(cvData.education).toContain('Example University');
        expect(cvData.additionalInformation).toBe('');
    });

    it('serializes edited cvData back to clean markdown', () => {
        const cvData = markdownToTailoredCvData(SAMPLE_CV_MD);
        const md = tailoredCvDataToMarkdown(cvData, {
            name: 'Alex Morgan',
            email: 'alex@example.com',
        });

        expect(md).toContain('# Alex Morgan');
        expect(md).toContain('## Summary');
        expect(md).toContain('**React**');
        expect(md).toContain('- Built end-to-end features using **React** and **Laravel**');
    });
});
