'use strict';

const { sanitizeExcelText } = require('../../utils/exportHelpers');
const { formatDateLabel, normalizeBulletsArray, extractFitScore } = require('./exportCommon');

const buildApplicationsSheetData = (apps, tz) => {
    const sorted = [...(apps || [])].sort((a, b) => {
        const tsA = Date.parse(a.last_status_date || a.date || 0) || 0;
        const tsB = Date.parse(b.last_status_date || b.date || 0) || 0;
        return tsB - tsA;
    });

    const columns = [
        { header: 'Company', key: 'company', width: 22 },
        { header: 'Role', key: 'role', width: 26 },
        { header: 'Applied Date', key: 'appliedDate', width: 14, align: 'center' },
        { header: 'Last Updated', key: 'lastUpdated', width: 14, align: 'center' },
        { header: 'Status', key: 'status', width: 15, align: 'center' },
        { header: 'Stage', key: 'stage', width: 16 },
        { header: 'Location', key: 'location', width: 18 },
        { header: 'Fit Score', key: 'fitScore', width: 11, align: 'center' },
        { header: 'Referral', key: 'referral', width: 18 },
        { header: 'CV File', key: 'cvFile', width: 20 },
        { header: 'Job Link', key: 'link', width: 32 },
        { header: 'Rejection Reason', key: 'rejectionReason', width: 26, wrap: true },
        { header: 'Auto Rejected', key: 'autoRejected', width: 13, align: 'center' },
        { header: 'Description', key: 'info', width: 52, wrap: true },
    ];

    const rows = sorted.map((a) => ({
        company: sanitizeExcelText(a.company, 200),
        role: sanitizeExcelText(a.role_id, 250),
        appliedDate: formatDateLabel(a.applied_date || a.date, tz),
        lastUpdated: formatDateLabel(a.last_status_date || a.last_activity_date || a.date, tz),
        status: sanitizeExcelText(a.status || 'Applied', 60),
        stage: sanitizeExcelText(a.stage, 120),
        location: sanitizeExcelText(a.location, 120),
        fitScore: extractFitScore(a),
        referral: sanitizeExcelText(a.referal, 120),
        cvFile: sanitizeExcelText(a.cv_file, 160),
        link: String(a.link || '').trim(),
        rejectionReason: sanitizeExcelText(a.rejection_reason, 2000),
        autoRejected: a.automatic_rejection ? 'Yes' : '',
        info: sanitizeExcelText(a.info),
    }));

    return { columns, rows };
};

const buildInterviewsSheetData = (interviews, tz) => {
    const sorted = [...(interviews || [])].sort((a, b) => {
        const tsA = Date.parse(a.date || 0) || 0;
        const tsB = Date.parse(b.date || 0) || 0;
        return tsB - tsA;
    });

    const columns = [
        { header: 'Company', key: 'company', width: 22 },
        { header: 'Role', key: 'role', width: 24 },
        { header: 'Stage', key: 'stage', width: 18 },
        { header: 'Date', key: 'date', width: 14, align: 'center' },
        { header: 'Decision', key: 'decision', width: 14, align: 'center' },
        { header: 'Keep Doing', key: 'keep', width: 42, wrap: true },
        { header: 'To Improve', key: 'improve', width: 42, wrap: true },
        { header: 'Questions', key: 'questions', width: 38, wrap: true },
        { header: 'Feedback / Notes', key: 'feedback', width: 40, wrap: true },
    ];

    const formatDecision = (d) => {
        const lower = String(d || '').toLowerCase();
        if (lower === 'passed') return 'Passed';
        if (lower === 'failed') return 'Failed';
        return 'Pending';
    };

    const rows = sorted.map((i) => ({
        company: sanitizeExcelText(i.company, 200),
        role: sanitizeExcelText(i.role, 200),
        stage: sanitizeExcelText(i.stage, 120),
        date: formatDateLabel(i.date, tz),
        decision: formatDecision(i.decision),
        keep: sanitizeExcelText(normalizeBulletsArray(i.keep).map((b) => `• ${b}`).join('\n')),
        improve: sanitizeExcelText(normalizeBulletsArray(i.improve).map((b) => `• ${b}`).join('\n')),
        questions: sanitizeExcelText(i.questions),
        feedback: sanitizeExcelText(i.feedback),
    }));

    return { columns, rows };
};

const buildContactsSheetData = (contacts) => {
    const sorted = [...(contacts || [])].sort((a, b) =>
        String(a.company || '').localeCompare(String(b.company || '')) ||
        String(a.name || '').localeCompare(String(b.name || ''))
    );

    const columns = [
        { header: 'Name', key: 'name', width: 24 },
        { header: 'Company', key: 'company', width: 22 },
        { header: 'Relation', key: 'relation', width: 20 },
        { header: 'Connected By', key: 'connectedBy', width: 22 },
        { header: 'Email', key: 'email', width: 28 },
        { header: 'Phone', key: 'phone', width: 18 },
        { header: 'LinkedIn', key: 'linkedin', width: 34 },
        { header: 'Company Careers Link', key: 'link', width: 34 },
    ];

    const rows = sorted.map((c) => ({
        name: sanitizeExcelText(c.name, 160),
        company: sanitizeExcelText(c.company, 160),
        relation: sanitizeExcelText(c.relation, 120),
        connectedBy: sanitizeExcelText(c.connected_by, 160),
        email: String(c.email || '').trim(),
        phone: sanitizeExcelText(c.phone, 60),
        linkedin: String(c.linkedin || '').trim(),
        link: String(c.link || '').trim(),
    }));

    return { columns, rows };
};

module.exports = {
    buildApplicationsSheetData,
    buildInterviewsSheetData,
    buildContactsSheetData,
};
