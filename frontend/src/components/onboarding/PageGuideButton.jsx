import React from 'react';
import { useOnboarding } from './OnboardingProvider';

/**
 * Compact "? Guide" button placed in page headers/toolbars to replay that page's arrow walkthrough anytime.
 */
const PageGuideButton = ({ tourId, label = 'Guide' }) => {
    const onboarding = useOnboarding();
    if (!onboarding) return null;

    return (
        <button
            type="button"
            className="btn btn-sm onb-guide-btn"
            onClick={() => onboarding.startTour(tourId)}
            title="Show interactive page guide"
            aria-label={`Show interactive ${label.toLowerCase()}`}
        >
            <span className="onb-guide-btn__q" aria-hidden="true">?</span>
            <span>{label}</span>
        </button>
    );
};

export default PageGuideButton;
