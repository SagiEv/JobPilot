'use strict';

const ExcelJS = require('exceljs');
const AppError = require('../../utils/AppError');
const applicationsService = require('../applications.service');
const interviewsRepo = require('../../repositories/interviews.repository');
const contactsRepo = require('../../repositories/contacts.repository');
const { getTodayInTimezone } = require('../../utils/timezone.util');
const {
    BRAND,
    sanitizeExcelText,
    addBrandedOverviewSheet,
    addStyledDataSheet,
    attachLogoToWorkbook,
} = require('../../utils/exportHelpers');
const { withExportSlot, resolveTimezone, normalizeBulletsArray } = require('./exportCommon');
const {
    buildApplicationsSheetData,
    buildInterviewsSheetData,
    buildContactsSheetData,
} = require('./sheetBuilders');

const exportApplicationsExcel = async (userId, supabaseClient) => {
    return withExportSlot(async () => {
        const [apps, tz] = await Promise.all([
            applicationsService.getAllApplications(userId, supabaseClient),
            resolveTimezone(userId, supabaseClient),
        ]);

        const today = getTodayInTimezone(tz);
        const workbook = new ExcelJS.Workbook();
        workbook.creator = 'JobPilot';
        workbook.created = new Date();
        const logoId = attachLogoToWorkbook(workbook);

        const total = apps.length;
        const archivedSet = new Set(['rejected', 'ignored', 'withdrawn']);
        const activeCount = apps.filter((a) => !archivedSet.has(String(a.status || '').toLowerCase())).length;
        const interviewingCount = apps.filter((a) => String(a.status || '').toLowerCase() === 'interviewing').length;
        const offerCount = apps.filter((a) => ['offer', 'hired'].includes(String(a.status || '').toLowerCase())).length;

        const statusCounts = new Map();
        for (const a of apps) {
            const label = a.status || 'Applied';
            statusCounts.set(label, (statusCounts.get(label) || 0) + 1);
        }
        const breakdownRows = Array.from(statusCounts.entries())
            .sort((a, b) => b[1] - a[1])
            .map(([status, count]) => [
                status,
                count,
                total > 0 ? `${Math.round((count / total) * 100)}%` : '0%',
            ]);

        addBrandedOverviewSheet(workbook, {
            sheetName: 'Overview',
            title: 'Job Applications Tracker',
            subtitle: `${total} tracked applications`,
            exportedLabel: `Exported ${today}`,
            logoImageId: logoId,
            kpis: [
                { label: 'TOTAL APPLICATIONS', value: total, accentColor: BRAND.primary },
                { label: 'ACTIVE PIPELINE', value: activeCount, accentColor: BRAND.primaryDark },
                { label: 'INTERVIEWING', value: interviewingCount, accentColor: BRAND.warnText },
                { label: 'OFFERS / HIRED', value: offerCount, accentColor: BRAND.successText },
            ],
            breakdown: {
                title: 'Applications by Status',
                headers: ['Status', 'Count', 'Share'],
                rows: breakdownRows,
            },
        });

        const { columns, rows } = buildApplicationsSheetData(apps, tz);
        addStyledDataSheet(workbook, {
            sheetName: 'Applications',
            columns,
            rows,
            statusColumnKey: 'status',
            linkColumnKeys: ['link'],
            rtlAwareKeys: ['company', 'role', 'location', 'referral', 'rejectionReason', 'info'],
            printTitle: 'JobPilot — Job Applications',
        });

        const buffer = await workbook.xlsx.writeBuffer();
        return {
            buffer: Buffer.from(buffer),
            filename: `JobPilot_Applications_${today}.xlsx`,
            contentType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        };
    });
};

