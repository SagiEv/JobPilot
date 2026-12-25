import { useState, useEffect, useMemo } from 'react';
import { calculateTokenEstimate } from '../utils/tokenCalculator';
import { extractTextFromPdf } from '../utils/pdfParser';

const MAX_CACHED_PDFS = 10;
const pdfTextCache = new Map();

const cachePdfText = (key, text) => {
    if (pdfTextCache.has(key)) {
        pdfTextCache.delete(key);
    } else if (pdfTextCache.size >= MAX_CACHED_PDFS) {
        const oldestKey = pdfTextCache.keys().next().value;
        pdfTextCache.delete(oldestKey);
    }
    pdfTextCache.set(key, text);
};

export const clearTokenEstimatePdfCache = () => {
    pdfTextCache.clear();
};

export const useTokenEstimate = (
    jobDescription,
    jobUrl,
    cvFile,
    useProfileCv,
    profile,
    isSourceLoading = false
) => {
    const cvData = profile?.cvData;
    const cvDataKey = useMemo(() => {
        if (!useProfileCv || !cvData) return '';
        try {
            return JSON.stringify(cvData);
        } catch {
            return '';
        }
    }, [useProfileCv, cvData]);

    const fileKey = !useProfileCv && cvFile
        ? `${cvFile.name}:${cvFile.size}:${cvFile.lastModified}`
        : '';

    const cachedPdfText = fileKey && pdfTextCache.has(fileKey) ? pdfTextCache.get(fileKey) : null;
    const [extractedPdf, setExtractedPdf] = useState({ key: null, text: '' });

    useEffect(() => {
        if (useProfileCv || !cvFile || !fileKey || pdfTextCache.has(fileKey)) {
            return undefined;
        }

        let cancelled = false;

        extractTextFromPdf(cvFile)
            .then((text) => {
                const safeText = typeof text === 'string' ? text : '';
                cachePdfText(fileKey, safeText);
                if (!cancelled) {
                    setExtractedPdf({ key: fileKey, text: safeText });
                }
            })
            .catch(() => {
                if (!cancelled) {
                    setExtractedPdf({ key: fileKey, text: '' });
                }
            });

        return () => {
            cancelled = true;
        };
    }, [useProfileCv, cvFile, fileKey]);

    const needsPdfExtraction = Boolean(
        !useProfileCv &&
        cvFile &&
        fileKey &&
        cachedPdfText === null &&
        extractedPdf.key !== fileKey
    );

    const isCalculating = Boolean(isSourceLoading || needsPdfExtraction);

    const tokens = useMemo(() => {
        if (isCalculating) return 0;

        let cvText = '';
        if (useProfileCv) {
            cvText = cvDataKey;
        } else if (fileKey) {
            cvText = cachedPdfText !== null
                ? cachedPdfText
                : (extractedPdf.key === fileKey ? extractedPdf.text : '');
        }

        return calculateTokenEstimate({
            jobDescription,
            jobUrl,
            cvText,
        });
    }, [isCalculating, useProfileCv, cvDataKey, fileKey, cachedPdfText, extractedPdf, jobDescription, jobUrl]);

    return {
        tokens,
        isCalculating,
    };
};
