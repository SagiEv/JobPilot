'use strict';

const ExcelJS = require('exceljs');
const {
    Document,
    Packer,
    Paragraph,
    TextRun,
    Table,
    TableRow,
    TableCell,
    WidthType,
    AlignmentType,
    BorderStyle,
    ShadingType,
    ImageRun,
    Footer,
    PageNumber,
    HeadingLevel,
} = require('docx');

const AppError = require('../utils/AppError');
const applicationsService = require('./applications.service');
const interviewsRepo = require('../repositories/interviews.repository');
const contactsRepo = require('../repositories/contacts.repository');
const settingsService = require('./settings.service');
const { formatDayInTimezone, getTodayInTimezone, DEFAULT_TIMEZONE } = require('../utils/timezone.util');
const {
    BRAND,
    getLogoBuffer,
    detectTextDirection,
    sanitizeExcelText,
    addBrandedOverviewSheet,
    addStyledDataSheet,
    attachLogoToWorkbook,
} = require('../utils/exportHelpers');

// Lightweight concurrency limiter so simultaneous exports stay well within the 956 MiB VM RAM budget
const DEFAULT_EXPORT_MAX_CONCURRENCY = Math.max(1, Number(process.env.EXPORT_MAX_CONCURRENCY) || 3);
let activeExports = 0;
const exportQueue = [];

async function withExportSlot(fn) {
    if (activeExports >= DEFAULT_EXPORT_MAX_CONCURRENCY) {
        await new Promise((resolve) => exportQueue.push(resolve));
    }
    activeExports += 1;
    try {
        return await fn();
    } finally {
        activeExports = Math.max(0, activeExports - 1);
        const next = exportQueue.shift();
        if (next) next();
    }
}

const resolveTimezone = async (userId, supabaseClient) => {
    try {
        const s = await settingsService.getSettings(userId, supabaseClient);
        return s?.timezone || DEFAULT_TIMEZONE;
    } catch {
        return DEFAULT_TIMEZONE;
    }
};

const formatDateLabel = (rawDate, tz) => {
    if (!rawDate) return '';
    return formatDayInTimezone(rawDate, tz) || String(rawDate).slice(0, 10);
};

const normalizeBulletsArray = (raw) => {
    if (Array.isArray(raw)) {
        return raw.map((item) => String(item || '').trim()).filter(Boolean);
    }
    if (typeof raw === 'string' && raw.trim()) {
        return raw
            .split(/\r?\n/)
            .map((line) => line.replace(/^[-*•]\s*/, '').trim())
            .filter(Boolean);
    }
    return [];
};

const extractFitScore = (app) => {
    const aiScore = app?.fit_analysis_ai?.ai_score ?? app?.fit_analysis_ai?.overall_score;
    if (typeof aiScore === 'number' && Number.isFinite(aiScore)) return `${Math.round(aiScore)}%`;
    if (typeof app?.fit_score_deterministic === 'number' && Number.isFinite(app.fit_score_deterministic)) {
        return `${Math.round(app.fit_score_deterministic)}%`;
    }
    return '';
};

// ── Sheet population helpers (reused by single exports & full workspace backup) ─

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

// ── 1. Applications Excel Export ─────────────────────────────────────────────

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

// ── 2. Interview Insights Word (.docx) Export (Native Hebrew RTL / English LTR) ─

const makeBiDiParagraph = (text, {
    bold = false,
    italics = false,
    size = 21, // half-points (21 = 10.5pt)
    color = BRAND.text,
    spacingBefore = 40,
    spacingAfter = 80,
    bullet = false,
    prefix = '',
} = {}) => {
    const clean = String(text || '').trim();
    const isRtl = detectTextDirection(clean) === 'rtl';
    const displayText = bullet ? `${prefix || '• '}${clean}` : `${prefix}${clean}`;

    return new Paragraph({
        bidirectional: isRtl,
        alignment: isRtl ? AlignmentType.RIGHT : AlignmentType.LEFT,
        indent: bullet ? (isRtl ? { right: 260 } : { left: 260 }) : undefined,
        spacing: { before: spacingBefore, after: spacingAfter, line: 276 },
        children: [
            new TextRun({
                text: displayText,
                bold,
                italics,
                size,
                color,
                font: 'Calibri',
                rightToLeft: isRtl,
            }),
        ],
    });
};

