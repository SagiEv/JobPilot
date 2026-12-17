'use strict';

const {
    validatePdfBuffer,
    validateExtractedCvText,
    validateJobDescriptionInput,
    sanitizeCvHtml,
    sanitizeCvData,
    MAX_PDF_BYTES,
} = require('../../utils/cvInputGuard.util');

describe('cvInputGuard.util', () => {
    describe('validatePdfBuffer', () => {
        it('accepts valid PDF buffer with %PDF- magic header', () => {
            expect(() =>
                validatePdfBuffer({ buffer: Buffer.from('%PDF-1.7\n1 0 obj\n') })
            ).not.toThrow();
        });

        it('rejects renamed non-PDF files (bad magic bytes)', () => {
            expect(() =>
                validatePdfBuffer({ buffer: Buffer.from('PNG\r\nnot a pdf file') })
            ).toThrow(/signature does not match PDF/i);
        });

        it('rejects PDFs over 5 MB', () => {
            const huge = Buffer.alloc(MAX_PDF_BYTES + 10, 0x20);
            huge.write('%PDF-1.4', 0, 'ascii');
            expect(() => validatePdfBuffer({ buffer: huge })).toThrow(/too large/i);
        });
    });

    describe('validateExtractedCvText', () => {
        it('rejects a restaurant menu PDF cleanly', () => {
            const menuText = `
                BISTRO ROMA — DINNER MENU
                Appetizers & Starters
                Caesar Salad - $14.99
                Garlic Fries served with aioli - $8.50
                Main Courses
                Classic Burger with cheddar - $18.99
                Margherita Pizza (vegan option) - $16.00
                Desserts & Beverages
                Tiramisu - $9.50
                Espresso / Cappuccino - $4.50
            `;
            expect(() => validateExtractedCvText(menuText)).toThrow(/menu, invoice, or non-CV/i);
        });

        it('rejects a Hebrew restaurant menu PDF cleanly', () => {
            const hebrewMenu = `
                תפריט מסעדת השף
                מנות ראשונות
                סלטים טריים - ₪42
                מנות עיקריות
                המבורגר הבית - ₪68
                קינוחים ושתייה
                עוגת שוקולד - ₪38
                אספרסו - ₪14
            `;
            expect(() => validateExtractedCvText(hebrewMenu)).toThrow(/menu, invoice, or non-CV/i);
        });

        it('rejects empty or scanned image-only PDFs', () => {
            expect(() => validateExtractedCvText('   \n  ')).toThrow(/No readable text found/i);
        });

        it('accepts a valid English resume (including junior CVs)', () => {
            const validCv = `
                Alex Morgan
                alex@example.com | https://github.com/alex
                Summary
                Junior Software Engineer passionate about Node.js and React.
                Education
                B.Sc. Computer Science, Tel Aviv University (2021 - 2024)
                Projects
                Built a fullstack web app using React and PostgreSQL.
            `;
            expect(() => validateExtractedCvText(validCv)).not.toThrow();
        });

        it('accepts a valid Hebrew resume', () => {
            const hebrewCv = `
                קורות חיים — דני כהן
                dani@example.com | 050-1234567
                השכלה
                תואר ראשון במדעי המחשב, אוניברסיטת תל אביב (2020 - 2023)
                ניסיון תעסוקתי
                מפתח פולסטאק בחברת הייטק
                כישורים: Python, React, SQL
            `;
            expect(() => validateExtractedCvText(hebrewCv)).not.toThrow();
        });
    });

    describe('validateJobDescriptionInput', () => {
        it('rejects trivial short or repeated-character gibberish', () => {
            expect(() => validateJobDescriptionInput('short')).toThrow(/too short/i);
            expect(() => validateJobDescriptionInput('aaaaaaaaaaaaaaaaaaaaaaaa')).toThrow(/valid readable text/i);
        });

        it('accepts realistic job description text', () => {
            expect(() =>
                validateJobDescriptionInput('Looking for a Backend Engineer experienced with Node.js and PostgreSQL.')
            ).not.toThrow();
        });
    });

    describe('sanitizeCvHtml & sanitizeCvData', () => {
        it('strips XSS scripts, event handlers, and javascript: links while keeping Quill formatting', () => {
            const malicious =
                '<p><strong>Engineer</strong> <script>alert(1)</script>' +
                '<img src=x onerror="steal()">' +
                '<a href="javascript:alert(2)">bad</a> ' +
                '<a href="https://github.com/sagi" onclick="evil()">GitHub</a></p>' +
                '<ul><li>Built APIs</li></ul>';

            const clean = sanitizeCvHtml(malicious);
            expect(clean).not.toContain('<script');
            expect(clean).not.toContain('onerror');
            expect(clean).not.toContain('onclick');
            expect(clean).not.toContain('javascript:');
            expect(clean).toContain('<strong>Engineer</strong>');
            expect(clean).toContain('<a href="https://github.com/sagi" target="_blank" rel="noopener noreferrer">GitHub</a>');
            expect(clean).toContain('<ul><li>Built APIs</li></ul>');
        });

        it('rejects oversized CV sections and strips unknown keys', () => {
            expect(() =>
                sanitizeCvData({ summary: '<p>' + 'x'.repeat(16000) + '</p>' })
            ).toThrow(/exceeds the maximum allowed size/i);

            const clean = sanitizeCvData({
                summary: '<p>Hello</p>',
                injectedField: '<p>ignored</p>',
            });
            expect(clean).toEqual({ summary: '<p>Hello</p>' });
        });
    });
});
