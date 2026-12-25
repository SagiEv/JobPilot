import React, { useState, useEffect, useCallback, useLayoutEffect, useRef } from 'react';
import { useOnboarding } from './OnboardingProvider';
import { TOURS } from './tourConfigs';

const CARD_WIDTH = 320;
const VIEWPORT_PAD = 14;
const GAP = 16;

const clamp = (val, min, max) => Math.max(min, Math.min(max, val));

/**
 * Computes optimal floating tooltip position + arrow direction relative to target rect.
 */
const computeCardPlacement = (rect, preferredPlacement, cardHeight = 200) => {
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const width = Math.min(CARD_WIDTH, vw - VIEWPORT_PAD * 2);

    if (!rect) {
        return {
            top: Math.max(VIEWPORT_PAD, (vh - cardHeight) / 2),
            left: Math.max(VIEWPORT_PAD, (vw - width) / 2),
            width,
            arrowDir: null,
            arrowOffset: 0,
        };
    }

    const fitsBottom = rect.bottom + GAP + cardHeight + VIEWPORT_PAD <= vh;
    const fitsTop = rect.top - GAP - cardHeight - VIEWPORT_PAD >= 0;
    const fitsRight = rect.right + GAP + width + VIEWPORT_PAD <= vw;
    const fitsLeft = rect.left - GAP - width - VIEWPORT_PAD >= 0;

    let placement = preferredPlacement || 'bottom';
    if (placement === 'right' && !fitsRight) placement = fitsBottom ? 'bottom' : fitsTop ? 'top' : 'left';
    if (placement === 'left' && !fitsLeft) placement = fitsBottom ? 'bottom' : fitsTop ? 'top' : 'right';
    if (placement === 'bottom' && !fitsBottom) placement = fitsTop ? 'top' : 'bottom';
    if (placement === 'top' && !fitsTop) placement = fitsBottom ? 'bottom' : 'top';

    const targetCenterX = rect.left + rect.width / 2;
    const targetCenterY = rect.top + rect.height / 2;

    if (placement === 'right' && fitsRight) {
        const left = rect.right + GAP;
        const top = clamp(targetCenterY - cardHeight / 2, VIEWPORT_PAD, vh - cardHeight - VIEWPORT_PAD);
        return {
            top,
            left,
            width,
            arrowDir: 'left',
            arrowOffset: clamp(targetCenterY - top, 24, cardHeight - 24),
        };
    }

    if (placement === 'left' && fitsLeft) {
        const left = rect.left - GAP - width;
        const top = clamp(targetCenterY - cardHeight / 2, VIEWPORT_PAD, vh - cardHeight - VIEWPORT_PAD);
        return {
            top,
            left,
            width,
            arrowDir: 'right',
            arrowOffset: clamp(targetCenterY - top, 24, cardHeight - 24),
        };
    }

    if (placement === 'top') {
        const left = clamp(targetCenterX - width / 2, VIEWPORT_PAD, vw - width - VIEWPORT_PAD);
        const top = Math.max(VIEWPORT_PAD, rect.top - GAP - cardHeight);
        return {
            top,
            left,
            width,
            arrowDir: 'bottom',
            arrowOffset: clamp(targetCenterX - left, 24, width - 24),
        };
    }

    // Default: bottom
    const left = clamp(targetCenterX - width / 2, VIEWPORT_PAD, vw - width - VIEWPORT_PAD);
    const top = clamp(rect.bottom + GAP, VIEWPORT_PAD, vh - cardHeight - VIEWPORT_PAD);
    return {
        top,
        left,
        width,
        arrowDir: 'top',
        arrowOffset: clamp(targetCenterX - left, 24, width - 24),
    };
};

const PointerArrow = ({ direction, offset }) => {
    if (!direction) return null;

    if (direction === 'top') {
        return (
            <div className="tour-arrow tour-arrow--top" style={{ left: `${offset}px` }} aria-hidden="true">
                <svg width="24" height="16" viewBox="0 0 24 16" fill="none">
                    <path d="M12 1L22 15H2L12 1Z" fill="var(--bg)" stroke="var(--accent)" strokeWidth="2" />
                </svg>
            </div>
        );
    }
    if (direction === 'bottom') {
        return (
            <div className="tour-arrow tour-arrow--bottom" style={{ left: `${offset}px` }} aria-hidden="true">
                <svg width="24" height="16" viewBox="0 0 24 16" fill="none">
                    <path d="M12 15L2 1H22L12 15Z" fill="var(--bg)" stroke="var(--accent)" strokeWidth="2" />
                </svg>
            </div>
        );
    }
    if (direction === 'left') {
        return (
            <div className="tour-arrow tour-arrow--left" style={{ top: `${offset}px` }} aria-hidden="true">
                <svg width="16" height="24" viewBox="0 0 16 24" fill="none">
                    <path d="M1 12L15 2V22L1 12Z" fill="var(--bg)" stroke="var(--accent)" strokeWidth="2" />
                </svg>
            </div>
        );
    }
    return (
        <div className="tour-arrow tour-arrow--right" style={{ top: `${offset}px` }} aria-hidden="true">
            <svg width="16" height="24" viewBox="0 0 16 24" fill="none">
                <path d="M15 12L1 22V2L15 12Z" fill="var(--bg)" stroke="var(--accent)" strokeWidth="2" />
            </svg>
        </div>
    );
};

