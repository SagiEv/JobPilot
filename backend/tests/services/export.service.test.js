'use strict';

const ExcelJS = require('exceljs');
const JSZip = require('jszip');

jest.mock('../../services/applications.service');
jest.mock('../../services/settings.service');
jest.mock('../../repositories/interviews.repository');
jest.mock('../../repositories/contacts.repository');

const applicationsService = require('../../services/applications.service');
const settingsService = require('../../services/settings.service');
const interviewsRepo = require('../../repositories/interviews.repository');
const contactsRepo = require('../../repositories/contacts.repository');
const exportService = require('../../services/export.service');
const { sanitizeExcelText, detectTextDirection, MAX_EXCEL_CELL_CHARS } = require('../../utils/exportHelpers');

describe('export.service — Branded Excel, Word (.docx) BiDi & vCard Exports', () => {
    const userId = 'user-123';
    const mockClient = {};

    beforeEach(() => {
        jest.clearAllMocks();
        settingsService.getSettings.mockResolvedValue({ timezone: 'Asia/Jerusalem' });
    });

    describe('exportHelpers', () => {
        it('detects Hebrew RTL vs English LTR accurately', () => {
            expect(detectTextDirection('הראיון היה מצוין עם צוות Node.js')).toBe('rtl');
            expect(detectTextDirection('Strong system design with PostgreSQL')).toBe('ltr');
            expect(detectTextDirection('')).toBe('ltr');
        });

        it('guards against formula injection and truncates cells above 30,000 chars', () => {
            expect(sanitizeExcelText('=HYPERLINK("http://evil")')).toBe('\'=HYPERLINK("http://evil")');
            expect(sanitizeExcelText('+CMD()')).toBe('\'+CMD()');
            const huge = 'a'.repeat(40000);
            const sanitized = sanitizeExcelText(huge);
            expect(sanitized.length).toBeLessThanOrEqual(MAX_EXCEL_CELL_CHARS);
            expect(sanitized).toMatch(/\[truncated\]$/);
        });
    });

    describe('exportApplicationsExcel', () => {
        it('builds branded Overview + Applications workbook with embedded PNG logo, AutoFilter, links, info, and RTL alignment', async () => {
            applicationsService.getAllApplications.mockResolvedValue([
                {
                    id: 1,
                    company: 'Acme Corp',
                    role_id: 'Backend Engineer',
                    applied_date: '2026-10-01',
                    last_status_date: '2026-10-10',
                    status: 'Interviewing',
                    stage: 'Technical',
                    location: 'Tel Aviv',
                    fit_analysis_ai: { ai_score: 88 },
                    referal: 'Dana',
                    cv_file: 'Main_CV.pdf',
                    link: 'https://acme.com/jobs/1',
                    rejection_reason: '',
                    automatic_rejection: false,
                    info: 'Build scalable Node.js services',
                },
                {
                    id: 2,
                    company: 'חברת טק',
                    role_id: 'מפתח פולסטאק',
                    applied_date: '2026-09-15',
                    last_status_date: '2026-09-25',
                    status: 'Rejected',
                    stage: '',
                    location: 'תל אביב',
                    fit_score_deterministic: 72,
                    referal: '',
                    cv_file: '',
                    link: '',
                    rejection_reason: 'המשרה נסגרה',
                    automatic_rejection: true,
                    info: 'תיאור משרה מפורט בעברית עם Node.js ו-React',
                },
            ]);

            const result = await exportService.exportApplicationsExcel(userId, mockClient);
            expect(result.filename).toMatch(/^JobPilot_Applications_\d{4}-\d{2}-\d{2}\.xlsx$/);

            const wb = new ExcelJS.Workbook();
            await wb.xlsx.load(result.buffer);

            expect(wb.worksheets.map((s) => s.name)).toEqual(['Overview', 'Applications']);
            expect(wb.model.media.length).toBe(1);

            const appSheet = wb.getWorksheet('Applications');
            expect(appSheet.autoFilter).toBeDefined();
            expect(appSheet.views[0].ySplit).toBe(1);
            expect(appSheet.getRow(1).getCell(1).value).toBe('Company');
            expect(appSheet.getRow(1).getCell(14).value).toBe('Description');

            // Row 2 is newest (Acme Corp)
            expect(appSheet.getRow(2).getCell(1).value).toBe('Acme Corp');
            expect(appSheet.getRow(2).getCell(8).value).toBe('88%');
            expect(appSheet.getRow(2).getCell(11).value).toEqual({
                text: 'https://acme.com/jobs/1',
                hyperlink: 'https://acme.com/jobs/1',
            });
            expect(appSheet.getRow(2).getCell(14).value).toBe('Build scalable Node.js services');

            // Row 3 is Hebrew RTL row — description should be right-aligned with native RTL reading order
            expect(appSheet.getRow(3).getCell(14).alignment.horizontal).toBe('right');
            expect(appSheet.getRow(3).getCell(14).alignment.readingOrder).toBe('rtl');
        });
    });

    describe('exportInterviewsDocx', () => {
        it('generates valid .docx with embedded logo PNG and native w:bidi on Hebrew paragraphs', async () => {
            interviewsRepo.findAll.mockResolvedValue({
                data: [
                    {
                        id: 1,
                        company: 'Google',
                        role: 'SWE',
                        stage: 'Technical',
                        date: '2026-11-10',
                        decision: 'passed',
                        keep: ['Explained tradeoffs clearly', 'הסברתי בצורה מסודרת את הארכיטקטורה של Node.js'],
                        improve: ['Practice DP edge cases', 'לחדד שאלות על בסיסי נתונים מבוזרים'],
                        questions: 'Design a rate limiter\nאיך היית מתכנן מערכת תורים?',
                        feedback: 'Strong interview overall',
                    },
                ],
                error: null,
            });
            interviewsRepo.getAnalysisReports.mockResolvedValue({
                data: [
                    {
                        overall_trends: 'Strong technical fundamentals across rounds.',
                        keep_report: ['Clear communication'],
                        improve_report: ['System design pacing'],
                    },
                ],
                error: null,
            });

            const result = await exportService.exportInterviewsDocx(userId, mockClient);
            expect(result.filename).toMatch(/^JobPilot_Interview_Insights_\d{4}-\d{2}-\d{2}\.docx$/);
            expect(result.buffer.slice(0, 2).toString('utf8')).toBe('PK');

            const zip = await JSZip.loadAsync(result.buffer);
            const mediaFiles = Object.keys(zip.files).filter((f) => f.startsWith('word/media/'));
            expect(mediaFiles.length).toBeGreaterThanOrEqual(1);

            const docXml = await zip.file('word/document.xml').async('string');
            expect(docXml).toContain('JobPilot');
            expect(docXml).toContain('AI CAREER COACH ANALYSIS');
            expect(docXml).toContain('Google');
            expect(docXml).toContain('הסברתי בצורה מסודרת את הארכיטקטורה של Node.js');
            // OpenXML native RTL marker for Hebrew paragraphs
            expect(docXml).toContain('<w:bidi/>');
            expect(docXml).toContain('<w:rtl/>');
        });
    });

    describe('exportContactsExcel & exportContactsVcf', () => {
        const sampleContacts = [
            {
                id: 1,
                name: 'Maya Levi',
                company: 'JFrog',
                relation: 'Engineering Manager',
                connected_by: 'University',
                email: 'maya@jfrog.com',
                phone: '+972-50-1234567',
                linkedin: 'https://linkedin.com/in/maya',
                link: 'https://join.jfrog.com/positions/',
            },
        ];

        it('builds branded Network Contacts workbook with mailto and https hyperlinks', async () => {
            contactsRepo.findAll.mockResolvedValue({ data: sampleContacts, error: null });
            const result = await exportService.exportContactsExcel(userId, mockClient);

            const wb = new ExcelJS.Workbook();
            await wb.xlsx.load(result.buffer);
            expect(wb.worksheets.map((s) => s.name)).toEqual(['Overview', 'Network Contacts']);
            expect(wb.model.media.length).toBe(1);

            const sheet = wb.getWorksheet('Network Contacts');
            expect(sheet.getRow(2).getCell(5).value).toEqual({
                text: 'maya@jfrog.com',
                hyperlink: 'mailto:maya@jfrog.com',
            });
            expect(sheet.getRow(2).getCell(7).value).toEqual({
                text: 'https://linkedin.com/in/maya',
                hyperlink: 'https://linkedin.com/in/maya',
            });
        });

        it('builds valid vCard 3.0 (.vcf) output', async () => {
            contactsRepo.findAll.mockResolvedValue({ data: sampleContacts, error: null });
            const result = await exportService.exportContactsVcf(userId, mockClient);
            const text = result.buffer.toString('utf8');

            expect(result.filename).toMatch(/\.vcf$/);
            expect(text).toContain('BEGIN:VCARD');
            expect(text).toContain('VERSION:3.0');
            expect(text).toContain('FN:Maya Levi');
            expect(text).toContain('ORG:JFrog');
            expect(text).toContain('EMAIL;TYPE=INTERNET:maya@jfrog.com');
            expect(text).toContain('END:VCARD');
        });
    });

    describe('exportAllWorkspaceExcel', () => {
        it('combines Overview, Applications, Interview Rounds, and Network Contacts with 1 deduplicated logo', async () => {
            applicationsService.getAllApplications.mockResolvedValue([{ id: 1, company: 'Stripe', status: 'Applied' }]);
            interviewsRepo.findAll.mockResolvedValue({ data: [{ id: 1, company: 'Stripe', stage: 'HR' }], error: null });
            contactsRepo.findAll.mockResolvedValue({ data: [{ id: 1, name: 'Dan', company: 'Stripe' }], error: null });

            const result = await exportService.exportAllWorkspaceExcel(userId, mockClient);
            const wb = new ExcelJS.Workbook();
            await wb.xlsx.load(result.buffer);

            expect(wb.worksheets.map((s) => s.name)).toEqual([
                'Overview',
                'Applications',
                'Interview Rounds',
                'Network Contacts',
            ]);
            expect(wb.model.media.length).toBe(1);
        });
    });
});
