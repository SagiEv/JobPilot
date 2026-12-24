import React from 'react';
import { ChromeWebStoreIcon } from './Icons';
import { SNAPJOB_EXTENSION_URL } from '../utils/constants';

const MOBILE_UA_RE = /Android|webOS|iPhone|iPad|iPod|BlackBerry|IEMobile|Opera Mini|Mobile/i;

export const isDesktopBrowser = () => {
    if (typeof window === 'undefined' || typeof navigator === 'undefined') return true;
    if (navigator.userAgentData?.mobile === true) return false;
    if (MOBILE_UA_RE.test(navigator.userAgent || '')) return false;
    if (typeof window.matchMedia === 'function') {
        try {
            if (window.matchMedia('(pointer: coarse) and (max-width: 1024px)').matches) {
                return false;
            }
        } catch {
            // Ignore matchMedia errors in older browsers/test environments
        }
    }
    return true;
};

const getSafeExternalHttpUrl = (rawUrl) => {
    const trimmed = String(rawUrl || '').trim();
    if (!trimmed) return null;
    const hasScheme = /^[a-zA-Z][a-zA-Z\d+\-.]*:/.test(trimmed);
    if (hasScheme && !/^https?:\/\//i.test(trimmed)) return null;
    try {
        const candidate = hasScheme ? trimmed : `https://${trimmed}`;
        const parsed = new URL(candidate);
        if ((parsed.protocol === 'http:' || parsed.protocol === 'https:') && parsed.hostname.includes('.')) {
            return parsed.href;
        }
        return null;
    } catch {
        return null;
    }
};

/**
 * Desktop-only recovery callout shown beneath a failed job-URL fetch.
 * Helps users either jump to the job posting with SnapJob (Alt+Shift+C -> Ctrl+V)
 * or install SnapJob from the Chrome Web Store.
 */
const SnapJobFallbackCallout = ({
    jobUrl = '',
    pasteTarget = 'here to auto-fill all fields',
}) => {
    if (!isDesktopBrowser()) return null;

    const safeUrl = getSafeExternalHttpUrl(jobUrl);

    return (
        <div
            className="snapjob-fallback-callout"
            data-testid="snapjob-fallback-callout"
            role="note"
        >
            <img
                src="/snapjob-icon.png"
                alt="SnapJob extension"
                className="snapjob-fallback-callout__icon"
                width="28"
                height="28"
            />
            <div className="snapjob-fallback-callout__body">
                <div className="snapjob-fallback-callout__title">
                    Can&apos;t auto-fetch this site? Capture it in 1 second with SnapJob.
                </div>
                <div className="snapjob-fallback-callout__desc">
                    Already have SnapJob? Open the posting, press <kbd className="jp-kbd">Alt</kbd>+<kbd className="jp-kbd">Shift</kbd>+<kbd className="jp-kbd">C</kbd>, then return and press <kbd className="jp-kbd">Ctrl</kbd>+<kbd className="jp-kbd">V</kbd> {pasteTarget}.
                </div>
            </div>
            <div className="snapjob-fallback-callout__actions">
                {safeUrl && (
                    <a
                        href={safeUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="btn btn-sm snapjob-fallback-callout__btn"
                    >
                        Open Job Link ↗
                    </a>
                )}
                <a
                    href={SNAPJOB_EXTENSION_URL}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="btn btn-primary btn-sm snapjob-fallback-callout__btn"
                >
                    <ChromeWebStoreIcon size={14} />
                    <span>Get SnapJob</span>
                </a>
            </div>
        </div>
    );
};

export default SnapJobFallbackCallout;
