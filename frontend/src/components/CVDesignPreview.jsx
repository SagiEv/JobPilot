import React, { useState, useEffect } from 'react';

export const CV_THEMES = [
    { id: 'claude', name: 'Claude', desc: 'Clean & minimal', accent: '#6c8ebf' },
    { id: 'stackoverflow', name: 'Stack Overflow', desc: 'Dev community style', accent: '#f48024' },
    { id: 'developer-mono', name: 'Developer Mono', desc: 'Monospace & sharp', accent: '#00b4d8' },
    { id: 'data-driven', name: 'Data Driven', desc: 'Bold & analytical', accent: '#0ea5e9' },
    { id: 'architects-portfolio', name: 'Architects Portfolio', desc: 'Structured & elegant', accent: '#2d6a4f' },
    { id: 'sales-hunter', name: 'Sales Hunter', desc: 'Bold & persuasive', accent: '#16a34a' },
];

const CVDesignPreview = ({
    selectedTheme = 'claude',
    onSelectTheme,
    fetchPreviewHtml,
    onError,
    refreshKey = 0,
}) => {
    const requestKey = `${selectedTheme}:${refreshKey}`;
    const [cache, setCache] = useState({
        fetcher: fetchPreviewHtml,
        refreshKey,
        entries: {},
        lastHtml: '',
    });

    // Reset cache cleanly when fetcher or refreshKey changes
    const activeEntries =
        cache.fetcher === fetchPreviewHtml && cache.refreshKey === refreshKey
            ? cache.entries
            : {};

    const hasCached = Object.prototype.hasOwnProperty.call(activeEntries, requestKey);
    const isLoading = !hasCached;
    const previewHtml = hasCached ? activeEntries[requestKey] : cache.lastHtml;

    useEffect(() => {
        if (hasCached) return undefined;
        let cancelled = false;
        Promise.resolve()
            .then(() => fetchPreviewHtml(selectedTheme))
            .then((html) => {
                const resolved = html || '';
                if (!cancelled) {
                    setCache((prev) => {
                        const baseEntries =
                            prev.fetcher === fetchPreviewHtml && prev.refreshKey === refreshKey
                                ? prev.entries
                                : {};
                        return {
                            fetcher: fetchPreviewHtml,
                            refreshKey,
                            entries: { ...baseEntries, [requestKey]: resolved },
                            lastHtml: resolved,
                        };
                    });
                }
            })
            .catch((err) => {
                if (!cancelled) {
                    setCache((prev) => {
                        const baseEntries =
                            prev.fetcher === fetchPreviewHtml && prev.refreshKey === refreshKey
                                ? prev.entries
                                : {};
                        return {
                            fetcher: fetchPreviewHtml,
                            refreshKey,
                            entries: { ...baseEntries, [requestKey]: prev.lastHtml },
                            lastHtml: prev.lastHtml,
                        };
                    });
                    if (onError) onError(err);
                }
            });
        return () => {
            cancelled = true;
        };
    }, [selectedTheme, requestKey, refreshKey, hasCached, fetchPreviewHtml, onError]);

    return (
        <div style={{ display: 'flex', flexDirection: 'column', flex: 1, minHeight: 0 }}>
            <div
                style={{
                    display: 'flex',
                    gap: '8px',
                    overflowX: 'auto',
                    paddingBottom: '10px',
                    marginBottom: '10px',
                    scrollbarWidth: 'thin',
                    flexShrink: 0,
                }}
            >
                {CV_THEMES.map((t) => {
                    const isActive = t.id === selectedTheme;
                    return (
                        <button
                            key={t.id}
                            type="button"
                            onClick={() => onSelectTheme(t.id)}
                            disabled={isLoading}
                            style={{
                                display: 'flex',
                                flexDirection: 'column',
                                alignItems: 'flex-start',
                                gap: '4px',
                                padding: '8px 12px',
                                borderRadius: '8px',
                                border: isActive ? `2px solid ${t.accent}` : '2px solid transparent',
                                background: isActive ? `${t.accent}18` : 'var(--card-bg, rgba(255,255,255,0.04))',
                                cursor: isLoading ? 'not-allowed' : 'pointer',
                                opacity: isLoading ? 0.6 : 1,
                                minWidth: '120px',
                                flexShrink: 0,
                                transition: 'border-color 0.15s, background 0.15s',
                            }}
                        >
                            <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                                <span
                                    style={{
                                        width: '10px',
                                        height: '10px',
                                        borderRadius: '50%',
                                        background: t.accent,
                                        flexShrink: 0,
                                    }}
                                />
                                <span
                                    style={{
                                        fontSize: '12px',
                                        fontWeight: isActive ? 700 : 500,
                                        color: isActive ? t.accent : 'var(--t1)',
                                        whiteSpace: 'nowrap',
                                    }}
                                >
                                    {t.name}
                                </span>
                            </div>
                            <span
                                style={{
                                    fontSize: '10px',
                                    color: 'var(--t2, #888)',
                                    whiteSpace: 'nowrap',
                                }}
                            >
                                {t.desc}
                            </span>
                        </button>
                    );
                })}
            </div>

            <div style={{ flex: 1, minHeight: 0, backgroundColor: '#fff', borderRadius: '6px', overflow: 'hidden', border: '1px solid var(--border)' }}>
                {isLoading ? (
                    <div style={{ display: 'flex', justifyContent: 'center', alignItems: 'center', height: '100%', color: '#555' }}>
                        <span>Loading preview...</span>
                    </div>
                ) : (
                    <iframe
                        srcDoc={previewHtml}
                        style={{ width: '100%', height: '100%', border: 'none' }}
                        title="CV Preview"
                    />
                )}
            </div>
        </div>
    );
};

export default CVDesignPreview;