const SpotlightTour = () => {
    const onboarding = useOnboarding();
    const cardRef = useRef(null);
    const [targetRect, setTargetRect] = useState(null);
    const [cardHeight, setCardHeight] = useState(210);

    const activeTour = onboarding?.activeTour || null;
    const tourDef = activeTour ? TOURS[activeTour.tourId] : null;
    const step = tourDef?.steps?.[activeTour?.stepIndex] || null;
    const targetSelector = step?.target || null;
    const fallbackSelector = step?.fallbackTarget || null;
    const stepAction = step?.action || null;
    const pagePromptTour = !activeTour ? onboarding?.pagePromptTour : null;

    const findTargetElement = useCallback(() => {
        if (typeof document === 'undefined') return null;
        const primary = targetSelector ? document.querySelector(targetSelector) : null;
        if (primary) {
            const pr = primary.getBoundingClientRect();
            if (pr.width > 0 || pr.height > 0) return primary;
        }
        if (fallbackSelector) {
            const fb = document.querySelector(fallbackSelector);
            if (fb) {
                const fr = fb.getBoundingClientRect();
                if (fr.width > 0 || fr.height > 0) return fb;
            }
        }
        return null;
    }, [targetSelector, fallbackSelector]);

    const measureTarget = useCallback(() => {
        const el = findTargetElement();
        if (!el) {
            setTargetRect(null);
            return;
        }
        const r = el.getBoundingClientRect();
        setTargetRect({
            top: r.top,
            left: r.left,
            right: r.right,
            bottom: r.bottom,
            width: r.width,
            height: r.height,
        });
    }, [findTargetElement]);

    // Dispatch optional tour-action (e.g. switch sub-tab), scroll target into view & retry briefly
    useEffect(() => {
        if (!targetSelector) {
            return undefined;
        }

        if (stepAction && typeof window !== 'undefined') {
            window.dispatchEvent(new CustomEvent('jobpilot:tour-action', { detail: stepAction }));
        }

        let cancelled = false;
        const locate = (shouldScroll) => {
            if (cancelled) return;
            const el = findTargetElement();
            if (el && shouldScroll && typeof el.scrollIntoView === 'function') {
                el.scrollIntoView({ behavior: 'smooth', block: 'center', inline: 'nearest' });
            }
            measureTarget();
        };

        const t0 = setTimeout(() => locate(true), stepAction ? 60 : 0);
        const t1 = setTimeout(() => locate(true), 160);
        const t2 = setTimeout(() => locate(false), 400);

        const onUpdate = () => measureTarget();
        window.addEventListener('resize', onUpdate);
        window.addEventListener('scroll', onUpdate, true);
        return () => {
            cancelled = true;
            clearTimeout(t0);
            clearTimeout(t1);
            clearTimeout(t2);
            window.removeEventListener('resize', onUpdate);
            window.removeEventListener('scroll', onUpdate, true);
        };
    }, [targetSelector, fallbackSelector, stepAction, findTargetElement, measureTarget]);

    const effectiveTargetRect = targetSelector ? targetRect : null;

    useLayoutEffect(() => {
        if (cardRef.current) {
            const h = cardRef.current.getBoundingClientRect().height;
            if (h > 0) setCardHeight(h);
        }
    }, [step?.title, step?.body, effectiveTargetRect]);

    // Keyboard navigation (Escape to snooze, ArrowRight/Left)
    useEffect(() => {
        if (!activeTour || !onboarding) return undefined;
        const onKey = (e) => {
            if (e.key === 'Escape') onboarding.snoozeTour();
            else if (e.key === 'ArrowRight') onboarding.nextTourStep();
            else if (e.key === 'ArrowLeft') onboarding.prevTourStep();
        };
        document.addEventListener('keydown', onKey);
        return () => document.removeEventListener('keydown', onKey);
    }, [activeTour, onboarding]);

    if (!onboarding) return null;

    // Gentle non-blocking page prompt pill on first visit to a page
    if (pagePromptTour) {
        return (
            <div className="tour-prompt-pill" role="region" aria-label={`Page guide for ${pagePromptTour.title}`} data-testid="page-tour-prompt">
                <div className="tour-prompt-pill__text">
                    <span className="tour-prompt-pill__badge">
                        {pagePromptTour.tier === 'power' ? 'Power Tool' : 'Quick Guide'}
                    </span>
                    <div>
                        <strong>{pagePromptTour.title}</strong>
                        <span> — {pagePromptTour.steps.length}-step walkthrough</span>
                    </div>
                </div>
                <div className="tour-prompt-pill__actions">
                    <button
                        type="button"
                        className="btn btn-primary btn-sm"
                        onClick={() => onboarding.startTour(pagePromptTour.id)}
                    >
                        Show arrows
                    </button>
                    <button
                        type="button"
                        className="btn btn-sm"
                        onClick={() => onboarding.snoozePagePrompt(pagePromptTour.id)}
                    >
                        Later
                    </button>
                    <button
                        type="button"
                        className="onb-empty-guide__dismiss"
                        onClick={() => onboarding.dismissPagePrompt(pagePromptTour.id)}
                        aria-label="Skip guide for this page"
                        title="Don't ask again for this page"
                    >
                        ×
                    </button>
                </div>
            </div>
        );
    }

    if (!activeTour || !tourDef || !step) return null;

    const totalSteps = tourDef.steps.length;
    const isFirst = activeTour.stepIndex === 0;
    const isLast = activeTour.stepIndex >= totalSteps - 1;
    const pad = 6;
    const cardPos = computeCardPlacement(effectiveTargetRect, step.placement, cardHeight);

    return (
        <div className="tour-overlay-root" role="dialog" aria-modal="true" aria-label={`${tourDef.title} walkthrough`} data-testid="spotlight-tour">
            {/* Soft clickable backdrop */}
            <div
                className={`tour-backdrop${effectiveTargetRect ? ' tour-backdrop--transparent' : ''}`}
                onClick={() => onboarding.snoozeTour()}
            />

            {/* Spotlight ring with large outer shadow */}
            {effectiveTargetRect && (
                <div
                    className="tour-spotlight"
                    style={{
                        top: `${Math.max(2, effectiveTargetRect.top - pad)}px`,
                        left: `${Math.max(2, effectiveTargetRect.left - pad)}px`,
                        width: `${effectiveTargetRect.width + pad * 2}px`,
                        height: `${effectiveTargetRect.height + pad * 2}px`,
                    }}
                />
            )}

            {/* Floating instruction card with directional pointer arrow */}
            <div
                ref={cardRef}
                className="tour-card"
                style={{
                    top: `${cardPos.top}px`,
                    left: `${cardPos.left}px`,
                    width: `${cardPos.width}px`,
                }}
            >
                <PointerArrow direction={cardPos.arrowDir} offset={cardPos.arrowOffset} />

                <div className="tour-card__header">
                    <span className={`tour-tier-badge tour-tier-badge--${tourDef.tier}`}>
                        {tourDef.tier === 'power' ? 'Power Tool' : 'Core Guide'}
                    </span>
                    <span className="tour-card__counter">
                        Step {activeTour.stepIndex + 1} of {totalSteps}
                    </span>
                </div>

                <h4 className="tour-card__title">{step.title}</h4>
                <p className="tour-card__body">{step.body}</p>

                <div className="tour-card__footer">
                    <div className="tour-card__secondary">
                        <button
                            type="button"
                            className="onb-text-btn"
                            onClick={() => onboarding.skipTour()}
                        >
                            Skip
                        </button>
                        <button
                            type="button"
                            className="onb-text-btn"
                            onClick={() => onboarding.snoozeTour()}
                        >
                            Remind later
                        </button>
                    </div>
                    <div className="tour-card__primary">
                        {!isFirst && (
                            <button
                                type="button"
                                className="btn btn-sm"
                                onClick={() => onboarding.prevTourStep()}
                            >
                                Back
                            </button>
                        )}
                        <button
                            type="button"
                            className="btn btn-primary btn-sm"
                            onClick={() => (isLast ? onboarding.finishTour() : onboarding.nextTourStep())}
                        >
                            {isLast ? 'Done' : 'Next →'}
                        </button>
                    </div>
                </div>
            </div>
        </div>
    );
};

export default SpotlightTour;
