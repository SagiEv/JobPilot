import React, { useState, useMemo } from 'react';
import { getTextDirection } from '../../utils/helpers';
import {
    IconCopy,
    IconCheck,
    IconStar,
    IconEyeOff,
    IconEye,
    IconExternalLink,
    IconQuestion,
    IconSteps,
} from './ReconIcons';

const TIER_META = {
    strong: { label: 'Strong Match', className: 'recon-tier--strong' },
    related: { label: 'Related', className: 'recon-tier--related' },
    weak: { label: 'Weak Match', className: 'recon-tier--weak' },
    none: { label: 'Other Role', className: 'recon-tier--none' },
};

const dedupeMatchedChips = (relevance) => {
    if (!relevance) return [];
    const seen = new Set();
    const chips = [];
    for (const term of [...(relevance.matchedRoleTerms || []), ...(relevance.matchedInfoKeywords || [])]) {
        const key = String(term || '').trim().toLowerCase();
        if (!key || seen.has(key)) continue;
        seen.add(key);
        chips.push(term);
    }
    return chips;
};

export const ReconSkeletonCard = () => (
    <div className="recon-card recon-skeleton-card" aria-hidden="true">
        <div className="recon-skeleton-row">
            <div className="recon-skel recon-skel--title" />
            <div className="recon-skel recon-skel--meta" />
        </div>
        <div className="recon-card__grid recon-card__grid--two-col">
            <div className="recon-skel recon-skel--block" />
            <div className="recon-skel recon-skel--block" />
        </div>
    </div>
);

