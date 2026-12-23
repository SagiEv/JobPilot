import React from 'react';
import ExperienceEditor from '../ExperienceEditor';
import InlineSpinner from '../InlineSpinner';

const CareerGoalsSection = ({ profile, loading, error, onProfileChange }) => {
    if (error) {
        return (
            <div style={{ display: 'flex', justifyContent: 'center', alignItems: 'center', minHeight: '220px' }}>
                <div style={{ textAlign: 'center', color: '#ff6b6b' }}>
                    <div style={{ fontSize: '2rem', marginBottom: '12px' }}>⚠️</div>
                    <p>{error}</p>
                </div>
            </div>
        );
    }

    return (
        <div className="card candidate-section-card">
            <div className="card-title">Career &amp; Goals</div>
            {loading ? (
                <div className="section-inline-loader">
                    <InlineSpinner size="md" label="Loading career and goals" />
                    <span>Loading career &amp; goals…</span>
                </div>
            ) : (
                <>
                    <div className="field-group">
                        <div className="field-label">Target Roles</div>
                        <input
                            className="field-input"
                            value={profile.roles || ''}
                            placeholder="e.g. Senior Backend Engineer, Staff Software Engineer"
                            onChange={(e) => onProfileChange('roles', e.target.value)}
                        />
                    </div>

                    <div className="career-positions-grid">
                        <div className="career-position-panel">
                            <ExperienceEditor
                                experiences={profile.experiences || []}
                                onChange={(newExps) => onProfileChange('experiences', newExps)}
                                status="current"
                            />
                        </div>

                        <div className="career-position-panel">
                            <ExperienceEditor
                                experiences={profile.experiences || []}
                                onChange={(newExps) => onProfileChange('experiences', newExps)}
                                status="previous"
                            />
                        </div>
                    </div>
                </>
            )}
        </div>
    );
};

export default CareerGoalsSection;
