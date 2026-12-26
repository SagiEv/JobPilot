import React, { useEffect } from 'react';
import ModalPortal from './ModalPortal';
import ProviderBadge from './ProviderBadge';
import SetupGateIndicator from './SetupGateIndicator';
import QuickPasteButton from './QuickPasteButton';
import { SparklesIcon } from './Icons';
import { navigateToSettings, prettyProviderName } from './AiHealthProvider';
import { getAiErrorHelpUrl } from '../utils/errorHelpLinks';
import { MAX_CACHED_MESSAGES } from '../utils/messageHistoryCache';

const QuickMessageSender = ({
    variant = 'card', // 'card' | 'modal'
    isOpen = true,
    onClose,
    emailComposer,
    setEmailComposer,
    applications = [],
    isComposing = false,
    messageHistory = [],
    onOpenHistory,
    onGenerate,
    needsMailAiSetup = false,
    isMailBlocked = false,
    mailAi,
    activeMailProvider,
    activeMailHealth,
    messageAiError,
    setMessageAiError,
    settings,
    settingsLoading = false,
    saveAiRouting,
    addToast,
}) => {
    const isModal = variant === 'modal';

    useEffect(() => {
        if (!isModal || !isOpen) return undefined;
        const onKeyDown = (e) => {
            if (e.key === 'Escape') onClose?.();
        };
        window.addEventListener('keydown', onKeyDown);
        return () => window.removeEventListener('keydown', onKeyDown);
    }, [isModal, isOpen, onClose]);

    if (isModal && !isOpen) return null;

    const radioGroupName = isModal ? 'purpose-modal' : 'purpose';
    const appListId = isModal ? 'app-search-list-modal' : 'app-search-list';

    const headerActions = (
        <div className="dashboard-msg-header-actions">
            {messageHistory.length > 0 && (
                <button
                    type="button"
                    className="msg-cache-btn"
                    onClick={onOpenHistory}
                    title="View your last 5 generated messages"
                >
                    Recent ({messageHistory.length}/{MAX_CACHED_MESSAGES})
                </button>
            )}
            <ProviderBadge feature="mailCreator" align="right" />
        </div>
    );

    const bodyContent = (
        <>
            {needsMailAiSetup && (
                <div className="integration-setup-banner" style={{ marginBottom: '0.25rem' }} data-testid="quick-message-setup-banner">
                    <span className="integration-setup-banner__text">
                        Add an AI API key in Settings to choose a provider and generate personalized messages.
                    </span>
                    <button
                        type="button"
                        className="integration-setup-banner__cta"
                        onClick={() => {
                            if (isModal) onClose?.();
                            navigateToSettings('ai');
                        }}
                    >
                        Configure AI Key →
                    </button>
                </div>
            )}

            {(messageAiError || activeMailHealth) && !needsMailAiSetup && (() => {
                const switchTarget = messageAiError?.suggestedProvider || (mailAi?.isInvalid ? mailAi?.alternativeProvider : null);
                const isInvalidBanner = messageAiError?.code === 'INVALID_API_KEY' || activeMailHealth?.status === 'invalid';
                return (
                    <div
                        className={`ai-health-banner ${isInvalidBanner ? 'ai-health-banner--error' : 'ai-health-banner--warn'}`}
                        style={{ marginBottom: '0.25rem' }}
                        role="alert"
                    >
                        <span>{messageAiError?.message || activeMailHealth?.message}</span>
                        <div className="ai-health-banner__actions">
                            {switchTarget && (
                                <button
                                    type="button"
                                    className="btn btn-sm"
                                    onClick={async () => {
                                        try {
                                            await saveAiRouting({
                                                ...settings?.ai_routing,
                                                mailCreator: { provider: switchTarget, model: '' },
                                            });
                                            setMessageAiError(null);
                                        } catch {
                                            addToast?.('Failed to switch AI provider. Please try again.', 'error');
                                        }
                                    }}
                                >
                                    Switch to {prettyProviderName(switchTarget)}
                                </button>
                            )}
                            <button
                                type="button"
                                className="btn btn-sm"
                                onClick={() => {
                                    if (isModal) onClose?.();
                                    navigateToSettings('ai', messageAiError?.provider || activeMailProvider);
                                }}
                            >
                                {isInvalidBanner ? 'Update Key in Settings' : 'Open Settings'}
                            </button>
                            <a
                                href={getAiErrorHelpUrl(messageAiError?.code || activeMailHealth?.status, messageAiError?.message || activeMailHealth?.message)}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="error-help-link"
                            >
                                Learn why ↗
                            </a>
                        </div>
                    </div>
                );
            })()}

            <div style={{ display: 'flex', gap: '0.85rem', alignItems: 'center', flexWrap: 'wrap' }}>
                <label style={{ display: 'flex', alignItems: 'center', gap: '0.35rem', fontSize: '0.84rem', cursor: 'pointer' }}>
                    <input
                        type="radio"
                        name={radioGroupName}
                        value="referral"
                        checked={emailComposer.purpose === 'referral'}
                        onChange={() => setEmailComposer({ ...emailComposer, purpose: 'referral' })}
                    /> Ask for Referral
                </label>
                <label style={{ display: 'flex', alignItems: 'center', gap: '0.35rem', fontSize: '0.84rem', cursor: 'pointer' }}>
                    <input
                        type="radio"
                        name={radioGroupName}
                        value="application"
                        checked={emailComposer.purpose === 'application'}
                        onChange={() => setEmailComposer({ ...emailComposer, purpose: 'application' })}
                    /> Application Message
                </label>
                <div style={{ marginLeft: 'auto', display: 'flex', alignItems: 'center', gap: '0.35rem' }}>
                    <span style={{ fontSize: '0.8rem', color: '#555' }}>Lang:</span>
                    <select
                        className="field-input"
                        style={{ padding: '0.18rem 0.45rem', height: 'auto', width: 'auto', fontSize: '0.82rem' }}
                        value={emailComposer.language}
                        onChange={(e) => setEmailComposer({ ...emailComposer, language: e.target.value })}
                    >
                        <option value="En">English</option>
                        <option value="He">Hebrew</option>
                    </select>
                </div>
            </div>

            <div className="dashboard-msg-grid">
                <div className="quick-paste-field">
                    <input
                        type="text"
                        className="field-input quick-paste-field__input"
                        placeholder="Job Link"
                        value={emailComposer.jobLink}
                        onChange={(e) => setEmailComposer({ ...emailComposer, jobLink: e.target.value })}
                    />
                    <QuickPasteButton
                        variant="inline"
                        trim
                        ariaLabel="Paste into Job Link"
                        title="Paste Job Link"
                        onPasteText={(text) => setEmailComposer((prev) => ({ ...prev, jobLink: text }))}
                    />
                </div>
                <div>
                    <input
                        type="text"
                        list={appListId}
                        placeholder="Or select application..."
                        className="field-input"
                        onChange={(e) => {
                            const selected = applications.find((a) => `${a.COMPANY || 'Unknown'} - ${a.ROLE_ID || a.TITLE || 'Unknown'}` === e.target.value);
                            if (selected) {
                                setEmailComposer((prev) => ({
                                    ...prev,
                                    jobLink: selected.LINK || prev.jobLink,
                                    description: selected.INFO || selected.DESCRIPTION || prev.description,
                                }));
                                e.target.value = '';
                            }
                        }}
                    />
                    <datalist id={appListId}>
                        {applications.map((a) => (
                            <option key={a.id} value={`${a.COMPANY || 'Unknown'} - ${a.ROLE_ID || a.TITLE || 'Unknown'}`} />
                        ))}
                    </datalist>
                </div>
            </div>

            <div className="dashboard-msg-grid">
                <div className="quick-paste-field">
                    <input
                        type="text"
                        className="field-input quick-paste-field__input"
                        placeholder="Recipient Full Name"
                        value={emailComposer.addresseeName}
                        onChange={(e) => setEmailComposer({ ...emailComposer, addresseeName: e.target.value })}
                    />
                    <QuickPasteButton
                        variant="inline"
                        trim
                        ariaLabel="Paste into Recipient Full Name"
                        title="Paste Recipient Full Name"
                        onPasteText={(text) => setEmailComposer((prev) => ({ ...prev, addresseeName: text }))}
                    />
                </div>
                <div className="quick-paste-field">
                    <input
                        type="email"
                        className="field-input quick-paste-field__input"
                        placeholder="Recipient Email"
                        value={emailComposer.recipientEmail}
                        onChange={(e) => setEmailComposer({ ...emailComposer, recipientEmail: e.target.value })}
                    />
                    <QuickPasteButton
                        variant="inline"
                        trim
                        ariaLabel="Paste into Recipient Email"
                        title="Paste Recipient Email"
                        onPasteText={(text) => setEmailComposer((prev) => ({ ...prev, recipientEmail: text }))}
                    />
                </div>
            </div>

            <div className="dashboard-msg-grid">
                <div className="quick-paste-field">
                    <input
                        type="text"
                        className="field-input quick-paste-field__input"
                        placeholder="GitHub Portfolio (Optional)"
                        value={emailComposer.githubPortfolio}
                        onChange={(e) => setEmailComposer({ ...emailComposer, githubPortfolio: e.target.value })}
                    />
                    <QuickPasteButton
                        variant="inline"
                        trim
                        ariaLabel="Paste into GitHub Portfolio"
                        title="Paste GitHub Portfolio"
                        onPasteText={(text) => setEmailComposer((prev) => ({ ...prev, githubPortfolio: text }))}
                    />
                </div>
                <input
                    type="file"
                    className="field-input"
                    accept=".pdf"
                    title="Upload CV (Optional — defaults to your Candidate Data CV)"
                    aria-label="Upload CV (Optional)"
                    style={{ padding: '4px 8px', fontSize: '0.8rem' }}
                    onChange={(e) => setEmailComposer({ ...emailComposer, cvFile: e.target.files[0] })}
                />
            </div>

            <div className="quick-paste-textarea-wrap">
                <textarea
                    className="textarea dashboard-msg-textarea quick-paste-textarea-wrap__input"
                    placeholder="Job Description (Optional if link provided)"
                    value={emailComposer.description}
                    onChange={(e) => setEmailComposer({ ...emailComposer, description: e.target.value })}
                ></textarea>
                <QuickPasteButton
                    variant="textarea"
                    ariaLabel="Paste into Job Description"
                    title="Paste Job Description"
                    onPasteText={(text) => setEmailComposer((prev) => ({ ...prev, description: text }))}
                />
            </div>
        </>
    );

    const footerContent = (
        <>
            <span style={{ fontSize: '0.75rem', color: '#0f6e56', display: 'inline-flex', alignItems: 'center', flexWrap: 'wrap', gap: '3px' }}>
                <SparklesIcon size={12} style={{ marginRight: '1px' }} />
                <span>Uses your</span>
                <button
                    type="button"
                    className="dashboard-inline-link"
                    onClick={() => {
                        if (isModal) onClose?.();
                        window.dispatchEvent(new CustomEvent('jobpilot:navigate', { detail: { tab: 'candidate-data' } }));
                    }}
                    title="Manage the CV, career goals, skills, and projects sent to AI"
                >
                    Candidate Data
                </button>
                <span>(CV, skills &amp; projects) automatically</span>
            </span>
            <div className="dashboard-msg-footer-actions">
                {messageHistory.length > 0 && (
                    <button
                        type="button"
                        className="btn btn-sm"
                        onClick={onOpenHistory}
                    >
                        View Last
                    </button>
                )}
                <button
                    type="button"
                    className={`btn btn-primary btn-sm${isMailBlocked && !settingsLoading ? (mailAi?.isInvalid ? ' btn-ai-blocked btn-ai-blocked--invalid' : ' btn-ai-blocked') : ''}`}
                    onClick={onGenerate}
                    disabled={isComposing || isMailBlocked || settingsLoading}
                    title={isMailBlocked && !settingsLoading ? (mailAi?.blockReason || undefined) : undefined}
                >
                    {isComposing ? 'Generating...' : 'Generate Message'}
                </button>
            </div>
        </>
    );

    if (isModal) {
        return (
            <ModalPortal>
                <div
                    className="modal-overlay"
                    role="dialog"
                    aria-modal="true"
                    aria-label="Quick Message Sender"
                    onClick={(e) => {
                        if (e.target === e.currentTarget) onClose?.();
                    }}
                >
                    <div className="modal dashboard-msg-modal" onClick={(e) => e.stopPropagation()}>
                        <div className="modal-header dashboard-msg-modal__header">
                            <div className="dashboard-msg-modal__title-row">
                                <h2 style={{ margin: 0, fontSize: '1.08rem', display: 'flex', alignItems: 'center', gap: '0.45rem' }}>
                                    <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
                                        <path d="M4 4h16c1.1 0 2 .9 2 2v12c0 1.1-.9 2-2 2H4c-1.1 0-2-.9-2-2V6c0-1.1.9-2 2-2z"></path>
                                        <polyline points="22,6 12,13 2,6"></polyline>
                                    </svg>
                                    Quick Message Sender
                                    {needsMailAiSetup && (
                                        <SetupGateIndicator
                                            type="ai"
                                            interactive
                                            size={14}
                                            placement="bottom"
                                            tooltip="Configure at least one AI API key in Settings → AI Integration to select a provider and generate messages."
                                            ariaLabel="Quick Message Sender requires an AI API key. Open AI Settings."
                                            onClick={() => {
                                                onClose?.();
                                                navigateToSettings('ai');
                                            }}
                                        />
                                    )}
                                </h2>
                                <button
                                    type="button"
                                    className="modal-close"
                                    aria-label="Close quick message sender"
                                    onClick={onClose}
                                >
                                    ✕
                                </button>
                            </div>
                            <div className="dashboard-msg-modal__meta-row">
                                {headerActions}
                            </div>
                        </div>

                        <div className="modal-body dashboard-msg-modal__body">
                            {bodyContent}
                        </div>

                        <div className="modal-footer dashboard-msg-modal__footer">
                            {footerContent}
                        </div>
                    </div>
                </div>
            </ModalPortal>
        );
    }

    return (
        <div className="card dashboard-bottom-card dashboard-msg-card" data-tour="dashboard-message-sender">
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '0.5rem', marginBottom: '0.4rem', flexWrap: 'wrap', flexShrink: 0 }}>
                <h2 style={{ fontSize: '1.05rem', color: '#333', margin: 0, display: 'flex', alignItems: 'center', gap: '0.45rem' }}>
                    <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
                        <path d="M4 4h16c1.1 0 2 .9 2 2v12c0 1.1-.9 2-2 2H4c-1.1 0-2-.9-2-2V6c0-1.1.9-2 2-2z"></path>
                        <polyline points="22,6 12,13 2,6"></polyline>
                    </svg>
                    Quick Message Sender
                    {needsMailAiSetup && (
                        <SetupGateIndicator
                            type="ai"
                            interactive
                            size={14}
                            placement="bottom"
                            tooltip="Configure at least one AI API key in Settings → AI Integration to select a provider and generate messages."
                            ariaLabel="Quick Message Sender requires an AI API key. Open AI Settings."
                            onClick={() => navigateToSettings('ai')}
                        />
                    )}
                </h2>
                {headerActions}
            </div>

            <div className="dashboard-card-scroll dashboard-msg-body custom-scrollbar">
                {bodyContent}
            </div>

            <div className="dashboard-msg-footer">
                {footerContent}
            </div>
        </div>
    );
};

export default QuickMessageSender;
