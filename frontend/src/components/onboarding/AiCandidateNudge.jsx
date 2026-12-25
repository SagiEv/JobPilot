import React from 'react';
import { useOnboarding } from './OnboardingProvider';

/**
 * Dismissible suggestion banner shown when the user has connected an AI provider
 * but still has incomplete Candidate Data (Career Goals, Skills, or Portfolio).
 */
const AiCandidateNudge = ({ compact = false }) => {
    const onboarding = useOnboarding();

    if (!onboarding || !onboarding.shouldShowAiCandidateNudge) {
        return null;
    }

    const { missingCandidateAreas = [], firstIncompleteCandidateSubTab, dismissAiCandidateNudge } = onboarding;

    const handleOpenCandidateData = () => {
        window.dispatchEvent(
            new CustomEvent('jobpilot:navigate', {
                detail: { tab: 'candidate-data', subTab: firstIncompleteCandidateSubTab || 'career' },
            })
        );
    };

    return (
        <div
            className={`onb-ai-nudge${compact ? ' onb-ai-nudge--compact' : ''}`}
            data-testid="ai-candidate-nudge"
        >
            <div className="onb-ai-nudge__body">
                <span className="onb-ai-nudge__badge">AI Tip</span>
                <div className="onb-ai-nudge__text">
                    <strong>Make your AI results smarter:</strong> Your AI integration is active, but your{' '}
                    <strong>Candidate Data</strong> is still missing{' '}
                    <span>{missingCandidateAreas.join(', ')}</span>. AI uses this profile for Role-Fit scoring, CV Tailoring, and Mail Creation.
                </div>
            </div>
            <div className="onb-ai-nudge__actions">
                <button
                    type="button"
                    className="btn btn-primary btn-sm"
                    onClick={handleOpenCandidateData}
                >
                    Review Candidate Data →
                </button>
                <button
                    type="button"
                    className="onb-empty-guide__dismiss"
                    onClick={dismissAiCandidateNudge}
                    aria-label="Dismiss AI candidate data suggestion"
                    title="Dismiss"
                >
                    ×
                </button>
            </div>
        </div>
    );
};

export default AiCandidateNudge;
