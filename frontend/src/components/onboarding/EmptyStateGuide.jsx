import React from 'react';
import { useOnboarding } from './OnboardingProvider';
import { SparklesIcon } from '../Icons';

/**
 * Friendly, dismissible empty-state instruction banner/card shown when a page has no user data yet.
 */
const EmptyStateGuide = ({
    guideId,
    icon = <SparklesIcon size={22} />,
    title,
    description,
    primaryAction = null, // { label, onClick }
    secondaryAction = null, // { label, onClick }
    tourId = null,
    compact = false,
}) => {
    const onboarding = useOnboarding();

    if (onboarding && !onboarding.shouldShowEmptyGuide(guideId)) {
        return null;
    }

    return (
        <div
            className={`onb-empty-guide${compact ? ' onb-empty-guide--compact' : ''}`}
            data-testid={`empty-guide-${guideId}`}
        >
            <div className="onb-empty-guide__main">
                <div className="onb-empty-guide__icon" aria-hidden="true">{icon}</div>
                <div className="onb-empty-guide__content">
                    <div className="onb-empty-guide__title">{title}</div>
                    <p className="onb-empty-guide__desc">{description}</p>
                    <div className="onb-empty-guide__actions">
                        {primaryAction && (
                            <button
                                type="button"
                                className="btn btn-primary btn-sm"
                                onClick={primaryAction.onClick}
                            >
                                {primaryAction.label}
                            </button>
                        )}
                        {secondaryAction && (
                            <button
                                type="button"
                                className="btn btn-sm"
                                onClick={secondaryAction.onClick}
                            >
                                {secondaryAction.label}
                            </button>
                        )}
                        {tourId && onboarding && (
                            <button
                                type="button"
                                className="onb-link-btn"
                                onClick={() => onboarding.startTour(tourId)}
                            >
                                Show me how →
                            </button>
                        )}
                    </div>
                </div>
            </div>
            {onboarding && (
                <button
                    type="button"
                    className="onb-empty-guide__dismiss"
                    title="Dismiss tip"
                    aria-label="Dismiss tip"
                    onClick={() => onboarding.dismissEmptyGuide(guideId)}
                >
                    ×
                </button>
            )}
        </div>
    );
};

export default EmptyStateGuide;
