'use strict';

const fs = require('fs');
const path = require('path');

const LOGO_PATH = path.join(__dirname, '..', 'assets', 'jobpilot-logo.png');

// Brand palette aligned with frontend/src/App.css
const BRAND = {
    primary: '1A6CF5',
    primaryDark: '0D47B5',
    primaryLight: 'E8F0FE',
    text: '111318',
    textSecondary: '5A6073',
    textMuted: '9499AE',
    zebra: 'F6F7F9',
    border: 'DCE3EE',
    white: 'FFFFFF',
    successBg: 'E1F5EE',
    successText: '0F6E56',
    warnBg: 'FFF3CD',
    warnText: '7D5A00',
    dangerBg: 'FCE8E8',
    dangerText: 'A32D2D',
    neutralBg: 'F1EFE8',
    neutralText: '5F5E5A',
};

const MAX_EXCEL_CELL_CHARS = 30000;
const FORMULA_PREFIX_REGEX = /^[\t\r\n ]*[=+\-@]/;

// Cache the optimized ~15 KB PNG logo once in memory (0 disk I/O per export)
let cachedLogoBuffer;
let logoLoaded = false;

const getLogoBuffer = () => {
    if (!logoLoaded) {
        logoLoaded = true;
        try {
            if (fs.existsSync(LOGO_PATH)) {
                cachedLogoBuffer = fs.readFileSync(LOGO_PATH);
            } else {
                cachedLogoBuffer = null;
            }
        } catch {
            cachedLogoBuffer = null;
        }
    }
    return cachedLogoBuffer;
};

/**
 * Detects whether a string is predominantly RTL (Hebrew/Arabic) or LTR (Latin),
 * matching frontend/src/utils/helpers.js `getTextDirection`.
 */
const detectTextDirection = (text) => {
    if (!text) return 'ltr';
    const str = String(text);
    const rtlChars = (str.match(/[\u0590-\u05FF\u0600-\u06FF]/g) || []).length;
    const ltrChars = (str.match(/[A-Za-z]/g) || []).length;
    return rtlChars > ltrChars ? 'rtl' : 'ltr';
};

/**
 * Sanitizes text for Excel cells: removes unsafe control chars, guards against
 * spreadsheet formula injection (=, +, -, @), and truncates cleanly below Excel's
 * 32,767-character hard limit.
 */
const sanitizeExcelText = (val, maxLen = MAX_EXCEL_CELL_CHARS) => {
    if (val === null || val === undefined) return '';
    let str = String(val)
        .replace(/\r\n?/g, '\n')
        // eslint-disable-next-line no-control-regex
        .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '')
        .trim();

    if (!str) return '';
    if (FORMULA_PREFIX_REGEX.test(str)) {
        str = `'${str}`;
    }
    if (str.length > maxLen) {
        str = `${str.slice(0, maxLen - 14)}… [truncated]`;
    }
    return str;
};