const makeDecisionBadgeRun = (decision) => {
    const lower = String(decision || '').toLowerCase();
    if (lower === 'passed') {
        return new TextRun({ text: '  [PASSED]', bold: true, size: 19, color: BRAND.successText, font: 'Calibri' });
    }
    if (lower === 'failed') {
        return new TextRun({ text: '  [FAILED]', bold: true, size: 19, color: BRAND.dangerText, font: 'Calibri' });
    }
    return new TextRun({ text: '  [PENDING]', bold: true, size: 19, color: BRAND.textMuted, font: 'Calibri' });
};

const makeShadedBox = ({ title, titleColor, fillHex, accentHex, lines = [] }) => {
    const children = [
        new Paragraph({
            spacing: { before: 40, after: 80 },
            children: [
                new TextRun({
                    text: title,
                    bold: true,
                    size: 20,
                    color: titleColor,
                    font: 'Calibri',
                }),
            ],
        }),
        ...lines.map((line) =>
            makeBiDiParagraph(line, {
                bullet: true,
                size: 20,
                color: BRAND.text,
                spacingBefore: 20,
                spacingAfter: 50,
            })
        ),
    ];

    return new Table({
        width: { size: 100, type: WidthType.PERCENTAGE },
        rows: [
            new TableRow({
                children: [
                    new TableCell({
                        shading: { type: ShadingType.CLEAR, color: 'auto', fill: fillHex },
                        margins: { top: 120, bottom: 120, left: 180, right: 180 },
                        borders: {
                            top: { style: BorderStyle.SINGLE, size: 4, color: BRAND.border },
                            bottom: { style: BorderStyle.SINGLE, size: 4, color: BRAND.border },
                            right: { style: BorderStyle.SINGLE, size: 4, color: BRAND.border },
                            left: { style: BorderStyle.SINGLE, size: 18, color: accentHex },
                        },
                        children,
                    }),
                ],
            }),
        ],
    });
};

