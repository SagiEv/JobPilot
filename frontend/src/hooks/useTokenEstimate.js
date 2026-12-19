import { useState, useEffect, useMemo } from 'react';
import { calculateTokenEstimate } from '../utils/tokenCalculator';
import { extractTextFromPdf } from '../utils/pdfParser';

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

    const fileKey = cvFile ? `${cvFile.name}:${cvFile.size}:${cvFile.lastModified}` : '';
    const requestKey = isSourceLoading
        ? null
        : `${jobDescription || ''}|${jobUrl || ''}|${useProfileCv ? 'profile' : 'file'}|${useProfileCv ? cvDataKey : fileKey}`;

    const [result, setResult] = useState({ key: null, tokens: 0 });

    useEffect(() => {
        if (isSourceLoading || requestKey === null) return undefined;

        let isMounted = true;

        const estimate = async () => {
            let cvText = '';

            if (useProfileCv && cvDataKey) {
                cvText = cvDataKey;
            } else if (!useProfileCv && cvFile) {
                cvText = await extractTextFromPdf(cvFile);
            }

            const tokens = calculateTokenEstimate({
                jobDescription,
                jobUrl,
                cvText,
            });

            if (isMounted) {
                setResult({ key: requestKey, tokens });
            }
        };

        const timeoutId = setTimeout(() => {
            estimate();
        }, 500); // 500ms debounce

        return () => {
            isMounted = false;
            clearTimeout(timeoutId);
        };
    }, [jobDescription, jobUrl, cvFile, useProfileCv, cvDataKey, isSourceLoading, requestKey]);

    const isCalculating = isSourceLoading || result.key !== requestKey;

    return {
        tokens: result.tokens,
        isCalculating,
    };
};