const normalizeExternalUrl = (raw) => {
    const trimmed = String(raw || '').trim();
    if (!trimmed) return '';
    if (/^https?:\/\//i.test(trimmed)) return trimmed;
    if (/^[\w.-]+\.[a-z]{2,}(\/|$)/i.test(trimmed)) return `https://${trimmed}`;
    return '';
};

const getStatusStyle = (status) => {
    const lower = String(status || '').trim().toLowerCase();
    if (['offer', 'hired', 'accepted', 'passed'].includes(lower)) {
        return { bg: BRAND.successBg, fg: BRAND.successText };
    }
    if (['interviewing', 'applied'].includes(lower)) {
        return { bg: BRAND.primaryLight, fg: BRAND.primary };
    }
    if (['screening', 'assessment', 'pending'].includes(lower)) {
        return { bg: BRAND.warnBg, fg: BRAND.warnText };
    }
    if (['rejected', 'failed'].includes(lower)) {
        return { bg: BRAND.dangerBg, fg: BRAND.dangerText };
    }
    return { bg: BRAND.neutralBg, fg: BRAND.neutralText };
};

const applyPrintFooter = (sheet, title = 'JobPilot') => {
    sheet.headerFooter = {
        oddFooter: `&L${title}&RPage &P of &N`,
        evenFooter: `&L${title}&RPage &P of &N`,
    };
};

/**
 * Adds a branded JobPilot Overview cover sheet with the cached PNG logo,
 * summary KPI cards, and an optional breakdown table.
 * Keeping the logo on the dedicated Overview tab ensures every data tab starts
 * cleanly at Row 1 with full AutoFilter, sorting, and re-import compatibility.
 */
const addBrandedOverviewSheet = (workbook, {
    sheetName = 'Overview',
    title = 'JobPilot Export',
    subtitle = '',
    exportedLabel = '',
    kpis = [],
    breakdown = null,
    logoImageId = null,
}) => {
    const sheet = workbook.addWorksheet(sheetName, {
        views: [{ showGridLines: false }],
    });
    applyPrintFooter(sheet, title);

    sheet.columns = [
        { width: 10 },
        { width: 22 },
        { width: 20 },
        { width: 20 },
        { width: 20 },
        { width: 20 },
    ];

    // Top Brand Banner (Rows 1–3, A1:F3)
    sheet.getRow(1).height = 24;
    sheet.getRow(2).height = 26;
    sheet.getRow(3).height = 20;

    for (let r = 1; r <= 3; r++) {
        for (let c = 1; c <= 6; c++) {
            sheet.getCell(r, c).fill = {
                type: 'pattern',
                pattern: 'solid',
                fgColor: { argb: BRAND.primaryDark },
            };
        }
    }

    sheet.mergeCells('B1:F1');
    sheet.mergeCells('B2:F2');
    sheet.mergeCells('B3:F3');

    const brandTitleCell = sheet.getCell('B1');
    brandTitleCell.value = 'JobPilot';
    brandTitleCell.font = { name: 'Calibri', size: 11, bold: true, color: { argb: BRAND.primaryLight } };
    brandTitleCell.alignment = { vertical: 'bottom', horizontal: 'left' };

    const reportTitleCell = sheet.getCell('B2');
    reportTitleCell.value = title;
    reportTitleCell.font = { name: 'Calibri', size: 18, bold: true, color: { argb: BRAND.white } };
    reportTitleCell.alignment = { vertical: 'middle', horizontal: 'left' };

    const subCell = sheet.getCell('B3');
    subCell.value = [subtitle, exportedLabel].filter(Boolean).join('  •  ');
    subCell.font = { name: 'Calibri', size: 10, color: { argb: 'D6E4FF' } };
    subCell.alignment = { vertical: 'top', horizontal: 'left' };

    // Anchor cached JobPilot PNG logo cleanly inside A1:A3
    if (logoImageId !== null && logoImageId !== undefined) {
        sheet.addImage(logoImageId, {
            tl: { col: 0.25, row: 0.35 },
            ext: { width: 46, height: 46 },
            editAs: 'oneCell',
        });
    }

    // Spacer row 4
    sheet.getRow(4).height = 14;

    // KPI Cards Grid (up to 4 cards per row, starting at row 5)
    let currentRow = 5;
    if (kpis.length > 0) {
        const headingCell = sheet.getCell(currentRow, 1);
        sheet.mergeCells(currentRow, 1, currentRow, 6);
        headingCell.value = 'SUMMARY METRICS';
        headingCell.font = { name: 'Calibri', size: 10, bold: true, color: { argb: BRAND.textMuted } };
        sheet.getRow(currentRow).height = 20;
        currentRow += 1;

        for (let i = 0; i < kpis.length; i += 4) {
            const slice = kpis.slice(i, i + 4);
            const labelRow = sheet.getRow(currentRow);
            const valRow = sheet.getRow(currentRow + 1);
            labelRow.height = 19;
            valRow.height = 28;

            slice.forEach((kpi, idx) => {
                const col = idx + 2; // Columns B..E
                const lblCell = sheet.getCell(currentRow, col);
                const valCell = sheet.getCell(currentRow + 1, col);

                lblCell.value = kpi.label;
                lblCell.font = { name: 'Calibri', size: 9.5, bold: true, color: { argb: BRAND.textSecondary } };
                lblCell.alignment = { vertical: 'bottom', horizontal: 'center' };
                lblCell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: BRAND.zebra } };
                lblCell.border = {
                    top: { style: 'thin', color: { argb: BRAND.border } },
                    left: { style: 'thin', color: { argb: BRAND.border } },
                    right: { style: 'thin', color: { argb: BRAND.border } },
                };

                valCell.value = kpi.value;
                valCell.font = {
                    name: 'Calibri',
                    size: 16,
                    bold: true,
                    color: { argb: kpi.accentColor || BRAND.primary },
                };
                valCell.alignment = { vertical: 'middle', horizontal: 'center' };
                valCell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: BRAND.white } };
                valCell.border = {
                    bottom: { style: 'medium', color: { argb: kpi.accentColor || BRAND.primary } },
                    left: { style: 'thin', color: { argb: BRAND.border } },
                    right: { style: 'thin', color: { argb: BRAND.border } },
                };
            });

            currentRow += 3; // Include 1 spacer row
        }
    }

    // Optional Breakdown Table (e.g. Status counts or Contacts by company)
    if (breakdown && Array.isArray(breakdown.rows) && breakdown.rows.length > 0) {
        const bTitleCell = sheet.getCell(currentRow, 2);
        sheet.mergeCells(currentRow, 2, currentRow, 4);
        bTitleCell.value = breakdown.title.toUpperCase();
        bTitleCell.font = { name: 'Calibri', size: 10, bold: true, color: { argb: BRAND.textMuted } };
        sheet.getRow(currentRow).height = 20;
        currentRow += 1;

        const headers = breakdown.headers || ['Category', 'Count', 'Share'];
        const hdrRow = sheet.getRow(currentRow);
        hdrRow.height = 24;
        headers.forEach((h, idx) => {
            const c = sheet.getCell(currentRow, 2 + idx);
            c.value = h;
            c.font = { name: 'Calibri', size: 10, bold: true, color: { argb: BRAND.white } };
            c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: BRAND.primary } };
            c.alignment = { vertical: 'middle', horizontal: idx === 0 ? 'left' : 'center' };
        });
        currentRow += 1;

        breakdown.rows.forEach((rowVals, rIdx) => {
            const r = sheet.getRow(currentRow);
            r.height = 21;
            const bg = rIdx % 2 === 1 ? BRAND.zebra : BRAND.white;
            rowVals.forEach((val, cIdx) => {
                const cell = sheet.getCell(currentRow, 2 + cIdx);
                cell.value = val;
                cell.font = { name: 'Calibri', size: 10, color: { argb: BRAND.text } };
                cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: bg } };
                const cellRtl = cIdx === 0 && detectTextDirection(val) === 'rtl';
                cell.alignment = {
                    vertical: 'middle',
                    horizontal: cIdx === 0 ? (cellRtl ? 'right' : 'left') : 'center',
                    ...(cellRtl ? { readingOrder: 'rtl' } : {}),
                };
                cell.border = { bottom: { style: 'thin', color: { argb: BRAND.border } } };
            });
            currentRow += 1;
        });
    }

    return sheet;
};