const exportInterviewsDocx = async (userId, supabaseClient) => {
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
        const logoBuffer = getLogoBuffer();

        const passedCount = interviews.filter((i) => String(i.decision || '').toLowerCase() === 'passed').length;
        const failedCount = interviews.filter((i) => String(i.decision || '').toLowerCase() === 'failed').length;
        const pendingCount = interviews.length - passedCount - failedCount;

        const docChildren = [];

        // 1. Branded Header Banner Table (with ~15 KB PNG logo)
        const headerLeftChildren = [];
        if (logoBuffer) {
            headerLeftChildren.push(
                new Paragraph({
                    alignment: AlignmentType.CENTER,
                    children: [
                        new ImageRun({
                            data: logoBuffer,
                            transformation: { width: 40, height: 40 },
                            type: 'png',
                        }),
                    ],
                })
            );
        } else {
            headerLeftChildren.push(
                new Paragraph({
                    alignment: AlignmentType.CENTER,
                    children: [new TextRun({ text: 'JP', bold: true, size: 28, color: BRAND.white, font: 'Calibri' })],
                })
            );
        }

        docChildren.push(
            new Table({
                width: { size: 100, type: WidthType.PERCENTAGE },
                rows: [
                    new TableRow({
                        children: [
                            new TableCell({
                                width: { size: 12, type: WidthType.PERCENTAGE },
                                shading: { type: ShadingType.CLEAR, color: 'auto', fill: BRAND.primaryDark },
                                margins: { top: 160, bottom: 160, left: 120, right: 120 },
                                borders: {
                                    top: { style: BorderStyle.NONE },
                                    bottom: { style: BorderStyle.NONE },
                                    left: { style: BorderStyle.NONE },
                                    right: { style: BorderStyle.NONE },
                                },
                                children: headerLeftChildren,
                            }),
                            new TableCell({
                                width: { size: 88, type: WidthType.PERCENTAGE },
                                shading: { type: ShadingType.CLEAR, color: 'auto', fill: BRAND.primaryDark },
                                margins: { top: 140, bottom: 140, left: 140, right: 180 },
                                borders: {
                                    top: { style: BorderStyle.NONE },
                                    bottom: { style: BorderStyle.NONE },
                                    left: { style: BorderStyle.NONE },
                                    right: { style: BorderStyle.NONE },
                                },
                                children: [
                                    new Paragraph({
                                        spacing: { after: 30 },
                                        children: [
                                            new TextRun({
                                                text: 'JobPilot',
                                                bold: true,
                                                size: 20,
                                                color: BRAND.primaryLight,
                                                font: 'Calibri',
                                            }),
                                        ],
                                    }),
                                    new Paragraph({
                                        spacing: { after: 30 },
                                        children: [
                                            new TextRun({
                                                text: 'Interview Insights & Reflection Report',
                                                bold: true,
                                                size: 32,
                                                color: BRAND.white,
                                                font: 'Calibri',
                                            }),
                                        ],
                                    }),
                                    new Paragraph({
                                        children: [
                                            new TextRun({
                                                text: `Exported ${today}  •  ${interviews.length} interview round${interviews.length === 1 ? '' : 's'}`,
                                                size: 18,
                                                color: 'D6E4FF',
                                                font: 'Calibri',
                                            }),
                                        ],
                                    }),
                                ],
                            }),
                        ],
                    }),
                ],
            }),
            new Paragraph({ spacing: { before: 120, after: 80 }, children: [] })
        );

        // 2. KPI Summary Strip
        const kpiCards = [
            { label: 'TOTAL ROUNDS', value: String(interviews.length), color: BRAND.primary },
            { label: 'PASSED', value: String(passedCount), color: BRAND.successText },
            { label: 'FAILED', value: String(failedCount), color: BRAND.dangerText },
            { label: 'PENDING', value: String(pendingCount), color: BRAND.textSecondary },
        ];
        docChildren.push(
            new Table({
                width: { size: 100, type: WidthType.PERCENTAGE },
                rows: [
                    new TableRow({
                        children: kpiCards.map(
                            (k) =>
                                new TableCell({
                                    width: { size: 25, type: WidthType.PERCENTAGE },
                                    shading: { type: ShadingType.CLEAR, color: 'auto', fill: BRAND.zebra },
                                    margins: { top: 100, bottom: 100, left: 100, right: 100 },
                                    borders: {
                                        top: { style: BorderStyle.SINGLE, size: 4, color: BRAND.border },
                                        left: { style: BorderStyle.SINGLE, size: 4, color: BRAND.border },
                                        right: { style: BorderStyle.SINGLE, size: 4, color: BRAND.border },
                                        bottom: { style: BorderStyle.SINGLE, size: 12, color: k.color },
                                    },
                                    children: [
                                        new Paragraph({
                                            alignment: AlignmentType.CENTER,
                                            spacing: { after: 30 },
                                            children: [
                                                new TextRun({
                                                    text: k.label,
                                                    bold: true,
                                                    size: 16,
                                                    color: BRAND.textSecondary,
                                                    font: 'Calibri',
                                                }),
                                            ],
                                        }),
                                        new Paragraph({
                                            alignment: AlignmentType.CENTER,
                                            children: [
                                                new TextRun({
                                                    text: k.value,
                                                    bold: true,
                                                    size: 30,
                                                    color: k.color,
                                                    font: 'Calibri',
                                                }),
                                            ],
                                        }),
                                    ],
                                })
                        ),
                    }),
                ],
            }),
            new Paragraph({ spacing: { before: 140, after: 80 }, children: [] })
        );

        // 3. AI Career Coach Synthesis Callout (if present)
        if (latestReport) {
            const reportChildren = [
                new Paragraph({
                    spacing: { after: 80 },
                    children: [
                        new TextRun({
                            text: 'AI CAREER COACH ANALYSIS',
                            bold: true,
                            size: 20,
                            color: BRAND.primaryDark,
                            font: 'Calibri',
                        }),
                    ],
                }),
            ];

            if (latestReport.overall_trends) {
                reportChildren.push(
                    makeBiDiParagraph(latestReport.overall_trends, {
                        size: 21,
                        color: BRAND.text,
                        spacingBefore: 40,
                        spacingAfter: 100,
                    })
                );
            }

            const keepList = normalizeBulletsArray(latestReport.keep_report);
            if (keepList.length > 0) {
                reportChildren.push(
                    new Paragraph({
                        spacing: { before: 60, after: 40 },
                        children: [
                            new TextRun({
                                text: 'Recurring Strengths to Keep',
                                bold: true,
                                size: 20,
                                color: BRAND.successText,
                                font: 'Calibri',
                            }),
                        ],
                    }),
                    ...keepList.map((pt) => makeBiDiParagraph(pt, { bullet: true, size: 20 }))
                );
            }

            const improveList = normalizeBulletsArray(latestReport.improve_report);
            if (improveList.length > 0) {
                reportChildren.push(
                    new Paragraph({
                        spacing: { before: 80, after: 40 },
                        children: [
                            new TextRun({
                                text: 'Priority Growth Areas',
                                bold: true,
                                size: 20,
                                color: BRAND.warnText,
                                font: 'Calibri',
                            }),
                        ],
                    }),
                    ...improveList.map((pt) => makeBiDiParagraph(pt, { bullet: true, size: 20 }))
                );
            }

            docChildren.push(
                new Table({
                    width: { size: 100, type: WidthType.PERCENTAGE },
                    rows: [
                        new TableRow({
                            children: [
                                new TableCell({
                                    shading: { type: ShadingType.CLEAR, color: 'auto', fill: BRAND.primaryLight },
                                    margins: { top: 140, bottom: 140, left: 200, right: 200 },
                                    borders: {
                                        top: { style: BorderStyle.SINGLE, size: 4, color: BRAND.border },
                                        bottom: { style: BorderStyle.SINGLE, size: 4, color: BRAND.border },
                                        right: { style: BorderStyle.SINGLE, size: 4, color: BRAND.border },
                                        left: { style: BorderStyle.SINGLE, size: 20, color: BRAND.primary },
                                    },
                                    children: reportChildren,
                                }),
                            ],
                        }),
                    ],
                }),
                new Paragraph({ spacing: { before: 160, after: 80 }, children: [] })
            );
        }

        // 4. Per-Company Interview Rounds (grouped newest first)
        if (interviews.length === 0) {
            docChildren.push(
                makeBiDiParagraph('No interview insights recorded yet.', {
                    italics: true,
                    color: BRAND.textMuted,
                    spacingBefore: 120,
                })
            );
        } else {
            const sorted = [...interviews].sort(
                (a, b) => (Date.parse(b.date || 0) || 0) - (Date.parse(a.date || 0) || 0)
            );
            const grouped = new Map();
            for (const item of sorted) {
                const companyKey = (item.company || 'Unspecified Company').trim();
                if (!grouped.has(companyKey)) grouped.set(companyKey, []);
                grouped.get(companyKey).push(item);
            }

            for (const [companyName, rounds] of grouped.entries()) {
                const companyRtl = detectTextDirection(companyName) === 'rtl';
                docChildren.push(
                    new Paragraph({
                        heading: HeadingLevel.HEADING_2,
                        bidirectional: companyRtl,
                        alignment: companyRtl ? AlignmentType.RIGHT : AlignmentType.LEFT,
                        spacing: { before: 220, after: 80 },
                        border: {
                            bottom: { style: BorderStyle.SINGLE, size: 10, color: BRAND.primary },
                        },
                        children: [
                            new TextRun({
                                text: companyName,
                                bold: true,
                                size: 28,
                                color: BRAND.primaryDark,
                                font: 'Calibri',
                                rightToLeft: companyRtl,
                            }),
                            new TextRun({
                                text: `  (${rounds.length} round${rounds.length === 1 ? '' : 's'})`,
                                size: 20,
                                color: BRAND.textMuted,
                                font: 'Calibri',
                            }),
                        ],
                    })
                );

                for (const round of rounds) {
                    const metaParts = [
                        round.stage || 'Interview Round',
                        round.role || '',
                        formatDateLabel(round.date, tz),
                    ].filter(Boolean);

                    const metaLine = metaParts.join('  •  ');
                    const metaRtl = detectTextDirection(metaLine) === 'rtl';

                    docChildren.push(
                        new Paragraph({
                            bidirectional: metaRtl,
                            alignment: metaRtl ? AlignmentType.RIGHT : AlignmentType.LEFT,
                            spacing: { before: 120, after: 60 },
                            children: [
                                new TextRun({
                                    text: metaLine,
                                    bold: true,
                                    size: 22,
                                    color: BRAND.text,
                                    font: 'Calibri',
                                    rightToLeft: metaRtl,
                                }),
                                makeDecisionBadgeRun(round.decision),
                            ],
                        })
                    );

                    const keepItems = normalizeBulletsArray(round.keep);
                    if (keepItems.length > 0) {
                        docChildren.push(
                            makeShadedBox({
                                title: 'Keep Doing',
                                titleColor: BRAND.successText,
                                fillHex: BRAND.successBg,
                                accentHex: BRAND.successText,
                                lines: keepItems,
                            }),
                            new Paragraph({ spacing: { before: 40, after: 40 }, children: [] })
                        );
                    }

                    const improveItems = normalizeBulletsArray(round.improve);
                    if (improveItems.length > 0) {
                        docChildren.push(
                            makeShadedBox({
                                title: 'To Improve',
                                titleColor: BRAND.warnText,
                                fillHex: BRAND.warnBg,
                                accentHex: BRAND.warnText,
                                lines: improveItems,
                            }),
                            new Paragraph({ spacing: { before: 40, after: 40 }, children: [] })
                        );
                    }

                    if (round.questions && String(round.questions).trim()) {
                        docChildren.push(
                            new Paragraph({
                                spacing: { before: 60, after: 20 },
                                children: [
                                    new TextRun({
                                        text: 'Questions Asked',
                                        bold: true,
                                        size: 19,
                                        color: BRAND.textSecondary,
                                        font: 'Calibri',
                                    }),
                                ],
                            }),
                            ...String(round.questions)
                                .split(/\r?\n/)
                                .map((l) => l.trim())
                                .filter(Boolean)
                                .map((line) => makeBiDiParagraph(line, { size: 20, spacingBefore: 10, spacingAfter: 40 }))
                        );
                    }

                    if (round.feedback && String(round.feedback).trim()) {
                        docChildren.push(
                            new Paragraph({
                                spacing: { before: 60, after: 20 },
                                children: [
                                    new TextRun({
                                        text: 'Feedback & Notes',
                                        bold: true,
                                        size: 19,
                                        color: BRAND.textSecondary,
                                        font: 'Calibri',
                                    }),
                                ],
                            }),
                            ...String(round.feedback)
                                .split(/\r?\n/)
                                .map((l) => l.trim())
                                .filter(Boolean)
                                .map((line) => makeBiDiParagraph(line, { size: 20, spacingBefore: 10, spacingAfter: 40 }))
                        );
                    }
                }
            }
        }

        const doc = new Document({
            creator: 'JobPilot',
            title: 'JobPilot — Interview Insights Report',
            sections: [
                {
                    properties: {
                        page: {
                            margin: { top: 720, bottom: 720, left: 820, right: 820 },
                        },
                    },
                    footers: {
                        default: new Footer({
                            children: [
                                new Paragraph({
                                    alignment: AlignmentType.CENTER,
                                    children: [
                                        new TextRun({
                                            text: `Generated by JobPilot  •  ${today}  •  Page `,
                                            size: 16,
                                            color: BRAND.textMuted,
                                            font: 'Calibri',
                                        }),
                                        new TextRun({
                                            children: [PageNumber.CURRENT],
                                            size: 16,
                                            color: BRAND.textMuted,
                                            font: 'Calibri',
                                        }),
                                        new TextRun({
                                            text: ' of ',
                                            size: 16,
                                            color: BRAND.textMuted,
                                            font: 'Calibri',
                                        }),
                                        new TextRun({
                                            children: [PageNumber.TOTAL_PAGES],
                                            size: 16,
                                            color: BRAND.textMuted,
                                            font: 'Calibri',
                                        }),
                                    ],
                                }),
                            ],
                        }),
                    },
                    children: docChildren,
                },
            ],
        });

        const buffer = await Packer.toBuffer(doc);
        return {
            buffer: Buffer.from(buffer),
            filename: `JobPilot_Interview_Insights_${today}.docx`,
            contentType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
        };
    });
};

