import React, { useState, useMemo } from 'react';
import {
    MANDATORY_APP_FIELDS,
    OPTIONAL_APP_FIELDS,
    getColumnSamples,
    validateColumnMapping,
    applyColumnMappingToRows,
} from '../utils/csvApplicationMapper';
import { DEFAULT_TIMEZONE, getDateFormatForTimezone } from '../utils/helpers';

const CsvColumnMappingModal = ({
    pendingImport,
    timezone = DEFAULT_TIMEZONE,
    isImporting = false,
    onCancel,
    onConfirm,
}) => {
    const [prevImport, setPrevImport] = useState(pendingImport);
    const [mapping, setMapping] = useState(() => pendingImport?.autoMapping || {});

    if (pendingImport !== prevImport) {
        setPrevImport(pendingImport);
        setMapping(pendingImport?.autoMapping || {});
    }

    const effectiveTz = pendingImport?.timezone || timezone || DEFAULT_TIMEZONE;
    const headers = useMemo(() => pendingImport?.headers || [], [pendingImport]);
    const rows = useMemo(() => pendingImport?.rows || [], [pendingImport]);

    const validation = useMemo(
        () => validateColumnMapping(rows, mapping, effectiveTz),
        [rows, mapping, effectiveTz]
    );

    const usedHeaderOwner = useMemo(() => {
        const owners = {};
        for (const [fieldKey, header] of Object.entries(mapping)) {
            if (header) owners[header] = fieldKey;
        }
        return owners;
    }, [mapping]);

    if (!pendingImport) return null;

    const handleChange = (fieldKey, headerValue) => {
        setMapping((prev) => ({
            ...prev,
            [fieldKey]: headerValue || '',
        }));
    };

    const handleSubmit = (e) => {
        e.preventDefault();
        if (!validation.isValid || isImporting) return;
        const normalizedRows = applyColumnMappingToRows(rows, mapping, effectiveTz);
        onConfirm?.(normalizedRows, mapping);
    };

    const renderFieldRow = (field) => {
        const selectedHeader = mapping[field.key] || '';
        const samples = selectedHeader ? getColumnSamples(rows, selectedHeader, 3) : [];
        const statusInfo = validation.fieldStatus[field.key];

        return (
            <div key={field.key} className="csv-map-row">
                <div className="csv-map-row__label">
                    <label htmlFor={`csv-map-${field.key}`}>
                        {field.label}
                        {field.required && <span className="csv-map-required"> *</span>}
                    </label>
                    <span className="csv-map-hint">{field.hint}</span>
                </div>

                <div className="csv-map-row__control">
                    <select
                        id={`csv-map-${field.key}`}
                        className="field-input csv-map-select"
                        value={selectedHeader}
                        onChange={(e) => handleChange(field.key, e.target.value)}
                        disabled={isImporting}
                    >
                        <option value="">
                            {field.required ? '— Select column —' : '— Skip / Not in file —'}
                        </option>
                        {headers.map((header) => {
                            const takenByOther = usedHeaderOwner[header] && usedHeaderOwner[header] !== field.key;
                            return (
                                <option key={header} value={header} disabled={Boolean(takenByOther)}>
                                    {header}{takenByOther ? ' (already mapped)' : ''}
                                </option>
                            );
                        })}
                    </select>

                    {samples.length > 0 && (
                        <div className="csv-map-samples" aria-label={`Sample values for ${field.label}`}>
                            {samples.map((s, idx) => (
                                <span key={idx} className="csv-map-sample-chip" title={s}>
                                    {s}
                                </span>
                            ))}
                        </div>
                    )}

                    {statusInfo && (
                        <div
                            className={`csv-map-status ${statusInfo.ok ? 'csv-map-status--ok' : 'csv-map-status--err'}`}
                            role={statusInfo.ok ? undefined : 'alert'}
                        >
                            {statusInfo.ok ? '✓ ' : '⚠ '}
                            {statusInfo.message}
                        </div>
                    )}
                </div>
            </div>
        );
    };

    return (
        <div className="modal-overlay" onClick={() => !isImporting && onCancel?.()}>
            <div
                className="modal csv-map-modal"
                onClick={(e) => e.stopPropagation()}
                role="dialog"
                aria-modal="true"
                aria-labelledby="csv-map-modal-title"
            >
                <div className="modal-header">
                    <div>
                        <h2 id="csv-map-modal-title">Match Spreadsheet Columns</h2>
                        <div className="csv-map-subtitle">
                            {pendingImport.filename} · {rows.length} {rows.length === 1 ? 'row' : 'rows'} · Date format: {getDateFormatForTimezone(effectiveTz)}
                        </div>
                    </div>
                    <button
                        type="button"
                        className="modal-close"
                        onClick={onCancel}
                        disabled={isImporting}
                        aria-label="Close column mapping modal"
                    >
                        ✕
                    </button>
                </div>

                <form onSubmit={handleSubmit}>
                    <div className="modal-body csv-map-body">
                        <div className="csv-map-banner">
                            Some columns couldn&apos;t be matched automatically. Map the <strong>4 required columns</strong> below — optional columns (like Stage or Referral) can be skipped if your sheet doesn&apos;t have them.
                        </div>

                        <div className="csv-map-group-title">Required Columns</div>
                        <div className="csv-map-group">
                            {MANDATORY_APP_FIELDS.map(renderFieldRow)}
                        </div>

                        <div className="csv-map-group-title">Optional Columns</div>
                        <div className="csv-map-group">
                            {OPTIONAL_APP_FIELDS.map(renderFieldRow)}
                        </div>

                        {!validation.isValid && validation.errors.length > 0 && (
                            <div className="csv-map-error-box" role="alert">
                                <strong>Fix before importing:</strong>
                                <ul>
                                    {validation.errors.map((err, idx) => (
                                        <li key={idx}>{err}</li>
                                    ))}
                                </ul>
                            </div>
                        )}
                    </div>

                    <div className="modal-footer">
                        <button type="button" className="btn" onClick={onCancel} disabled={isImporting}>
                            Cancel
                        </button>
                        <button
                            type="submit"
                            className="btn btn-primary"
                            disabled={!validation.isValid || isImporting}
                        >
                            {isImporting
                                ? 'Importing…'
                                : `Import ${rows.length} Application${rows.length === 1 ? '' : 's'}`}
                        </button>
                    </div>
                </form>
            </div>
        </div>
    );
};

export default CsvColumnMappingModal;
