'use strict';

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
const AppError = require('../../utils/AppError');
const interviewsRepo = require('../../repositories/interviews.repository');
const { getTodayInTimezone } = require('../../utils/timezone.util');
const { BRAND, getLogoBuffer, detectTextDirection } = require('../../utils/exportHelpers');
const {
    withExportSlot,
    resolveTimezone,
    formatDateLabel,
    normalizeBulletsArray,
} = require('./exportCommon');

const makeBiDiParagraph = (text, {
    bold = false,
    italics = false,
    size = 21,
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

        // 1. Branded Header Banner Table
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

module.exports = {
    exportInterviewsDocx,
};
