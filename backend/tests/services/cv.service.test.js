'use strict';

const {
    generateCvPdf,
    findOptimalClassicPdfScale,
    measureClassicLayout,
    buildSections,
} = require('../../services/cv.service');

const SAMPLE_PERSONAL_INFO = {
    name: 'Sagi Evroni',
    phone: '0523777066',
    email: 'sagi.evroni@gmail.com',
    linkedin: 'https://linkedin.com/in/sagi-evroni',
    github: 'https://github.com/SagiEv/',
};

const DENSE_CV_DATA = {
    summary:
        '<p>Software Engineering graduate from Ben-Gurion University with solid foundations in system design, concurrency, and data structures. Hands-on experience building backend and full-stack web applications using Java, Spring Boot, JavaScript (React), and RESTful APIs, with a focus on clean architecture, performance, and maintainability.</p>' +
        '<p>Experienced in team-based software development across the full lifecycle, from design and implementation to deployment.</p>',
    technicalSkills:
        '<p><strong>Programming Languages:</strong> TypeScript, JavaScript, Java, Python, C++, C#, SQL</p>' +
        '<p><strong>Systems &amp; Software Engineering:</strong> Linux, Multithreading, System Design, Data Structures &amp; Algorithms, REST APIs, Object-Oriented Programming</p>' +
        '<p><strong>Backend &amp; Databases:</strong> Node.js, Express, Spring Boot, FastAPI, PostgreSQL, SQLite, Supabase, Microservices</p>' +
        '<p><strong>AI &amp; Agentic Workflows:</strong> LangChain, LangGraph, Model Context Protocol (MCP), Agentic AI Workflows, Prompt Engineering, Claude Code, GitHub Copilot</p>' +
        '<p><strong>DevOps, CI/CD &amp; Infrastructure:</strong> Linux (Ubuntu Administration &amp; CLI), GitHub Actions, Docker, Grafana, Oracle Cloud (OCI), AWS, Git/GitHub</p>' +
        '<p><strong>Testing &amp; Automation:</strong> JUnit, Mockito, Selenium, Playwright, Automated Testing, Debugging</p>',
    education:
        '<p><strong>B.Sc. Software Engineering, Ben-Gurion University</strong> (October 2021 – September 2026)</p>' +
        '<p>GPA: 82.5</p>' +
        '<p>Relevant Coursework: Data Structures &amp; Algorithms, Operating Systems, Object-Oriented Programming, Databases, Computer Networks, Machine Learning.</p>' +
        '<p>Academic Highlights: Operating Systems (94), Object-Oriented Programming (89), Formal Software Verification Methods (100).</p>',
    projects:
        '<p><strong>SwipeLab – Gamified Research Labeling Platform</strong> (Java Spring Boot, PostgreSQL, Docker, GitHub Actions, React Native)</p>' +
        '<p>GitHub: https://github.com/SagiEv/SwipeLab</p>' +
        '<ul>' +
        '<li>Developed a collaborative image-labeling system used by a research team of 30+ users as a final-year project under faculty supervision.</li>' +
        '<li>Engineered a scalable Java Spring Boot backend with role-based access control, secure authentication, data integrity mechanisms, and support for concurrent research tasks.</li>' +
        '<li>Developed automated testing and validation workflows to improve backend reliability and identify integration and application failures.</li>' +
        '<li>Built monitoring and dashboard functionality for tracking real-time labeling progress, consensus metrics, and dataset exports.</li>' +
        '<li>Applied object-oriented design, RESTful architecture, and systematic debugging to build maintainable and reliable software.</li>' +
        '</ul>' +
        '<p><strong>JobPilot – AI-Powered Full-Stack Platform</strong> (React, Node.js, FastAPI, LangChain)</p>' +
        '<p>GitHub: https://github.com/SagiEv/JobPilot/</p>' +
        '<ul>' +
        '<li>Developed a full-stack platform to solve the business challenge of job-search friction, streamlining application tracking and networking workflows through a centralized dashboard.</li>' +
        '<li>Engineered AI-powered resume tailoring and CV generation pipelines using Python, FastAPI, LangChain, and LangGraph to automate document adaptation and improve candidate matching.</li>' +
        '<li>Integrated RESTful APIs across React, Node.js/Express, AI services, and Supabase authentication/database services.</li>' +
        '<li>Designed modular backend services with separation of concerns, maintainability, and scalability in mind.</li>' +
        '<li>Leveraged AI-assisted engineering tools including Claude Code and GitHub Copilot for prototyping, implementation, debugging, testing, and iterative development.</li>' +
        '</ul>' +
        '<p><strong>Market Web App – Full-Stack System</strong> (React, Java Spring Boot, PostgreSQL)</p>' +
        '<p>GitHub: https://github.com/SagiEv/sadna_market</p>' +
        '<ul>' +
        '<li>Designed and implemented a modular full-stack marketplace system with scalable backend services and relational database architecture.</li>' +
        '<li>Built RESTful APIs supporting product management, user management, and order-related operations.</li>' +
        '<li>Applied object-oriented design and layered architecture patterns to improve maintainability and separation of concerns.</li>' +
        '<li>Developed and validated backend functionality through unit testing, debugging, and iterative failure resolution to improve reliability.</li>' +
        '<li>Collaborated in a team environment using Git workflows, pull requests, and structured code reviews.</li>' +
        '</ul>',
    experience:
        '<p><strong>Military Service – Artillery Corps Combat Soldier</strong> (07/2017 – 03/2020)</p>' +
        '<ul>' +
        '<li>Led a 10-soldier division in high-pressure environments.</li>' +
        '<li>Recognized for leadership and effective management under stress.</li>' +
        '<li>Awarded "Excellent Soldier" certificate for outstanding performance and commitment.</li>' +
        '</ul>',
    additionalInformation: '<p><strong>Languages:</strong> Hebrew (Native), English (Highly proficient)</p>',
};

