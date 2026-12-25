import React, { useState, useMemo } from 'react';
import ModalPortal from './ModalPortal';
import { AlertTriangleIcon, SparklesIcon } from './Icons';

const CV_SECTIONS = [
    { key: 'summary', label: 'Summary' },
    { key: 'technicalSkills', label: 'Technical Skills' },
    { key: 'experience', label: 'Experience', supportsHeadings: true },
    { key: 'projects', label: 'Projects', supportsHeadings: true },
    { key: 'education', label: 'Education', supportsHeadings: true },
    { key: 'additionalInformation', label: 'Additional Info' },
];

const PERSONAL_FIELDS = [
    { key: 'name', label: 'Full Name', placeholder: 'e.g. Jane Doe' },
    { key: 'email', label: 'Email', placeholder: 'jane@example.com' },
    { key: 'phone', label: 'Phone', placeholder: '+1 555-123-4567' },
    { key: 'linkedin', label: 'LinkedIn', placeholder: 'https://linkedin.com/in/...' },
    { key: 'github', label: 'GitHub', placeholder: 'https://github.com/...' },
];

const INLINE_DATE_RANGE_RE = /\b(?:\d{1,2}\/)?(?:19|20)\d{2}\s*(?:[–—-]|\bto\b)\s*(?:(?:\d{1,2}\/)?(?:19|20)\d{2}|present|current|now|ongoing)\b/i;
const YEAR_PARENS_RE = /\((?:[A-Za-z]+\.?\s+)?(?:19|20)\d{2}(?:\s*(?:[–—-]|\bto\b)\s*(?:[A-Za-z]+\.?\s+)?(?:(?:19|20)\d{2}|present|current|now))?\)/i;
const MOJIBAKE_RE = /\uFFFD|[\u00C0-\u00FF]{2,}[^a-zA-Z\s]*[#%^]/;

const decodeEntities = (str = '') =>
    String(str || '')
        .replace(/&amp;/g, '&')
        .replace(/&lt;/g, '<')
        .replace(/&gt;/g, '>')
        .replace(/&quot;/g, '"')
        .replace(/&#39;|&apos;/g, "'")
        .replace(/&nbsp;/g, ' ');

const escapeHtml = (str = '') =>
    String(str || '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');

export const htmlToEditableLines = (html = '') => {
    if (!html) return '';
    const lines = [];
    const blockRe = /<(p|li)\b[^>]*>([\s\S]*?)<\/\1>/gi;
    let m;
    while ((m = blockRe.exec(String(html))) !== null) {
        const tag = m[1].toLowerCase();
        const plain = decodeEntities(m[2].replace(/<br\s*\/?>/gi, '\n').replace(/<[^>]+>/g, '')).trim();
        if (!plain) continue;
        lines.push(tag === 'li' ? `• ${plain}` : plain);
    }
    if (lines.length === 0) {
        const fallback = decodeEntities(String(html).replace(/<[^>]+>/g, ' ')).trim();
        return fallback;
    }
    return lines.join('\n');
};

export const editableLinesToQuillHtml = (text = '', { autoBoldHeadings = false } = {}) => {
    const rawLines = String(text || '').replace(/\r\n/g, '\n').split('\n');
    const html = [];
    let bullets = [];

    const flushBullets = () => {
        if (bullets.length > 0) {
            html.push(`<ul>${bullets.map((b) => `<li>${escapeHtml(b)}</li>`).join('')}</ul>`);
            bullets = [];
        }
    };

    const trimmedLines = rawLines.map((l) => l.trim());
    let prevWasBulletOrStart = true;

    for (let i = 0; i < trimmedLines.length; i += 1) {
        const line = trimmedLines[i];
        if (!line) {
            flushBullets();
            continue;
        }
        const bulletMatch = line.match(/^(?:[•●▪◦\-*]|\d+\.)\s+(.+)$/);
        if (bulletMatch) {
            bullets.push(bulletMatch[1].trim());
            prevWasBulletOrStart = true;
        } else {
            flushBullets();
            let nextNonEmpty = '';
            for (let j = i + 1; j < trimmedLines.length; j += 1) {
                if (trimmedLines[j]) {
                    nextNonEmpty = trimmedLines[j];
                    break;
                }
            }
            const isHeading =
                autoBoldHeadings &&
                line.length <= 140 &&
                (INLINE_DATE_RANGE_RE.test(line) ||
                    YEAR_PARENS_RE.test(line) ||
                    (prevWasBulletOrStart && /^(?:[•●▪◦\-*]|\d+\.)\s+/.test(nextNonEmpty) && !/[!?]$/.test(line)));
            html.push(isHeading ? `<p><strong>${escapeHtml(line)}</strong></p>` : `<p>${escapeHtml(line)}</p>`);
            prevWasBulletOrStart = false;
        }
    }
    flushBullets();
    return html.join('');
};

const hasSectionText = (html = '') =>
    typeof html === 'string' && html.replace(/<[^>]+>/g, '').replace(/&nbsp;/gi, ' ').trim().length > 0;

const countSectionItems = (html = '') => {
    if (!hasSectionText(html)) return 0;
    const blocks = String(html).match(/<(?:p|li)\b/gi);
    return blocks ? blocks.length : 1;
};

const hasEncodingArtifact = (html = '') => {
    const plain = decodeEntities(String(html || '').replace(/<[^>]+>/g, ' '));
    return MOJIBAKE_RE.test(plain);
};

const needsHeadingAutoFormat = (cvData = {}) => {
    for (const sec of CV_SECTIONS) {
        if (!sec.supportsHeadings) continue;
        const html = cvData?.[sec.key];
        if (hasSectionText(html) && !/<(?:strong|b)\b/i.test(html)) {
            return true;
        }
    }
    return false;
};

const CvImportReviewBody = ({
    importedVersion,
    profile = {},
    onSavePersonalInfo,
    onUpdateCvData,
    onReupload,
    onDone,
    inline = false,
}) => {
    const hints = importedVersion?.personalInfoHints || {};
    const [cvDraft, setCvDraft] = useState(() => ({ ...(importedVersion?.cvData || {}) }));
    const [personalDraft, setPersonalDraft] = useState(() => ({
        name: hints.name || profile?.name || '',
        email: hints.email || profile?.email || '',
        phone: hints.phone || profile?.phone || '',
        linkedin: hints.linkedin || profile?.linkedin || '',
        github: hints.github || profile?.github || profile?.website || '',
    }));

    const firstPopulatedKey = useMemo(() => {
        const found = CV_SECTIONS.find((s) => hasSectionText(cvDraft[s.key]));
        return found ? found.key : 'summary';
    }, [cvDraft]);

    const [activeSectionKey, setActiveSectionKey] = useState(firstPopulatedKey);
    const [editingSectionKey, setEditingSectionKey] = useState(null);
    const [sectionEditText, setSectionEditText] = useState('');
    const [moveTargetKey, setMoveTargetKey] = useState('');
    const [isSaving, setIsSaving] = useState(false);
    const [statusMessage, setStatusMessage] = useState('');
    const [personalExpanded, setPersonalExpanded] = useState(() => {
        const missingNameOrEmail = !(hints.name || profile?.name) || !(hints.email || profile?.email);
        return missingNameOrEmail;
    });

    const populatedCount = useMemo(
        () => CV_SECTIONS.filter((s) => hasSectionText(cvDraft[s.key])).length,
        [cvDraft]
    );

    const artifactSections = useMemo(
        () => CV_SECTIONS.filter((s) => hasEncodingArtifact(cvDraft[s.key])),
        [cvDraft]
    );

    const canAutoFormat = useMemo(() => needsHeadingAutoFormat(cvDraft), [cvDraft]);

    const detectedPersonalCount = useMemo(
        () => PERSONAL_FIELDS.filter((f) => String(personalDraft[f.key] || '').trim().length > 0).length,
        [personalDraft]
    );

    const persistCvDraft = async (nextCvData, feedbackMsg) => {
        const previousDraft = cvDraft;
        setCvDraft(nextCvData);
        if (typeof onUpdateCvData === 'function' && importedVersion?.id) {
            setIsSaving(true);
            try {
                await onUpdateCvData(importedVersion.id, nextCvData);
                if (feedbackMsg) setStatusMessage(feedbackMsg);
            } catch {
                setCvDraft(previousDraft);
                setStatusMessage('Failed to save changes. Please try again.');
            } finally {
                setIsSaving(false);
            }
        } else if (feedbackMsg) {
            setStatusMessage(feedbackMsg);
        }
    };

    const handleAutoFormatHeadings = async () => {
        const next = { ...cvDraft };
        let formattedCount = 0;
        for (const sec of CV_SECTIONS) {
            if (!sec.supportsHeadings) continue;
            const html = next[sec.key];
            if (!hasSectionText(html)) continue;
            const plain = htmlToEditableLines(html);
            const formatted = editableLinesToQuillHtml(plain, { autoBoldHeadings: true });
            if (formatted !== html) {
                next[sec.key] = formatted;
                formattedCount += 1;
            }
        }
        if (formattedCount > 0) {
            await persistCvDraft(next, `Auto-formatted headings in ${formattedCount} section${formattedCount === 1 ? '' : 's'} for CV Designs.`);
        } else {
            setStatusMessage('Headings are already formatted for CV Designs.');
        }
    };

    const handleStartEditSection = (secKey) => {
        setEditingSectionKey(secKey);
        setSectionEditText(htmlToEditableLines(cvDraft[secKey] || ''));
        setMoveTargetKey('');
    };

    const handleSaveSectionEdit = async () => {
        if (!editingSectionKey) return;
        const secDef = CV_SECTIONS.find((s) => s.key === editingSectionKey);
        const nextHtml = editableLinesToQuillHtml(sectionEditText, {
            autoBoldHeadings: Boolean(secDef?.supportsHeadings),
        });
        const next = { ...cvDraft, [editingSectionKey]: nextHtml };
        setEditingSectionKey(null);
        await persistCvDraft(next, `Updated ${secDef?.label || 'section'}.`);
    };

    const handleMoveSectionContent = async (fromKey, toKey) => {
        if (!fromKey || !toKey || fromKey === toKey) return;
        const sourceHtml = cvDraft[fromKey] || '';
        if (!hasSectionText(sourceHtml)) return;
        const targetHtml = cvDraft[toKey] || '';
        const mergedTarget = hasSectionText(targetHtml) ? `${targetHtml}${sourceHtml}` : sourceHtml;
        const next = {
            ...cvDraft,
            [fromKey]: '',
            [toKey]: mergedTarget,
        };
        setEditingSectionKey(null);
        setActiveSectionKey(toKey);
        setMoveTargetKey('');
        const fromLabel = CV_SECTIONS.find((s) => s.key === fromKey)?.label || fromKey;
        const toLabel = CV_SECTIONS.find((s) => s.key === toKey)?.label || toKey;
        await persistCvDraft(next, `Moved content from ${fromLabel} to ${toLabel}.`);
    };

    const handleSavePersonal = () => {
        if (typeof onSavePersonalInfo !== 'function') return;
        let saved = 0;
        for (const f of PERSONAL_FIELDS) {
            const val = String(personalDraft[f.key] || '').trim();
            const currentVal = String(
                f.key === 'github' ? (profile?.github || profile?.website || '') : (profile?.[f.key] || '')
            ).trim();
            if (val && val !== currentVal) {
                onSavePersonalInfo(f.key, val);
                saved += 1;
            }
        }
        setStatusMessage(
            saved > 0
                ? `Saved ${saved} personal info field${saved === 1 ? '' : 's'}.`
                : 'Personal info is up to date.'
        );
    };

    const activeSection = CV_SECTIONS.find((s) => s.key === activeSectionKey) || CV_SECTIONS[0];
    const activeSectionHtml = cvDraft[activeSection.key] || '';
    const activeSectionPreview = htmlToEditableLines(activeSectionHtml);

    return (
        <div
            className="cv-import-review"
            data-testid="cv-import-review"
            style={{
                display: 'flex',
                flexDirection: 'column',
                gap: '10px',
                border: inline ? '1px solid rgba(15, 110, 86, 0.25)' : 'none',
                borderRadius: inline ? '10px' : 0,
                padding: inline ? '12px' : 0,
                backgroundColor: inline ? 'rgba(15, 110, 86, 0.03)' : 'transparent',
            }}
        >
            {/* Header Summary */}
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                <div style={{ fontSize: '13px', fontWeight: 600, color: '#0f6e56' }}>
                    ✓ Imported <strong>{importedVersion?.name || 'CV'}</strong> · {populatedCount}/{CV_SECTIONS.length} sections detected
                </div>
                <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap' }}>
                    {canAutoFormat && (
                        <button
                            type="button"
                            className="btn btn-sm"
                            onClick={handleAutoFormatHeadings}
                            disabled={isSaving}
                            style={{ display: 'inline-flex', alignItems: 'center', gap: '4px', fontSize: '11.5px' }}
                            title="Auto-bold job, project, and education headings so all 6 CV Designs render cleanly"
                        >
                            <SparklesIcon size={12} /> Auto-Format Headings
                        </button>
                    )}
                    {onReupload && (
                        <button
                            type="button"
                            className="btn btn-sm"
                            onClick={onReupload}
                            disabled={isSaving}
                            style={{ fontSize: '11.5px' }}
                        >
                            Replace File
                        </button>
                    )}
                </div>
            </div>

            {statusMessage && (
                <div
                    role="status"
                    style={{
                        fontSize: '12px',
                        padding: '6px 10px',
                        borderRadius: '6px',
                        backgroundColor: '#ecfdf5',
                        color: '#0f6e56',
                        border: '1px solid #a7f3d0',
                    }}
                >
                    {statusMessage}
                </div>
            )}

            {artifactSections.length > 0 && (
                <div
                    role="alert"
                    style={{
                        display: 'flex',
                        alignItems: 'flex-start',
                        gap: '6px',
                        fontSize: '12px',
                        padding: '7px 10px',
                        borderRadius: '6px',
                        backgroundColor: '#fffbeb',
                        color: '#92400e',
                        border: '1px solid #fde68a',
                    }}
                >
                    <AlertTriangleIcon size={14} style={{ flexShrink: 0, marginTop: '1px' }} />
                    <span>
                        Some characters in <strong>{artifactSections.map((s) => s.label).join(', ')}</strong> look garbled (common with custom PDF fonts or mixed RTL text). Click that section below and press <strong>Quick Edit</strong> to clean it up.
                    </span>
                </div>
            )}

            {/* Personal Info Verification & Inline Fill */}
            <div style={{ border: '1px solid var(--border)', borderRadius: '8px', padding: '8px 10px', backgroundColor: 'var(--bg)' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                    <div style={{ fontSize: '12px', fontWeight: 600 }}>
                        Personal Info ({detectedPersonalCount}/{PERSONAL_FIELDS.length} filled)
                        {detectedPersonalCount < 2 && (
                            <span style={{ color: '#b45309', fontWeight: 500, marginLeft: '6px' }}>
                                — some contact details weren&apos;t detected
                            </span>
                        )}
                    </div>
                    <button
                        type="button"
                        className="onb-text-btn"
                        style={{ fontSize: '11.5px', padding: 0 }}
                        onClick={() => setPersonalExpanded((v) => !v)}
                    >
                        {personalExpanded ? 'Hide fields ▴' : 'Verify / Edit ▾'}
                    </button>
                </div>

                {!personalExpanded && (
                    <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap', marginTop: '6px' }}>
                        {PERSONAL_FIELDS.map((f) => {
                            const val = String(personalDraft[f.key] || '').trim();
                            return (
                                <span
                                    key={f.key}
                                    style={{
                                        fontSize: '11px',
                                        padding: '2px 7px',
                                        borderRadius: '999px',
                                        backgroundColor: val ? '#ecfdf5' : '#f1f5f9',
                                        color: val ? '#0f6e56' : '#64748b',
                                        border: `1px solid ${val ? '#a7f3d0' : '#e2e8f0'}`,
                                    }}
                                >
                                    {val ? `✓ ${f.label}` : `○ ${f.label}`}
                                </span>
                            );
                        })}
                    </div>
                )}

                {personalExpanded && (
                    <div style={{ display: 'flex', flexDirection: 'column', gap: '8px', marginTop: '8px' }}>
                        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(170px, 1fr))', gap: '6px' }}>
                            {PERSONAL_FIELDS.map((f) => (
                                <div key={f.key} style={{ display: 'flex', flexDirection: 'column', gap: '2px' }}>
                                    <label style={{ fontSize: '11px', color: 'var(--t2)', fontWeight: 600 }}>{f.label}</label>
                                    <input
                                        type="text"
                                        className="field-input"
                                        style={{ padding: '5px 8px', fontSize: '12px' }}
                                        placeholder={f.placeholder}
                                        value={personalDraft[f.key] || ''}
                                        onChange={(e) =>
                                            setPersonalDraft((prev) => ({ ...prev, [f.key]: e.target.value }))
                                        }
                                    />
                                </div>
                            ))}
                        </div>
                        <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
                            <button
                                type="button"
                                className="btn btn-sm btn-primary"
                                onClick={handleSavePersonal}
                                disabled={isSaving}
                            >
                                Save Personal Info
                            </button>
                        </div>
                    </div>
                )}
            </div>

            {/* Detected Sections Tabs & Quick Preview / Edit */}
            <div style={{ border: '1px solid var(--border)', borderRadius: '8px', padding: '8px 10px', backgroundColor: 'var(--bg)' }}>
                <div style={{ fontSize: '12px', fontWeight: 600, marginBottom: '6px' }}>
                    Detected Sections — click any section to inspect or fix:
                </div>

                <div style={{ display: 'flex', gap: '5px', flexWrap: 'wrap', marginBottom: '8px' }}>
                    {CV_SECTIONS.map((sec) => {
                        const populated = hasSectionText(cvDraft[sec.key]);
                        const count = countSectionItems(cvDraft[sec.key]);
                        const isActive = activeSection.key === sec.key;
                        const hasWarn = hasEncodingArtifact(cvDraft[sec.key]);
                        return (
                            <button
                                key={sec.key}
                                type="button"
                                onClick={() => {
                                    setActiveSectionKey(sec.key);
                                    setEditingSectionKey(null);
                                }}
                                style={{
                                    fontSize: '11.5px',
                                    padding: '4px 9px',
                                    borderRadius: '999px',
                                    cursor: 'pointer',
                                    border: isActive ? '1.5px solid #0f6e56' : '1px solid var(--border)',
                                    backgroundColor: isActive
                                        ? 'rgba(15, 110, 86, 0.1)'
                                        : populated
                                            ? '#f8fafc'
                                            : 'transparent',
                                    color: populated ? 'var(--t1)' : 'var(--t3)',
                                    fontWeight: isActive ? 700 : 500,
                                }}
                            >
                                {hasWarn ? '⚠ ' : populated ? '✓ ' : '○ '}
                                {sec.label}
                                {populated ? ` (${count})` : ''}
                            </button>
                        );
                    })}
                </div>

                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px', marginBottom: '6px', flexWrap: 'wrap' }}>
                    <strong style={{ fontSize: '12.5px' }}>{activeSection.label}</strong>
                    <div style={{ display: 'flex', gap: '6px', alignItems: 'center', flexWrap: 'wrap' }}>
                        {hasSectionText(activeSectionHtml) && editingSectionKey !== activeSection.key && (
                            <>
                                <select
                                    aria-label={`Move ${activeSection.label} content to another section`}
                                    className="field-input"
                                    style={{ width: 'auto', padding: '2px 6px', fontSize: '11.5px', height: 'auto' }}
                                    value={moveTargetKey}
                                    onChange={(e) => {
                                        const target = e.target.value;
                                        if (target) handleMoveSectionContent(activeSection.key, target);
                                    }}
                                    disabled={isSaving}
                                >
                                    <option value="">Move to section…</option>
                                    {CV_SECTIONS.filter((s) => s.key !== activeSection.key).map((s) => (
                                        <option key={s.key} value={s.key}>
                                            Move to {s.label}
                                        </option>
                                    ))}
                                </select>
                                <button
                                    type="button"
                                    className="btn btn-sm"
                                    style={{ fontSize: '11.5px', padding: '2px 8px' }}
                                    onClick={() => handleStartEditSection(activeSection.key)}
                                >
                                    Quick Edit
                                </button>
                            </>
                        )}
                        {!hasSectionText(activeSectionHtml) && editingSectionKey !== activeSection.key && (
                            <button
                                type="button"
                                className="btn btn-sm"
                                style={{ fontSize: '11.5px', padding: '2px 8px' }}
                                onClick={() => handleStartEditSection(activeSection.key)}
                            >
                                + Add Content
                            </button>
                        )}
                    </div>
                </div>

                {editingSectionKey === activeSection.key ? (
                    <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
                        <textarea
                            className="textarea"
                            rows={inline ? 5 : 8}
                            value={sectionEditText}
                            onChange={(e) => setSectionEditText(e.target.value)}
                            placeholder={`Enter ${activeSection.label} lines (prefix bullets with "• " or "- ")…`}
                            style={{ fontSize: '12px', lineHeight: 1.45, fontFamily: 'inherit' }}
                        />
                        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '6px' }}>
                            <button
                                type="button"
                                className="btn btn-sm"
                                onClick={() => setEditingSectionKey(null)}
                                disabled={isSaving}
                            >
                                Cancel
                            </button>
                            <button
                                type="button"
                                className="btn btn-sm btn-primary"
                                onClick={handleSaveSectionEdit}
                                disabled={isSaving}
                            >
                                {isSaving ? 'Saving…' : 'Save Section'}
                            </button>
                        </div>
                    </div>
                ) : hasSectionText(activeSectionHtml) ? (
                    <pre
                        style={{
                            margin: 0,
                            whiteSpace: 'pre-wrap',
                            wordBreak: 'break-word',
                            fontFamily: 'inherit',
                            fontSize: '12px',
                            lineHeight: 1.45,
                            color: 'var(--t2)',
                            maxHeight: inline ? '130px' : '220px',
                            overflowY: 'auto',
                            padding: '8px',
                            borderRadius: '6px',
                            backgroundColor: '#f8fafc',
                            border: '1px solid var(--border2, #eee)',
                        }}
                    >
                        {activeSectionPreview}
                    </pre>
                ) : (
                    <div style={{ fontSize: '12px', color: 'var(--t3)', fontStyle: 'italic', padding: '6px 0' }}>
                        No content was detected under {activeSection.label}. You can add it now or later in CV Editor.
                    </div>
                )}
            </div>

            {!inline && onDone && (
                <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '8px', marginTop: '4px' }}>
                    <button
                        type="button"
                        className="btn btn-primary btn-sm"
                        onClick={() => {
                            handleSavePersonal();
                            onDone();
                        }}
                        disabled={isSaving}
                    >
                        Done — Open in CV Editor
                    </button>
                </div>
            )}
        </div>
    );
};