const exportInterviewsExcel = async (userId, supabaseClient) => {
    return withExportSlot(async () => {
        const [interviewsRes, reportsRes, tz] = await Promise.all([
            interviewsRepo.findAll(userId, supabaseClient),
            interviewsRepo.getAnalysisReports(userId, supabaseClient),
            resolveTimezone(userId, supabaseClient),
        ]);
        if (interviewsRes.error) throw new AppError(interviewsRes.error.message, 400);

        const interviews = interviewsRes.data || [];
        const latestReport = (reportsRes?.data || [])[0] || null;
        const today = getTodayInTimezone(tz);

        const workbook = new ExcelJS.Workbook();
        workbook.creator = 'JobPilot';
        workbook.created = new Date();
        const logoId = attachLogoToWorkbook(workbook);

        const passed = interviews.filter((i) => String(i.decision || '').toLowerCase() === 'passed').length;
        const failed = interviews.filter((i) => String(i.decision || '').toLowerCase() === 'failed').length;
        const pending = interviews.length - passed - failed;

        const breakdownRows = [];
        if (latestReport?.overall_trends) {
            breakdownRows.push(['Overall Trends', sanitizeExcelText(latestReport.overall_trends, 1000), 'AI Report']);
        }
        normalizeBulletsArray(latestReport?.keep_report).forEach((item) => {
            breakdownRows.push(['Keep Doing', sanitizeExcelText(item, 500), 'Strength']);
        });
        normalizeBulletsArray(latestReport?.improve_report).forEach((item) => {
            breakdownRows.push(['To Improve', sanitizeExcelText(item, 500), 'Growth']);
        });

        addBrandedOverviewSheet(workbook, {
            sheetName: 'Overview',
            title: 'Interview Insights Summary',
            subtitle: `${interviews.length} interview rounds`,
            exportedLabel: `Exported ${today}`,
            logoImageId: logoId,
            kpis: [
                { label: 'TOTAL ROUNDS', value: interviews.length, accentColor: BRAND.primary },
                { label: 'PASSED', value: passed, accentColor: BRAND.successText },
                { label: 'FAILED', value: failed, accentColor: BRAND.dangerText },
                { label: 'PENDING', value: pending, accentColor: BRAND.textSecondary },
            ],
            breakdown: breakdownRows.length > 0
                ? { title: 'Latest AI Coach Analysis', headers: ['Section', 'Insight', 'Type'], rows: breakdownRows }
                : null,
        });

        const { columns, rows } = buildInterviewsSheetData(interviews, tz);
        addStyledDataSheet(workbook, {
            sheetName: 'Interview Rounds',
            columns,
            rows,
            statusColumnKey: 'decision',
            rtlAwareKeys: ['company', 'role', 'stage', 'keep', 'improve', 'questions', 'feedback'],
            printTitle: 'JobPilot — Interview Insights',
        });

        const buffer = await workbook.xlsx.writeBuffer();
        return {
            buffer: Buffer.from(buffer),
            filename: `JobPilot_Interview_Insights_${today}.xlsx`,
            contentType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        };
    });
};

const exportContactsExcel = async (userId, supabaseClient) => {
    return withExportSlot(async () => {
        const [contactsRes, tz] = await Promise.all([
            contactsRepo.findAll(userId, supabaseClient),
            resolveTimezone(userId, supabaseClient),
        ]);
        if (contactsRes.error) throw new AppError(contactsRes.error.message, 400);

        const contacts = contactsRes.data || [];
        const today = getTodayInTimezone(tz);

        const workbook = new ExcelJS.Workbook();
        workbook.creator = 'JobPilot';
        workbook.created = new Date();
        const logoId = attachLogoToWorkbook(workbook);

        const companyCounts = new Map();
        for (const c of contacts) {
            const comp = (c.company || 'Independent / Other').trim();
            companyCounts.set(comp, (companyCounts.get(comp) || 0) + 1);
        }
        const topCompanies = Array.from(companyCounts.entries())
            .sort((a, b) => b[1] - a[1])
            .slice(0, 15)
            .map(([company, count]) => [
                company,
                count,
                contacts.length > 0 ? `${Math.round((count / contacts.length) * 100)}%` : '0%',
            ]);

        const withLinkedin = contacts.filter((c) => c.linkedin && String(c.linkedin).trim()).length;
        const withEmail = contacts.filter((c) => c.email && String(c.email).trim()).length;

        addBrandedOverviewSheet(workbook, {
            sheetName: 'Overview',
            title: 'Network Edge Contact Directory',
            subtitle: `${contacts.length} networking contacts`,
            exportedLabel: `Exported ${today}`,
            logoImageId: logoId,
            kpis: [
                { label: 'TOTAL CONTACTS', value: contacts.length, accentColor: BRAND.primary },
                { label: 'COMPANIES', value: companyCounts.size, accentColor: BRAND.primaryDark },
                { label: 'WITH LINKEDIN', value: withLinkedin, accentColor: BRAND.successText },
                { label: 'WITH EMAIL', value: withEmail, accentColor: BRAND.warnText },
            ],
            breakdown: {
                title: 'Contacts by Company (Top 15)',
                headers: ['Company', 'Contacts', 'Share'],
                rows: topCompanies,
            },
        });

        const { columns, rows } = buildContactsSheetData(contacts);
        addStyledDataSheet(workbook, {
            sheetName: 'Network Contacts',
            columns,
            rows,
            linkColumnKeys: ['linkedin', 'link'],
            emailColumnKeys: ['email'],
            rtlAwareKeys: ['name', 'company', 'relation', 'connectedBy'],
            printTitle: 'JobPilot — Network Edge Contacts',
        });

        const buffer = await workbook.xlsx.writeBuffer();
        return {
            buffer: Buffer.from(buffer),
            filename: `JobPilot_Network_Contacts_${today}.xlsx`,
            contentType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        };
    });
};

