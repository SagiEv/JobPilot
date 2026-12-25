import React, { useState } from 'react';
import ModalPortal from './ModalPortal';
import { AlertTriangleIcon } from './Icons';

const CsvImportConflictModal = ({
    pendingConflict,
    isImporting = false,
    onResolve,
}) => {
    const [showIdenticalList, setShowIdenticalList] = useState(false);
    const [showNewList, setShowNewList] = useState(false);

    if (!pendingConflict || !pendingConflict.analysis) return null;

    const { filename, analysis } = pendingConflict;
    const {
        total,
        identical = [],
        conflicting = [],
        uniqueNew = [],
        matchedCount = 0,
        overlapRatio = 0,
    } = analysis;

    const isMostlyIdentical = identical.length === total && total > 0;
    const isHighOverlap = overlapRatio >= 0.6;

    const headline = isMostlyIdentical
        ? `This file looks identical to your existing applications (${identical.length} of ${total} rows already exist).`
        : isHighOverlap
            ? `${matchedCount} of ${total} rows in this file already match existing applications.`
            : `Found ${matchedCount} existing match${matchedCount === 1 ? '' : 'es'} in this spreadsheet.`;

    return (
        <ModalPortal>
            <div
                className="modal-overlay"
                style={{ zIndex: 1300 }}
                onClick={() => !isImporting && onResolve?.('abort')}
            >
                <div
                    className="modal csv-conflict-modal"
                    style={{ maxWidth: '640px', width: '94%' }}
                    onClick={(e) => e.stopPropagation()}
                    role="dialog"
                    aria-modal="true"
                    aria-labelledby="csv-conflict-title"
                    data-testid="csv-import-conflict-modal"
                >
                    <div className="modal-header">
                        <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                            <AlertTriangleIcon size={18} style={{ color: '#d97706', flexShrink: 0 }} />
                            <div>
                                <h2 id="csv-conflict-title" style={{ margin: 0 }}>Duplicate / Similar Data Detected</h2>
                                {filename && (
                                    <div style={{ fontSize: '12px', color: 'var(--t2)', marginTop: '2px' }}>
                                        {filename} · {total} {total === 1 ? 'row' : 'rows'}
                                    </div>
                                )}
                            </div>
                        </div>
                        <button
                            type="button"
                            className="modal-close"
                            onClick={() => onResolve?.('abort')}
                            disabled={isImporting}
                            aria-label="Close duplicate conflict modal"
                        >
                            ✕
                        </button>
                    </div>

                    <div className="modal-body" style={{ display: 'flex', flexDirection: 'column', gap: '12px', maxHeight: '62vh', overflowY: 'auto' }}>
                        <div
                            style={{
                                padding: '10px 12px',
                                borderRadius: '8px',
                                backgroundColor: '#fffbeb',
                                border: '1px solid #fde68a',
                                color: '#92400e',
                                fontSize: '13px',
                                lineHeight: 1.45,
                            }}
                        >
                            <strong>{headline}</strong>
                            <div style={{ marginTop: '4px', fontSize: '12px' }}>
                                Choose how to handle matching rows below. Dates are compared by calendar day (ignoring exact hours).
                                {conflicting.length > 0 && ' Overwrite merges only non-empty changed columns — your existing JDs, notes, and timestamps on unchanged dates are preserved.'}
                            </div>
                        </div>

                        {/* Breakdown Summary Chips */}
                        <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
                            <span
                                data-testid="csv-conflict-identical-count"
                                style={{
                                    fontSize: '12px',
                                    fontWeight: 600,
                                    padding: '4px 10px',
                                    borderRadius: '999px',
                                    backgroundColor: '#f1f5f9',
                                    color: '#475569',
                                }}
                            >
                                {identical.length} Identical
                            </span>
                            <span
                                data-testid="csv-conflict-changed-count"
                                style={{
                                    fontSize: '12px',
                                    fontWeight: 600,
                                    padding: '4px 10px',
                                    borderRadius: '999px',
                                    backgroundColor: conflicting.length > 0 ? '#fef3c7' : '#f1f5f9',
                                    color: conflicting.length > 0 ? '#92400e' : '#64748b',
                                }}
                            >
                                {conflicting.length} With Differences
                            </span>
                            <span
                                data-testid="csv-conflict-new-count"
                                style={{
                                    fontSize: '12px',
                                    fontWeight: 600,
                                    padding: '4px 10px',
                                    borderRadius: '999px',
                                    backgroundColor: uniqueNew.length > 0 ? '#ecfdf5' : '#f1f5f9',
                                    color: uniqueNew.length > 0 ? '#0f6e56' : '#64748b',
                                }}
                            >
                                {uniqueNew.length} Brand New
                            </span>
                        </div>

                        {/* Changed / Conflicting Rows Diff Preview */}
                        {conflicting.length > 0 && (
                            <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
                                <div style={{ fontSize: '12px', fontWeight: 700, color: 'var(--t1)' }}>
                                    Rows with Differences ({conflicting.length})
                                </div>
                                <div style={{ display: 'flex', flexDirection: 'column', gap: '6px', maxHeight: '220px', overflowY: 'auto' }}>
                                    {conflicting.slice(0, 25).map(({ rowIndex, row, diffs }) => (
                                        <div
                                            key={`diff-${rowIndex}`}
                                            style={{
                                                padding: '8px 10px',
                                                border: '1px solid var(--border)',
                                                borderRadius: '6px',
                                                backgroundColor: 'var(--bg)',
                                                fontSize: '12.5px',
                                            }}
                                        >
                                            <div style={{ fontWeight: 600, marginBottom: '4px' }}>
                                                {row.COMPANY || 'Unknown'}{row.ROLE_ID ? ` — ${row.ROLE_ID}` : ''}
                                            </div>
                                            <div style={{ display: 'flex', flexDirection: 'column', gap: '3px' }}>
                                                {diffs.map((d) => (
                                                    <div key={d.field} style={{ fontSize: '12px', color: 'var(--t2)' }}>
                                                        <strong>{d.label}:</strong>{' '}
                                                        <span style={{ textDecoration: 'line-through', opacity: 0.75 }}>{d.currentValue}</span>
                                                        {' → '}
                                                        <span style={{ color: '#0f6e56', fontWeight: 600 }}>{d.incomingValue}</span>
                                                    </div>
                                                ))}
                                            </div>
                                        </div>
                                    ))}
                                    {conflicting.length > 25 && (
                                        <div style={{ fontSize: '12px', color: 'var(--t2)', fontStyle: 'italic' }}>
                                            …and {conflicting.length - 25} more rows with differences.
                                        </div>
                                    )}
                                </div>
                            </div>
                        )}

                        {/* Collapsible Identical Rows */}
                        {identical.length > 0 && (
                            <div style={{ border: '1px solid var(--border)', borderRadius: '6px', padding: '8px 10px' }}>
                                <button
                                    type="button"
                                    className="onb-text-btn"
                                    style={{ fontWeight: 600, fontSize: '12px', padding: 0 }}
                                    onClick={() => setShowIdenticalList((v) => !v)}
                                >
                                    {showIdenticalList ? '▾' : '▸'} {identical.length} identical row{identical.length === 1 ? '' : 's'} already in your tracker
                                </button>
                                {showIdenticalList && (
                                    <ul style={{ margin: '6px 0 0', paddingLeft: '18px', fontSize: '12px', color: 'var(--t2)', maxHeight: '140px', overflowY: 'auto' }}>
                                        {identical.slice(0, 30).map(({ rowIndex, row }) => (
                                            <li key={`id-${rowIndex}`}>
                                                <strong>{row.COMPANY}</strong> — {row.ROLE_ID} ({row.STATUS || 'Applied'})
                                            </li>
                                        ))}
                                        {identical.length > 30 && <li>…and {identical.length - 30} more</li>}
                                    </ul>
                                )}
                            </div>
                        )}

                        {/* Collapsible New Rows */}
                        {uniqueNew.length > 0 && (
                            <div style={{ border: '1px solid var(--border)', borderRadius: '6px', padding: '8px 10px' }}>
                                <button
                                    type="button"
                                    className="onb-text-btn"
                                    style={{ fontWeight: 600, fontSize: '12px', padding: 0, color: '#0f6e56' }}
                                    onClick={() => setShowNewList((v) => !v)}
                                >
                                    {showNewList ? '▾' : '▸'} {uniqueNew.length} brand-new row{uniqueNew.length === 1 ? '' : 's'} ready to add
                                </button>
                                {showNewList && (
                                    <ul style={{ margin: '6px 0 0', paddingLeft: '18px', fontSize: '12px', color: 'var(--t2)', maxHeight: '140px', overflowY: 'auto' }}>
                                        {uniqueNew.slice(0, 30).map(({ rowIndex, row }) => (
                                            <li key={`new-${rowIndex}`}>
                                                <strong>{row.COMPANY}</strong> — {row.ROLE_ID} ({row.STATUS || 'Applied'})
                                            </li>
                                        ))}
                                        {uniqueNew.length > 30 && <li>…and {uniqueNew.length - 30} more</li>}
                                    </ul>
                                )}
                            </div>
                        )}
                    </div>

                    <div className="modal-footer" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                        <button
                            type="button"
                            className="btn"
                            onClick={() => onResolve?.('abort')}
                            disabled={isImporting}
                        >
                            Abort Import
                        </button>

                        <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
                            <button
                                type="button"
                                className="btn btn-sm"
                                onClick={() => onResolve?.('add_all')}
                                disabled={isImporting}
                                title="Insert every row from the file as a new entry (keeps duplicates)"
                            >
                                Add All ({total})
                            </button>

                            {uniqueNew.length > 0 && (
                                <button
                                    type="button"
                                    className={`btn btn-sm${conflicting.length === 0 ? ' btn-primary' : ''}`}
                                    onClick={() => onResolve?.('skip_duplicates')}
                                    disabled={isImporting}
                                    title="Skip all existing matches and only insert brand-new rows"
                                >
                                    {isImporting ? 'Importing…' : `Skip Duplicates & Add New (${uniqueNew.length})`}
                                </button>
                            )}

                            {conflicting.length > 0 && (
                                <button
                                    type="button"
                                    className="btn btn-sm btn-primary"
                                    onClick={() => onResolve?.('overwrite')}
                                    disabled={isImporting}
                                    title="Update matching rows with non-empty changed fields from the file and insert new rows"
                                >
                                    {isImporting
                                        ? 'Updating…'
                                        : uniqueNew.length > 0
                                            ? `Overwrite (${conflicting.length}) & Add New (${uniqueNew.length})`
                                            : `Overwrite Matching (${conflicting.length})`}
                                </button>
                            )}
                        </div>
                    </div>
                </div>
            </div>
        </ModalPortal>
    );
};

export default CsvImportConflictModal;
