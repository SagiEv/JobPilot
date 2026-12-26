import React from 'react';
import { TargetIcon, RefreshIcon } from './Icons';
import InlineSpinner from './InlineSpinner';

const RoleFitAnalysis = ({ app, onReanalyze, isReanalyzing = false, hasJobDescription = Boolean(app?.INFO?.trim()) }) => {
    const hasScore = app.fit_score_deterministic != null;

    if (!hasScore) {
        if (!onReanalyze || !hasJobDescription) {
            return null;
        }
        return (
            <div className="adp-notes-card" style={{ margin: 0 }}>
                <div className="adp-notes-header" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                        <span className="adp-notes-icon"><TargetIcon size={16} /></span>
                        <h2 className="adp-notes-title">Role Fit Analysis</h2>
                    </div>
                    <button
                        type="button"
                        className="btn btn-sm btn-primary"
                        style={{ padding: '4px 10px', fontSize: '0.8rem', display: 'inline-flex', alignItems: 'center', gap: '5px' }}
                        onClick={() => onReanalyze(app.id)}
                        disabled={isReanalyzing}
                    >
                        {isReanalyzing ? (
                            <>
                                <InlineSpinner size="xs" tone="inherit" label="Analyzing Role-Fit" />
                                <span>Analyzing…</span>
                            </>
                        ) : (
                            <>
                                <RefreshIcon size={12} />
                                <span>Run Role-Fit</span>
                            </>
                        )}
                    </button>
                </div>
                <div className="adp-notes-body">
                    <p style={{ margin: 0, fontSize: '13px', color: 'var(--text-muted)' }}>
                        This application hasn&apos;t been scored yet. Run Role-Fit analysis against your current Candidate Data &amp; Active CV.
                    </p>
                </div>
            </div>
        );
    }

    const aiData = app.fit_analysis_ai;
    const score = aiData?.ai_score ?? app.fit_score_deterministic;
    const isGoodFit = score >= 80;
    const isPartialFit = score >= 50 && score < 80;

    let badgeClass = 'badge-danger';
    let label = 'Poor Fit';
    if (isGoodFit) {
        badgeClass = 'badge-success';
        label = 'Good Fit';
    } else if (isPartialFit) {
        badgeClass = 'badge-warning';
        label = 'Partial Fit';
    }

    return (
        <div className="adp-notes-card" style={{ margin: 0 }}>
            <div className="adp-notes-header" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                    <span className="adp-notes-icon"><TargetIcon size={16} /></span>
                    <h2 className="adp-notes-title">Role Fit Analysis</h2>
                </div>
                <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                    <div style={{ fontSize: '1.2rem', fontWeight: 'bold' }}>{score}%</div>
                    <span className={`badge ${badgeClass}`}>{label}</span>
                    {onReanalyze && hasJobDescription && (
                        <button
                            type="button"
                            className="btn btn-sm"
                            style={{ padding: '4px 9px', fontSize: '0.78rem', display: 'inline-flex', alignItems: 'center', gap: '5px' }}
                            onClick={() => onReanalyze(app.id)}
                            disabled={isReanalyzing}
                            title="Re-run Role-Fit analysis using your latest CV, skills, and experience"
                            aria-label="Re-run Role-Fit analysis"
                        >
                            {isReanalyzing ? (
                                <>
                                    <InlineSpinner size="xs" tone="inherit" label="Analyzing Role-Fit" />
                                    <span>Analyzing…</span>
                                </>
                            ) : (
                                <>
                                    <RefreshIcon size={12} />
                                    <span>Re-analyze</span>
                                </>
                            )}
                        </button>
                    )}
                </div>
            </div>
            <div className="adp-notes-body">
                {aiData?.short_summary ? (
                    <div style={{ fontSize: '13px', color: 'var(--text-main)', lineHeight: '1.5' }}>
                        <p style={{ marginBottom: '12px' }}>{aiData.short_summary}</p>
                        {aiData.percentage_matches && Object.keys(aiData.percentage_matches).length > 0 && (
                            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(150px, 1fr))', gap: '10px', marginTop: '12px', borderTop: '1px solid var(--border-color)', paddingTop: '12px' }}>
                                {Object.entries(aiData.percentage_matches).map(([key, value]) => (
                                    <div key={key} style={{ display: 'flex', flexDirection: 'column' }}>
                                        <span style={{ fontSize: '11px', color: 'var(--text-muted)', textTransform: 'uppercase' }}>{key}</span>
                                        <span style={{ fontSize: '14px', fontWeight: 'bold' }}>{value}</span>
                                    </div>
                                ))}
                            </div>
                        )}
                    </div>
                ) : (
                    <div style={{ fontSize: '13px', color: 'var(--text-muted)', lineHeight: '1.5' }}>
                        <p style={{ marginBottom: '6px' }}>
                            <strong style={{ color: 'var(--text-main)' }}>Profile Match Estimate</strong> — Calculated from your profile&apos;s skills and years of experience.
                        </p>
                        <p style={{ margin: 0 }}>
                            Add an <strong>AI API key</strong> in <strong>Settings</strong> for a deeper AI breakdown.
                        </p>
                    </div>
                )}
            </div>
        </div>
    );
};

export default RoleFitAnalysis;