// ── 3. Interview Insights Excel Export (Companion Format) ────────────────────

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

// ── 4. Network Edge Contacts Exports (.xlsx & .vcf) ──────────────────────────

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

const escapeVcfValue = (val) =>
    String(val || '')
        .replace(/\\/g, '\\\\')
        .replace(/\r?\n/g, '\\n')
        .replace(/;/g, '\\;')
        .replace(/,/g, '\\,')
        .trim();

const exportContactsVcf = async (userId, supabaseClient) => {
    return withExportSlot(async () => {
        const [contactsRes, tz] = await Promise.all([
            contactsRepo.findAll(userId, supabaseClient),
            resolveTimezone(userId, supabaseClient),
        ]);
        if (contactsRes.error) throw new AppError(contactsRes.error.message, 400);

        const contacts = contactsRes.data || [];
        const today = getTodayInTimezone(tz);

        const cards = contacts.map((c) => {
            const lines = [
                'BEGIN:VCARD',
                'VERSION:3.0',
                `FN:${escapeVcfValue(c.name || 'Unnamed Contact')}`,
            ];
            if (c.company) lines.push(`ORG:${escapeVcfValue(c.company)}`);
            if (c.relation) lines.push(`TITLE:${escapeVcfValue(c.relation)}`);
            if (c.email) lines.push(`EMAIL;TYPE=INTERNET:${escapeVcfValue(c.email)}`);
            if (c.phone) lines.push(`TEL;TYPE=CELL:${escapeVcfValue(c.phone)}`);
            if (c.linkedin) lines.push(`URL;TYPE=LinkedIn:${escapeVcfValue(c.linkedin)}`);
            if (c.link) lines.push(`URL;TYPE=Careers:${escapeVcfValue(c.link)}`);
            const noteParts = [
                c.connected_by ? `Connected via: ${c.connected_by}` : '',
                'Exported from JobPilot',
            ].filter(Boolean);
            lines.push(`NOTE:${escapeVcfValue(noteParts.join(' | '))}`);
            lines.push('END:VCARD');
            return lines.join('\r\n');
        });

        const vcfText = cards.length > 0 ? `${cards.join('\r\n')}\r\n` : '';
        return {
            buffer: Buffer.from(vcfText, 'utf8'),
            filename: `JobPilot_Network_Contacts_${today}.vcf`,
            contentType: 'text/vcard; charset=utf-8',
        };
    });
};

// ── 5. Full Workspace Multi-Tab Excel Backup ─────────────────────────────────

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
    exportInterviewsDocx,
    exportInterviewsExcel,
    exportContactsExcel,
    exportContactsVcf,
    exportAllWorkspaceExcel,
};
