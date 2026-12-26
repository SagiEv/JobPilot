import React, { useEffect, useState } from 'react';
import ModalPortal from './ModalPortal';
import { useToast } from './ToastProvider';
import { buildMailtoHref } from '../utils/messageHistoryCache';
import { getTextDirection } from '../utils/helpers';

const formatShortAgo = (iso) => {
    if (!iso) return '';
    const diff = Date.now() - new Date(iso).getTime();
    const mins = Math.floor(diff / 60000);
    if (mins < 1) return 'Just now';
    if (mins < 60) return `${mins}m ago`;
    const hours = Math.floor(mins / 60);
    if (hours < 24) return `${hours}h ago`;
    return `${Math.floor(hours / 24)}d ago`;
};

const GeneratedMessageModal = ({
    isOpen,
    onClose,
    messages = [],
    activeId,
    onSelectId,
    onUpdateMessage,
    onClearHistory,
    onCopied,
}) => {
    const { addToast } = useToast() || {};
    const [copiedId, setCopiedId] = useState(null);

    useEffect(() => {
        if (!isOpen) return;
        const handleKeyDown = (e) => {
            if (e.key === 'Escape') onClose?.();
        };
        window.addEventListener('keydown', handleKeyDown);
        return () => window.removeEventListener('keydown', handleKeyDown);
    }, [isOpen, onClose]);

    if (!isOpen) return null;

    const activeEntry = messages.find((m) => m.id === activeId) || messages[0] || null;
    const isCopied = activeEntry && copiedId === activeEntry.id;

    const handleCopy = async () => {
        if (!activeEntry?.message) return;
        try {
            if (!navigator.clipboard?.writeText) {
                throw new Error('Clipboard unavailable');
            }
            await navigator.clipboard.writeText(activeEntry.message);
            setCopiedId(activeEntry.id);
            onCopied?.();
            setTimeout(() => {
                setCopiedId((prev) => (prev === activeEntry.id ? null : prev));
            }, 1500);
        } catch {
            addToast?.('Could not copy message to clipboard.', 'error');
        }
    };

    return (
        <ModalPortal>
        <div
            className="modal-overlay"
            role="dialog"
            aria-modal="true"
            aria-label="Generated Message"
            onClick={(e) => {
                if (e.target === e.currentTarget) onClose?.();
            }}
        >
            <div className="modal modal--wide" onClick={(e) => e.stopPropagation()} style={{ maxWidth: '720px' }}>
                <div className="modal-header">
                    <div>
                        <h2 style={{ margin: 0 }}>Generated Message</h2>
                        <div style={{ fontSize: '12px', color: 'var(--text-muted, #6b7280)', marginTop: '2px' }}>
                            Saved locally in this browser (up to last 5 messages) · Edit directly before sending
                        </div>
                    </div>
                    <button type="button" className="modal-close" aria-label="Close generated message" onClick={onClose}>
                        ✕
                    </button>
                </div>

                {messages.length > 0 && (
                    <div className="msg-cache-strip">
                        <span className="msg-cache-strip__label">Recent ({messages.length}/5):</span>
                        <div className="msg-cache-strip__chips" role="tablist" aria-label="Cached generated messages">
                            {messages.map((item, idx) => {
                                const isActive = activeEntry?.id === item.id;
                                const labelHasPurpose = /^(?:referral|application)\b/i.test(String(item.label || '').trim());
                                return (
                                    <button
                                        key={item.id}
                                        type="button"
                                        role="tab"
                                        aria-selected={isActive}
                                        className={`msg-cache-chip${isActive ? ' is-active' : ''}`}
                                        onClick={() => onSelectId?.(item.id)}
                                        title={labelHasPurpose ? item.label : `${item.label} (${item.purpose === 'application' ? 'Application' : 'Referral'})`}
                                    >
                                        <span className="msg-cache-chip__idx">{idx + 1}.</span>
                                        <span className="msg-cache-chip__text">{item.label}</span>
                                        {!labelHasPurpose && (
                                            <span className="msg-cache-chip__meta">
                                                · {item.purpose === 'application' ? 'App' : 'Ref'}
                                            </span>
                                        )}
                                    </button>
                                );
                            })}
                        </div>
                        <button
                            type="button"
                            className="msg-cache-strip__clear"
                            onClick={onClearHistory}
                            title="Clear cached messages"
                        >
                            Clear
                        </button>
                    </div>
                )}

                <div className="modal-body" style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
                    {activeEntry ? (
                        <>
                            <div className="msg-modal-meta">
                                <span>
                                    {activeEntry.recipientName || activeEntry.recipientEmail
                                        ? `To: ${[activeEntry.recipientName, activeEntry.recipientEmail].filter(Boolean).join(' · ')}`
                                        : 'Recipient: General'}
                                    {' · '}
                                    {activeEntry.purpose === 'application' ? 'Application Message' : 'Referral Request'}
                                    {' · '}
                                    {activeEntry.language === 'He' ? 'Hebrew' : 'English'}
                                </span>
                                <span>
                                    {activeEntry.provider ? `${activeEntry.provider} · ` : ''}
                                    {formatShortAgo(activeEntry.createdAt)}
                                </span>
                            </div>

                            <textarea
                                className="textarea msg-modal-textarea"
                                aria-label="Generated message content"
                                value={activeEntry.message}
                                dir={getTextDirection(activeEntry.message)}
                                onChange={(e) => onUpdateMessage?.(activeEntry.id, e.target.value)}
                                rows={11}
                            />
                        </>
                    ) : (
                        <div style={{ textAlign: 'center', padding: '2rem 1rem', color: 'var(--text-muted, #6b7280)' }}>
                            No cached generated messages yet. Generate a message from the Quick Message Sender to see it here.
                        </div>
                    )}
                </div>

                <div className="modal-footer" style={{ justifyContent: 'space-between', alignItems: 'center' }}>
                    <span style={{ fontSize: '12px', color: 'var(--text-muted, #6b7280)' }}>
                        {activeEntry?.jobLink ? (
                            <a href={activeEntry.jobLink} target="_blank" rel="noreferrer" style={{ color: '#0f6e56', textDecoration: 'underline' }}>
                                Open Job Link ↗
                            </a>
                        ) : (
                            'Tip: Edits are saved automatically to your recent cache.'
                        )}
                    </span>
                    <div style={{ display: 'flex', gap: '8px' }}>
                        {activeEntry && (
                            <>
                                <a
                                    href={buildMailtoHref(activeEntry)}
                                    className="btn"
                                    style={{ textDecoration: 'none', display: 'inline-flex', alignItems: 'center', gap: '6px' }}
                                >
                                    Open in Email
                                </a>
                                <button type="button" className="btn btn-primary" onClick={handleCopy}>
                                    {isCopied ? '✓ Copied' : 'Copy Message'}
                                </button>
                            </>
                        )}
                        <button type="button" className="btn" onClick={onClose}>
                            Close
                        </button>
                    </div>
                </div>
            </div>
        </div>
        </ModalPortal>
    );
};

export default GeneratedMessageModal;