const exportAllWorkspaceExcel = async (userId, supabaseClient) => {
    return withExportSlot(async () => {
        const [apps, interviewsRes, contactsRes, tz] = await Promise.all([
            applicationsService.getAllApplications(userId, supabaseClient),
            interviewsRepo.findAll(userId, supabaseClient),
            contactsRepo.findAll(userId, supabaseClient),
            resolveTimezone(userId, supabaseClient),
        ]);

        if (interviewsRes.error) throw new AppError(interviewsRes.error.message, 400);
        if (contactsRes.error) throw new AppError(contactsRes.error.message, 400);

        const interviews = interviewsRes.data || [];
        const contacts = contactsRes.data || [];
        const today = getTodayInTimezone(tz);

        const workbook = new ExcelJS.Workbook();
        workbook.creator = 'JobPilot';
        workbook.created = new Date();
        const logoId = attachLogoToWorkbook(workbook);

        const archivedSet = new Set(['rejected', 'ignored', 'withdrawn']);
        const activeApps = apps.filter((a) => !archivedSet.has(String(a.status || '').toLowerCase())).length;

        addBrandedOverviewSheet(workbook, {
            sheetName: 'Overview',
            title: 'Full Workspace Export',
            subtitle: 'Applications, Interview Insights & Network Contacts',
            exportedLabel: `Exported ${today}`,
            logoImageId: logoId,
            kpis: [
                { label: 'APPLICATIONS', value: apps.length, accentColor: BRAND.primary },
                { label: 'ACTIVE APPS', value: activeApps, accentColor: BRAND.primaryDark },
                { label: 'INTERVIEW ROUNDS', value: interviews.length, accentColor: BRAND.warnText },
                { label: 'NETWORK CONTACTS', value: contacts.length, accentColor: BRAND.successText },
            ],
            breakdown: {
                title: 'Included Sheets',
                headers: ['Worksheet', 'Rows', 'Purpose'],
                rows: [
                    ['Applications', apps.length, 'Tracked job applications & full descriptions'],
                    ['Interview Rounds', interviews.length, 'Interview notes, keep/improve & decisions'],
                    ['Network Contacts', contacts.length, 'Network Edge directory & links'],
                ],
            },
        });

        const appSheet = buildApplicationsSheetData(apps, tz);
        addStyledDataSheet(workbook, {
            sheetName: 'Applications',
            columns: appSheet.columns,
            rows: appSheet.rows,
            statusColumnKey: 'status',
            linkColumnKeys: ['link'],
            rtlAwareKeys: ['company', 'role', 'location', 'referral', 'rejectionReason', 'info'],
            printTitle: 'JobPilot — Job Applications',
        });

        const intSheet = buildInterviewsSheetData(interviews, tz);
        addStyledDataSheet(workbook, {
            sheetName: 'Interview Rounds',
            columns: intSheet.columns,
            rows: intSheet.rows,
            statusColumnKey: 'decision',
            rtlAwareKeys: ['company', 'role', 'stage', 'keep', 'improve', 'questions', 'feedback'],
            printTitle: 'JobPilot — Interview Insights',
        });

        const contactSheet = buildContactsSheetData(contacts);
        addStyledDataSheet(workbook, {
            sheetName: 'Network Contacts',
            columns: contactSheet.columns,
            rows: contactSheet.rows,
            linkColumnKeys: ['linkedin', 'link'],
            emailColumnKeys: ['email'],
            rtlAwareKeys: ['name', 'company', 'relation', 'connectedBy'],
            printTitle: 'JobPilot — Network Contacts',
        });

        const buffer = await workbook.xlsx.writeBuffer();
        return {
            buffer: Buffer.from(buffer),
            filename: `JobPilot_Workspace_${today}.xlsx`,
            contentType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        };
    });
};

module.exports = {
    exportApplicationsExcel,
    exportInterviewsExcel,
    exportContactsExcel,
    exportAllWorkspaceExcel,
};
