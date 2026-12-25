import React, { createContext, useContext, useState, useCallback, useEffect } from 'react';

const ConfirmContext = createContext();

export const useConfirm = () => useContext(ConfirmContext);

export const ConfirmProvider = ({ children }) => {
    const [confirmState, setConfirmState] = useState({
        isOpen: false,
        message: '',
        resolve: null,
        options: {},
    });

    const confirm = useCallback((message, options = {}) => {
        return new Promise((resolve) => {
            setConfirmState({
                isOpen: true,
                message,
                resolve,
                options,
            });
        });
    }, []);

    const handleAction = useCallback((value) => {
        if (confirmState.resolve) confirmState.resolve(value);
        setConfirmState({ isOpen: false, message: '', resolve: null, options: {} });
    }, [confirmState]);

    useEffect(() => {
        if (!confirmState.isOpen) return undefined;
        const onKeyDown = (e) => {
            if (e.key === 'Escape') {
                e.preventDefault();
                handleAction(false);
            }
        };
        window.addEventListener('keydown', onKeyDown);
        return () => window.removeEventListener('keydown', onKeyDown);
    }, [confirmState.isOpen, handleAction]);

    const defaultButtons = [
        { text: 'Cancel', value: false, style: 'secondary' },
        { text: 'Confirm', value: true, style: 'primary' },
    ];

    const title = confirmState.options?.title || 'Confirm Action';
    const buttons = confirmState.options?.buttons || defaultButtons;

    const getButtonStyle = (styleVariant) => {
        if (styleVariant === 'danger') {
            return {
                padding: '8px 16px',
                border: 'none',
                background: '#dc2626',
                color: '#fff',
                borderRadius: '6px',
                cursor: 'pointer',
                fontWeight: '600',
            };
        }
        if (styleVariant === 'primary') {
            return {
                padding: '8px 16px',
                border: 'none',
                background: 'var(--accent, #1a6cf5)',
                color: '#fff',
                borderRadius: '6px',
                cursor: 'pointer',
                fontWeight: '500',
            };
        }
        return {
            padding: '8px 16px',
            border: '1px solid var(--border2, #ccc)',
            background: 'transparent',
            borderRadius: '6px',
            cursor: 'pointer',
            fontWeight: '500',
            color: 'var(--t2, #5a6073)',
        };
    };

    return (
        <ConfirmContext.Provider value={confirm}>
            {children}
            {confirmState.isOpen && (
                <div
                    onClick={(e) => {
                        if (e.target === e.currentTarget) handleAction(false);
                    }}
                    style={{
                        position: 'fixed',
                        top: 0,
                        left: 0,
                        right: 0,
                        bottom: 0,
                        backgroundColor: 'rgba(0, 0, 0, 0.5)',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        zIndex: 10000,
                        animation: 'fadeIn 0.2s ease',
                    }}
                >
                    <style>
                        {`
                        @keyframes fadeIn { from { opacity: 0; } to { opacity: 1; } }
                        @keyframes scaleIn { from { transform: scale(0.95); opacity: 0; } to { transform: scale(1); opacity: 1; } }
                        `}
                    </style>
                    <div
                        role="dialog"
                        aria-modal="true"
                        aria-label={title}
                        style={{
                            backgroundColor: 'var(--bg, #fff)',
                            padding: '24px',
                            borderRadius: '12px',
                            boxShadow: '0 20px 25px -5px rgba(0,0,0,0.1), 0 10px 10px -5px rgba(0,0,0,0.04)',
                            maxWidth: '440px',
                            width: '90%',
                            animation: 'scaleIn 0.2s ease',
                            fontFamily: 'sans-serif',
                        }}
                    >
                        <h3 style={{ margin: '0 0 12px 0', fontSize: '18px', color: 'var(--t1, #111318)' }}>
                            {title}
                        </h3>
                        <div style={{ margin: '0 0 22px 0', color: 'var(--t2, #5a6073)', lineHeight: '1.5', fontSize: '14px' }}>
                            {confirmState.message}
                        </div>
                        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '12px' }}>
                            {buttons.map((btn, index) => (
                                <button
                                    key={index}
                                    type="button"
                                    onClick={() => handleAction(btn.value)}
                                    style={getButtonStyle(btn.style)}
                                >
                                    {btn.text}
                                </button>
                            ))}
                        </div>
                    </div>
                </div>
            )}
        </ConfirmContext.Provider>
    );
};