describe('cv.service (Classic PDFKit single-page solver)', () => {
    it('keeps scale = 1.0 for short CVs that already fit on a single page', () => {
        const shortCv = {
            summary: '<p>Full-stack software engineer.</p>',
            technicalSkills: '<p>JavaScript, React, Node.js</p>',
            education: '<p>B.Sc. Computer Science</p>',
        };
        const sections = buildSections(shortCv);
        const scale = findOptimalClassicPdfScale(SAMPLE_PERSONAL_INFO, sections, null);

        expect(scale).toBe(1.0);
        const layout = measureClassicLayout(SAMPLE_PERSONAL_INFO, sections, scale, null);
        expect(layout.fits).toBe(true);
        expect(layout.pages).toBe(1);
    });

    it('finds a reflow-aware single-page scale that fills >= 90% of A4 instead of over-shrinking', () => {
        const sections = buildSections(DENSE_CV_DATA);
        const pass1 = measureClassicLayout(SAMPLE_PERSONAL_INFO, sections, 1.0, null);
        expect(pass1.pages).toBeGreaterThan(1);

        // Old naive linear ratio for comparison
        const naiveScale = Math.max(0.65, (pass1.usable / pass1.used) * 0.98);
        const optimalScale = findOptimalClassicPdfScale(SAMPLE_PERSONAL_INFO, sections, null);

        expect(optimalScale).toBeGreaterThan(naiveScale);

        const finalLayout = measureClassicLayout(SAMPLE_PERSONAL_INFO, sections, optimalScale, null);
        expect(finalLayout.fits).toBe(true);
        expect(finalLayout.pages).toBe(1);
        expect(finalLayout.used / finalLayout.usable).toBeGreaterThanOrEqual(0.90);
    });

    it('generates a valid single-page PDF buffer for a dense CV', async () => {
        const buf = await generateCvPdf(SAMPLE_PERSONAL_INFO, DENSE_CV_DATA);
        expect(Buffer.isBuffer(buf)).toBe(true);
        expect(buf.slice(0, 5).toString()).toBe('%PDF-');
        // Verify single PDF page count in trailer/catalog
        const pdfStr = buf.toString('latin1');
        expect(pdfStr).toContain('/Count 1');
    });
});
