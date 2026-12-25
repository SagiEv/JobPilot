'use strict';

const pdfParseRaw = require('pdf-parse');
const AppError = require('./AppError');

/**
 * Parse a PDF buffer into text (and optionally extracted hyperlinks when supported).
 * Supports pdf-parse v1 (function / default export) and v2 (PDFParse class).
 */
const parsePdfBuffer = async (buffer, { extractLinks = false } = {}) => {
    const fn =
        typeof pdfParseRaw === 'function'
            ? pdfParseRaw
            : typeof pdfParseRaw?.default === 'function'
                ? pdfParseRaw.default
                : null;

    if (fn) {
        return await fn(buffer);
    }

    if (pdfParseRaw?.PDFParse) {
        const parser = new pdfParseRaw.PDFParse({ data: buffer });
        try {
            const textResult = await parser.getText();
            if (!extractLinks) {
                return textResult;
            }
            let links = [];
            if (typeof parser.getLinks === 'function') {
                try {
                    const linkRes = await parser.getLinks();
                    const rawLinks = Array.isArray(linkRes)
                        ? linkRes
                        : Array.isArray(linkRes?.links)
                            ? linkRes.links
                            : Array.isArray(linkRes?.pages)
                                ? linkRes.pages.flatMap((p) => p?.links || [])
                                : [];
                    links = rawLinks
                        .map((item) => (typeof item === 'string' ? item : item?.url || item?.href || ''))
                        .filter(Boolean);
                } catch {
                    // Best-effort link extraction
                }
            }
            return { ...(textResult || {}), links };
        } finally {
            if (typeof parser.destroy === 'function') {
                await parser.destroy();
            }
        }
    }

    throw new AppError('Unsupported PDF parser configuration', 500, 'PDF_PARSER_UNSUPPORTED');
};

/**
 * Extract plain text from an uploaded PDF file object (Multer file with buffer & mimetype).
 */
const extractPdfTextFromFile = async (cvFile) => {
    if (!cvFile || cvFile.mimetype !== 'application/pdf' || !cvFile.buffer) {
        return '';
    }
    const parsed = await parsePdfBuffer(cvFile.buffer);
    return parsed?.text || '';
};

module.exports = {
    parsePdfBuffer,
    extractPdfTextFromFile,
};