const CvImportReview = ({
    importedVersion,
    profile = {},
    onSavePersonalInfo,
    onUpdateCvData,
    onReupload,
    onClose,
    inline = false,
}) => {
    if (!importedVersion) return null;

    if (inline) {
        return (
            <CvImportReviewBody
                key={importedVersion.id || importedVersion.name}
                importedVersion={importedVersion}
                profile={profile}
                onSavePersonalInfo={onSavePersonalInfo}
                onUpdateCvData={onUpdateCvData}
                onReupload={onReupload}
                inline
            />
        );
    }

    return (
        <ModalPortal>
            <div
                className="modal-overlay"
                style={{ zIndex: 1250 }}
                onClick={onClose}
            >
                <div
                    className="modal"
                    style={{ maxWidth: '680px', width: '94%' }}
                    onClick={(e) => e.stopPropagation()}
                    role="dialog"
                    aria-modal="true"
                    aria-label="Review Imported CV"
                    data-testid="cv-import-review-modal"
                >
                    <div className="modal-header">
                        <div>
                            <h2 style={{ margin: 0 }}>Review Imported CV</h2>
                            <div style={{ fontSize: '12px', color: 'var(--t2)', marginTop: '2px' }}>
                                Validate detected sections and contact details, or quick-fix anything before editing.
                            </div>
                        </div>
                        <button
                            type="button"
                            className="modal-close"
                            onClick={onClose}
                            aria-label="Close imported CV review"
                        >
                            ✕
                        </button>
                    </div>
                    <div className="modal-body" style={{ maxHeight: '72vh', overflowY: 'auto' }}>
                        <CvImportReviewBody
                            key={importedVersion.id || importedVersion.name}
                            importedVersion={importedVersion}
                            profile={profile}
                            onSavePersonalInfo={onSavePersonalInfo}
                            onUpdateCvData={onUpdateCvData}
                            onReupload={onReupload}
                            onDone={onClose}
                            inline={false}
                        />
                    </div>
                </div>
            </div>
        </ModalPortal>
    );
};

export default CvImportReview;