const ReconCard = ({
    item,
    bookmarked,
    hidden,
    selected,
    showCompanyBadge,
    onSelectClick,
    onToggleBookmark,
    onToggleHide,
    onCopySingle,
}) => {
    const [answersOpen, setAnswersOpen] = useState(false);
    const [justCopied, setJustCopied] = useState(false);

    const tierInfo = item.relevance ? (TIER_META[item.relevance.tier] || TIER_META.none) : null;
    const matchedChips = useMemo(() => dedupeMatchedChips(item.relevance), [item.relevance]);
    const questionsDir = getTextDirection(item.questions || '');
    const processDir = getTextDirection(item.processDetails || '');
    const answerCount = Array.isArray(item.answers) ? item.answers.length : 0;
    const hasBothColumns = Boolean(item.questions && item.processDetails);

    const primaryDate = item.interviewDate || item.postedDate || '';
    const dateTooltip = [
        item.interviewDate ? `Interview: ${item.interviewDate}` : '',
        item.postedDate ? `Posted: ${item.postedDate}` : '',
    ]
        .filter(Boolean)
        .join(' · ');

    const handleCopy = async () => {
        const ok = await onCopySingle(item);
        if (ok) {
            setJustCopied(true);
            setTimeout(() => setJustCopied(false), 1400);
        }
    };

    return (
        <article
            className={`recon-card${hidden ? ' recon-card--hidden' : ''}${bookmarked ? ' recon-card--bookmarked' : ''}${selected ? ' recon-card--selected' : ''}`}
            data-testid={`recon-card-${item.externalId}`}
        >
            <div className="recon-card__header">
                <div className="recon-card__left">
                    <label className="recon-card__check-wrap" title="Select report (Shift+click for range)">
                        <input
                            type="checkbox"
                            className="recon-card__checkbox"
                            checked={selected}
                            onChange={() => {}}
                            onClick={onSelectClick}
                            aria-label={`Select ${item.role}`}
                        />
                    </label>
                    <div className="recon-card__title-block">
                        <div className="recon-card__title-line">
                            <h3 className="recon-card__role">{item.role}</h3>
                            {tierInfo && (
                                <span
                                    className={`recon-badge recon-badge--score ${tierInfo.className}`}
                                    data-testid={`recon-score-${item.externalId}`}
                                >
                                    <span className="recon-tier-dot" aria-hidden="true" />
                                    {item.relevance.score}% {tierInfo.label}
                                </span>
                            )}
                            {showCompanyBadge && item.companyDisplay && (
                                <span className="recon-badge recon-badge--company">
                                    {item.companyDisplay}
                                </span>
                            )}
                            {hidden && <span className="recon-badge recon-badge--muted">Hidden</span>}
                        </div>

                        {matchedChips.length > 0 && (
                            <div className="recon-card__matched">
                                <span className="recon-card__matched-label">Matched</span>
                                {matchedChips.map((chip) => (
                                    <span key={chip} className="recon-match-chip">
                                        {chip}
                                    </span>
                                ))}
                            </div>
                        )}
                    </div>
                </div>

                <div className="recon-card__right">
                    <div className="recon-card__meta" title={dateTooltip || undefined}>
                        <span className="recon-card__source-label">TheWorker</span>
                        {primaryDate && (
                            <>
                                <span className="recon-card__meta-dot" aria-hidden="true">·</span>
                                <span className="recon-card__date">{primaryDate}</span>
                            </>
                        )}
                    </div>

                    <div className="recon-card__actions">
                        <button
                            type="button"
                            className={`recon-ghost-btn${justCopied ? ' is-copied' : ''}`}
                            onClick={handleCopy}
                            title="Copy interview report as Markdown"
                            aria-label="Copy interview"
                        >
                            {justCopied ? <IconCheck size={14} /> : <IconCopy size={14} />}
                        </button>
                        <button
                            type="button"
                            className={`recon-ghost-btn${bookmarked ? ' is-bookmarked' : ''}`}
                            onClick={onToggleBookmark}
                            title={bookmarked ? 'Unstar interview' : 'Star interview'}
                            aria-label={bookmarked ? 'Unstar interview' : 'Star interview'}
                            aria-pressed={bookmarked}
                        >
                            <IconStar size={14} filled={bookmarked} />
                        </button>
                        {hidden ? (
                            <button
                                type="button"
                                className="recon-ghost-btn recon-ghost-btn--unhide"
                                onClick={onToggleHide}
                                title="Unhide interview"
                                aria-label="Unhide interview"
                                aria-pressed={true}
                            >
                                <IconEye size={13} />
                                <span>Unhide</span>
                            </button>
                        ) : (
                            <button
                                type="button"
                                className="recon-ghost-btn"
                                onClick={onToggleHide}
                                title="Hide interview"
                                aria-label="Hide interview"
                                aria-pressed={false}
                            >
                                <IconEyeOff size={14} />
                            </button>
                        )}
                        {item.sourceUrl && (
                            <a
                                href={item.sourceUrl}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="recon-ghost-btn"
                                title="Open original page on TheWorker"
                                aria-label="Open source page"
                            >
                                <IconExternalLink size={14} />
                            </a>
                        )}
                    </div>
                </div>
            </div>

            {(item.questions || item.processDetails) && (
                <div className={`recon-card__grid${hasBothColumns ? ' recon-card__grid--two-col' : ''}`}>
                    {item.questions ? (
                        <div className="recon-block recon-block--questions" dir={questionsDir}>
                            <div className="recon-block__label">
                                <IconQuestion size={12} />
                                <span>Reported Questions</span>
                            </div>
                            <div className="recon-block__text">{item.questions}</div>
                        </div>
                    ) : null}

                    {item.processDetails ? (
                        <div className="recon-block recon-block--process" dir={processDir}>
                            <div className="recon-block__label">
                                <IconSteps size={12} />
                                <span>Interview Process</span>
                            </div>
                            <div className="recon-block__text">{item.processDetails}</div>
                        </div>
                    ) : null}
                </div>
            )}

            {answerCount > 0 && (
                <div className="recon-answers">
                    <button
                        type="button"
                        className="recon-answers__toggle"
                        onClick={() => setAnswersOpen((v) => !v)}
                        aria-expanded={answersOpen}
                    >
                        {answersOpen ? '▾' : '▸'} Community Answers ({answerCount})
                    </button>
                    {answersOpen && (
                        <div className="recon-answers__list">
                            {item.answers.map((ans, idx) => (
                                <div key={idx} className="recon-answers__item" dir={getTextDirection(ans)}>
                                    {ans}
                                </div>
                            ))}
                        </div>
                    )}
                </div>
            )}
        </article>
    );
};

export default ReconCard;