/**
 * Creates a clean, filterable, Row-1-header data worksheet with zebra striping,
 * status pill coloring, clickable hyperlinks, and automatic RTL/LTR alignment.
 */
const addStyledDataSheet = (workbook, {
    sheetName,
    columns,
    rows,
    statusColumnKey = null,
    linkColumnKeys = [],
    emailColumnKeys = [],
    rtlAwareKeys = [],
    printTitle = 'JobPilot',
}) => {
    const sheet = workbook.addWorksheet(sheetName, {
        views: [{ state: 'frozen', ySplit: 1 }],
    });
    applyPrintFooter(sheet, printTitle);

    sheet.columns = columns.map((col) => ({
        header: col.header,
        key: col.key,
        width: col.width || 18,
    }));

    // Style Row 1 headers
    const headerRow = sheet.getRow(1);
    headerRow.height = 28;
    headerRow.eachCell((cell) => {
        cell.font = { name: 'Calibri', size: 10.5, bold: true, color: { argb: BRAND.white } };
        cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: BRAND.primary } };
        cell.alignment = { vertical: 'middle', horizontal: 'left', wrapText: false };
        cell.border = {
            bottom: { style: 'medium', color: { argb: BRAND.primaryDark } },
        };
    });

    const linkSet = new Set(linkColumnKeys);
    const emailSet = new Set(emailColumnKeys);
    const rtlSet = new Set(rtlAwareKeys);

    rows.forEach((rowObj, idx) => {
        const addedRow = sheet.addRow(rowObj);
        const isZebra = idx % 2 === 1;
        const baseFill = { type: 'pattern', pattern: 'solid', fgColor: { argb: isZebra ? BRAND.zebra : BRAND.white } };

        let maxLines = 1;

        columns.forEach((col, cIdx) => {
            const cell = addedRow.getCell(cIdx + 1);
            const rawVal = rowObj[col.key];
            const strVal = rawVal === null || rawVal === undefined ? '' : String(rawVal);

            cell.font = { name: 'Calibri', size: 10, color: { argb: BRAND.text } };
            cell.fill = baseFill;
            cell.border = { bottom: { style: 'thin', color: { argb: BRAND.border } } };

            const isRtl = rtlSet.has(col.key) && detectTextDirection(strVal) === 'rtl';
            cell.alignment = {
                vertical: 'top',
                horizontal: col.align || (isRtl ? 'right' : 'left'),
                wrapText: Boolean(col.wrap),
                ...(isRtl ? { readingOrder: 'rtl' } : {}),
            };

            if (col.wrap && strVal) {
                const lineCount = strVal.split('\n').reduce((acc, line) => {
                    return acc + Math.max(1, Math.ceil(line.length / Math.max(18, (col.width || 30) - 2)));
                }, 0);
                maxLines = Math.max(maxLines, Math.min(lineCount, 6));
            }

            if (statusColumnKey && col.key === statusColumnKey && strVal) {
                const pill = getStatusStyle(strVal);
                cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: pill.bg } };
                cell.font = { name: 'Calibri', size: 10, bold: true, color: { argb: pill.fg } };
                cell.alignment = { vertical: 'middle', horizontal: 'center' };
            } else if (linkSet.has(col.key) && strVal) {
                const href = normalizeExternalUrl(strVal);
                if (href) {
                    cell.value = { text: strVal, hyperlink: href };
                    cell.font = { name: 'Calibri', size: 10, color: { argb: BRAND.primary }, underline: true };
                }
            } else if (emailSet.has(col.key) && strVal && strVal.includes('@')) {
                cell.value = { text: strVal, hyperlink: `mailto:${strVal}` };
                cell.font = { name: 'Calibri', size: 10, color: { argb: BRAND.primary }, underline: true };
            }
        });

        addedRow.height = Math.max(22, Math.min(maxLines * 15 + 8, 96));
    });

    // Enable native Excel AutoFilter across full header row
    if (columns.length > 0) {
        const lastColLetter = sheet.getColumn(columns.length).letter;
        sheet.autoFilter = `A1:${lastColLetter}${Math.max(1, rows.length + 1)}`;
    }

    return sheet;
};

const attachLogoToWorkbook = (workbook) => {
    const logoBuf = getLogoBuffer();
    if (!logoBuf) return null;
    return workbook.addImage({
        buffer: logoBuf,
        extension: 'png',
    });
};

module.exports = {
    BRAND,
    MAX_EXCEL_CELL_CHARS,
    getLogoBuffer,
    detectTextDirection,
    sanitizeExcelText,
    normalizeExternalUrl,
    getStatusStyle,
    addBrandedOverviewSheet,
    addStyledDataSheet,
    attachLogoToWorkbook,
};
