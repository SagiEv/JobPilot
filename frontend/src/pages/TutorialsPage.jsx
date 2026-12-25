import React, { useState, useEffect, useMemo, useRef } from 'react';
import {
    TUTORIAL_CHAPTERS,
    TUTORIAL_SECTIONS,
    TUTORIAL_FAQS,
    TUTORIAL_ERRORS,
    QUICK_SEARCH_CHIPS,
} from '../data/tutorialsContent';
import TutorialMockupRenderer from '../components/tutorials/TutorialMockups';
import '../styles/tutorials.css';

const extractSectionSearchText = (section) => {
    const parts = [
        section.title,
        section.summary,
        ...(section.keywords || []),
    ];
    (section.blocks || []).forEach((b) => {
        if (b.title) parts.push(b.title);
        if (b.intro) parts.push(b.intro);
        if (b.body) parts.push(b.body);
        if (b.caption) parts.push(b.caption);
        if (b.items) {
            b.items.forEach((it) => {
                if (typeof it === 'string') {
                    parts.push(it);
                } else {
                    if (it.title) parts.push(it.title);
                    if (it.name) parts.push(it.name);
                    if (it.body) parts.push(it.body);
                    if (it.desc) parts.push(it.desc);
                    if (it.example) parts.push(it.example);
                }
            });
        }
        if (b.leftItems) parts.push(...b.leftItems);
        if (b.rightItems) parts.push(...b.rightItems);
    });
    return parts.filter(Boolean).join(' ');
};

const buildSnippet = (fullText, query) => {
    const lower = fullText.toLowerCase();
    const terms = query.toLowerCase().split(/\s+/).filter(Boolean);
    let bestIdx = -1;
    for (const t of terms) {
        const idx = lower.indexOf(t);
        if (idx !== -1 && (bestIdx === -1 || idx < bestIdx)) {
            bestIdx = idx;
        }
    }
    if (bestIdx === -1) return fullText.slice(0, 150) + (fullText.length > 150 ? '…' : '');
    const start = Math.max(0, bestIdx - 48);
    const end = Math.min(fullText.length, bestIdx + 125);
    return `${start > 0 ? '…' : ''}${fullText.slice(start, end)}${end < fullText.length ? '…' : ''}`;
};

const HighlightText = ({ text, query }) => {
    const terms = query
        .trim()
        .split(/\s+/)
        .filter((t) => t.length >= 2)
        .map((t) => t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
    if (terms.length === 0) return <>{text}</>;
    const regex = new RegExp(`(${terms.join('|')})`, 'gi');
    const parts = text.split(regex);
    return (
        <>
            {parts.map((part, idx) =>
                idx % 2 === 1 ? (
                    <mark key={idx} className="tut-mark">{part}</mark>
                ) : (
                    <React.Fragment key={idx}>{part}</React.Fragment>
                )
            )}
        </>
    );
};

const buildAppHref = (appLink) => {
    if (!appLink?.tab) return '/';
    const params = new window.URLSearchParams();
    params.set('tab', appLink.tab);
    if (appLink.settingsTab) params.set('settingsTab', appLink.settingsTab);
    return `/?${params.toString()}`;
};

const SECTION_TO_SLUG = {
    welcome: '',
    'settings-ai': 'ai-integration',
    'settings-email': 'email-sync',
    'settings-snapjob': 'snapjob',
    'settings-general': 'general-settings',
};

const SLUG_TO_SECTION = Object.entries(SECTION_TO_SLUG).reduce((acc, [sectionId, slug]) => {
    if (slug) acc[slug] = sectionId;
    return acc;
}, {});

const buildTutorialPath = (sectionId, targetId = null) => {
    if (sectionId === 'faq' && targetId) {
        const cleanFaqSlug = targetId.replace(/^faq-/, '');
        return `/tutorials/faq/${cleanFaqSlug}`;
    }
    if (sectionId === 'errors' && targetId) {
        return `/tutorials/errors/${targetId}`;
    }
    if (!sectionId || sectionId === 'welcome') return '/tutorials';
    const slug = SECTION_TO_SLUG[sectionId] ?? sectionId;
    return slug ? `/tutorials/${slug}` : '/tutorials';
};

const matchFaqBySlug = (slug) => {
    if (!slug) return null;
    return TUTORIAL_FAQS.find((f) => f.id === slug || f.id === `faq-${slug}`) || null;
};

const matchErrorBySlug = (slug) => {
    if (!slug) return null;
    return TUTORIAL_ERRORS.find((e) => e.id === slug) || null;
};

const matchSectionBySlug = (slug) => {
    if (!slug) return null;
    const mappedId = SLUG_TO_SECTION[slug] || slug;
    return TUTORIAL_SECTIONS.find((s) => s.id === mappedId) || null;
};

const resolveInitialSelection = () => {
    if (typeof window === 'undefined') {
        return { sectionId: 'welcome', faqId: null, errorId: null, fromLegacyHash: false };
    }

    // 1. Prefer clean path routes: /tutorials, /tutorials/<slug>, /tutorials/faq/<slug>, /tutorials/errors/<slug>
    const pathname = (window.location.pathname || '').replace(/\/+$/, '');
    if (pathname.startsWith('/tutorials/')) {
        const segments = pathname.slice('/tutorials/'.length).split('/').filter(Boolean);
        if (segments[0] === 'faq' && segments[1]) {
            const matchedFaq = matchFaqBySlug(segments[1]);
            if (matchedFaq) return { sectionId: 'faq', faqId: matchedFaq.id, errorId: null, fromLegacyHash: false };
            return { sectionId: 'faq', faqId: null, errorId: null, fromLegacyHash: false };
        }
        if (segments[0] === 'errors' && segments[1]) {
            const matchedErr = matchErrorBySlug(segments[1]);
            if (matchedErr) return { sectionId: 'errors', faqId: null, errorId: matchedErr.id, fromLegacyHash: false };
            return { sectionId: 'errors', faqId: null, errorId: null, fromLegacyHash: false };
        }
        const matchedSection = matchSectionBySlug(segments[0]);
        if (matchedSection) return { sectionId: matchedSection.id, faqId: null, errorId: null, fromLegacyHash: false };
    }

    // 2. Backwards compatibility for legacy /tutorials#<id> hash links
    const rawHash = (window.location.hash || '').replace(/^#/, '').trim();
    if (rawHash) {
        const matchedFaq = matchFaqBySlug(rawHash);
        if (matchedFaq) return { sectionId: 'faq', faqId: matchedFaq.id, errorId: null, fromLegacyHash: true };
        const matchedErr = matchErrorBySlug(rawHash);
        if (matchedErr) return { sectionId: 'errors', faqId: null, errorId: matchedErr.id, fromLegacyHash: true };
        const matchedSection = matchSectionBySlug(rawHash);
        if (matchedSection) return { sectionId: matchedSection.id, faqId: null, errorId: null, fromLegacyHash: true };
    }

    return { sectionId: 'welcome', faqId: null, errorId: null, fromLegacyHash: false };
};

const SEVERITY_META = {
    error: { label: 'Error', className: 'tut-pill--danger' },
    warn: { label: 'Warning', className: 'tut-pill--amber' },
    system: { label: 'System', className: 'tut-pill--system' },
};

const TONE_META = {
    tip: { label: 'Tip', icon: '💡' },
    best: { label: 'Best Practice', icon: '✓' },
    security: { label: 'Privacy & Security', icon: '🔒' },
    warning: { label: 'Watch Out', icon: '⚠' },
};

const TutorialsPage = () => {
    const initial = useMemo(() => resolveInitialSelection(), []);
    const [activeSectionId, setActiveSectionId] = useState(initial.sectionId);
    const [searchQuery, setSearchQuery] = useState('');
    const [mobileNavOpen, setMobileNavOpen] = useState(false);
    const [faqCategory, setFaqCategory] = useState('All');
    const [openFaqIds, setOpenFaqIds] = useState(() =>
        initial.faqId ? { [initial.faqId]: true } : { [TUTORIAL_FAQS[0].id]: true }
    );
    const [errorCategory, setErrorCategory] = useState('All');
    const [errorFilter, setErrorFilter] = useState('');
    const [openErrorIds, setOpenErrorIds] = useState(() =>
        initial.errorId ? { [initial.errorId]: true } : { [TUTORIAL_ERRORS[0].id]: true }
    );
    const [highlightedErrorId, setHighlightedErrorId] = useState(initial.errorId || null);
    const [copiedErrorId, setCopiedErrorId] = useState(null);

    const searchInputRef = useRef(null);
    const mainScrollRef = useRef(null);

    // Build pre-computed search index once
    const sectionIndex = useMemo(
        () => TUTORIAL_SECTIONS.map((s) => ({ section: s, corpus: extractSectionSearchText(s) })),
        []
    );

    const faqCategories = useMemo(
        () => ['All', ...Array.from(new Set(TUTORIAL_FAQS.map((f) => f.category)))],
        []
    );

    const errorCategories = useMemo(
        () => ['All', ...Array.from(new Set(TUTORIAL_ERRORS.map((e) => e.category)))],
        []
    );

    // Keyboard shortcut: "/" focuses global search, "Escape" clears search / closes drawer
    useEffect(() => {
        const onKeyDown = (e) => {
            const tag = (e.target?.tagName || '').toLowerCase();
            if (e.key === '/' && tag !== 'input' && tag !== 'textarea' && !e.metaKey && !e.ctrlKey) {
                e.preventDefault();
                searchInputRef.current?.focus();
            } else if (e.key === 'Escape') {
                if (mobileNavOpen) setMobileNavOpen(false);
                else if (searchQuery) setSearchQuery('');
            }
        };
        window.addEventListener('keydown', onKeyDown);
        return () => window.removeEventListener('keydown', onKeyDown);
    }, [mobileNavOpen, searchQuery]);

    // Upgrade legacy /tutorials#<id> hash URLs to clean path URLs on mount
    useEffect(() => {
        if (initial.fromLegacyHash && typeof window !== 'undefined' && window.history?.replaceState) {
            const targetId = initial.faqId || initial.errorId || null;
            window.history.replaceState(null, '', buildTutorialPath(initial.sectionId, targetId));
        }
    }, [initial]);

    // Scroll directly to deep-linked error or FAQ on initial load
    useEffect(() => {
        const initialTarget = initial.errorId || initial.faqId;
        if (!initialTarget) return undefined;
        const timer = setTimeout(() => {
            const el = document.getElementById(initialTarget);
            el?.scrollIntoView?.({ behavior: 'smooth', block: 'center' });
        }, 80);
        return () => clearTimeout(timer);
    }, [initial]);

    // Sync browser back/forward (popstate) and hashchange events
    useEffect(() => {
        const syncFromLocation = () => {
            const resolved = resolveInitialSelection();
            setActiveSectionId(resolved.sectionId);
            if (resolved.faqId) {
                setFaqCategory('All');
                setOpenFaqIds((prev) => ({ ...prev, [resolved.faqId]: true }));
            }
            if (resolved.errorId) {
                setErrorCategory('All');
                setErrorFilter('');
                setOpenErrorIds((prev) => ({ ...prev, [resolved.errorId]: true }));
                setHighlightedErrorId(resolved.errorId);
            }
        };
        window.addEventListener('popstate', syncFromLocation);
        window.addEventListener('hashchange', syncFromLocation);
        return () => {
            window.removeEventListener('popstate', syncFromLocation);
            window.removeEventListener('hashchange', syncFromLocation);
        };
    }, []);

    // Update page title while viewing tutorials
    useEffect(() => {
        const prev = document.title;
        document.title = 'JobPilot — Tutorials & Documentation';
        return () => { document.title = prev; };
    }, []);

    const navigateToSection = (sectionId, targetId = null) => {
        setActiveSectionId(sectionId);
        setSearchQuery('');
        setMobileNavOpen(false);
        if (sectionId === 'faq' && targetId) {
            setFaqCategory('All');
            setOpenFaqIds((prev) => ({ ...prev, [targetId]: true }));
        }
        if (sectionId === 'errors' && targetId) {
            setErrorCategory('All');
            setErrorFilter('');
            setOpenErrorIds({ [targetId]: true });
            setHighlightedErrorId(targetId);
        } else {
            setHighlightedErrorId(null);
        }
        if (typeof window !== 'undefined' && window.history?.pushState) {
            const nextPath = buildTutorialPath(sectionId, targetId);
            if (window.location.pathname !== nextPath || window.location.hash) {
                window.history.pushState(null, '', nextPath);
            }
        }
        if (targetId) {
            setTimeout(() => {
                const el = document.getElementById(targetId);
                el?.scrollIntoView?.({ behavior: 'smooth', block: 'center' });
            }, 60);
        } else if (mainScrollRef.current) {
            mainScrollRef.current.scrollTop = 0;
        }
    };

    // Global full-text search across Error Messages, Guides & FAQs
    const searchResults = useMemo(() => {
        const q = searchQuery.trim().toLowerCase();
        if (!q) return null;
        const terms = q.split(/\s+/).filter(Boolean);

        const errorMatches = TUTORIAL_ERRORS.map((err) => {
            const exactJoined = (err.exactMessages || []).join(' ');
            const causesJoined = (err.causes || []).join(' ');
            const fixesJoined = (err.fixes || []).join(' ');
            const corpus = `${err.title} ${exactJoined} ${err.where} ${err.category} ${causesJoined} ${fixesJoined} ${(err.keywords || []).join(' ')}`;
            const haystack = corpus.toLowerCase();
            const allMatch = terms.every((t) => haystack.includes(t));
            if (!allMatch) return null;

            let score = 0;
            const exactLower = exactJoined.toLowerCase();
            const titleLower = err.title.toLowerCase();
            if (exactLower.includes(q)) score += 16;
            if (titleLower.includes(q)) score += 12;
            terms.forEach((t) => {
                if (exactLower.includes(t)) score += 5;
                if (titleLower.includes(t)) score += 4;
                if ((err.keywords || []).some((k) => k.toLowerCase().includes(t))) score += 3;
            });

            const snippetSource = exactLower.includes(q)
                ? `${exactJoined} — ${causesJoined}`
                : `${causesJoined} ${fixesJoined}`;
            return {
                error: err,
                score,
                snippet: buildSnippet(snippetSource, q),
            };
        })
            .filter(Boolean)
            .sort((a, b) => b.score - a.score);

        const guideMatches = sectionIndex
            .filter(({ section }) => section.id !== 'faq' && section.id !== 'errors')
            .map(({ section, corpus }) => {
                const haystack = corpus.toLowerCase();
                const allMatch = terms.every((t) => haystack.includes(t));
                if (!allMatch) return null;
                let score = 0;
                const titleLower = section.title.toLowerCase();
                if (titleLower.includes(q)) score += 10;
                terms.forEach((t) => {
                    if (titleLower.includes(t)) score += 4;
                    if ((section.keywords || []).some((k) => k.toLowerCase().includes(t))) score += 3;
                });
                return {
                    section,
                    score,
                    snippet: buildSnippet(corpus, q),
                };
            })
            .filter(Boolean)
            .sort((a, b) => b.score - a.score);

        const faqMatches = TUTORIAL_FAQS.map((faq) => {
            const corpus = `${faq.q} ${faq.a} ${faq.category} ${(faq.keywords || []).join(' ')}`;
            const haystack = corpus.toLowerCase();
            const allMatch = terms.every((t) => haystack.includes(t));
            if (!allMatch) return null;
            let score = 0;
            if (faq.q.toLowerCase().includes(q)) score += 10;
            terms.forEach((t) => {
                if (faq.q.toLowerCase().includes(t)) score += 4;
                if ((faq.keywords || []).some((k) => k.toLowerCase().includes(t))) score += 3;
            });
            return {
                faq,
                score,
                snippet: buildSnippet(faq.a, q),
            };
        })
            .filter(Boolean)
            .sort((a, b) => b.score - a.score);

        const topErrorScore = errorMatches[0]?.score || 0;
        const topGuideScore = guideMatches[0]?.score || 0;
        const topFaqScore = faqMatches[0]?.score || 0;
        const errorsFirst = errorMatches.length > 0 && topErrorScore >= Math.max(topGuideScore, topFaqScore);

        return {
            errors: errorMatches,
            guides: guideMatches,
            faqs: faqMatches,
            errorsFirst,
            total: errorMatches.length + guideMatches.length + faqMatches.length,
        };
    }, [searchQuery, sectionIndex]);

    const currentIndex = TUTORIAL_SECTIONS.findIndex((s) => s.id === activeSectionId);
    const activeSection = TUTORIAL_SECTIONS[currentIndex >= 0 ? currentIndex : 0];
    const activeChapter = TUTORIAL_CHAPTERS.find((c) => c.id === activeSection.chapterId);
    const prevSection = currentIndex > 0 ? TUTORIAL_SECTIONS[currentIndex - 1] : null;
    const nextSection = currentIndex >= 0 && currentIndex < TUTORIAL_SECTIONS.length - 1
        ? TUTORIAL_SECTIONS[currentIndex + 1]
        : null;

    const filteredFaqs = useMemo(
        () => (faqCategory === 'All' ? TUTORIAL_FAQS : TUTORIAL_FAQS.filter((f) => f.category === faqCategory)),
        [faqCategory]
    );

    const filteredErrors = useMemo(() => {
        const byCat = errorCategory === 'All'
            ? TUTORIAL_ERRORS
            : TUTORIAL_ERRORS.filter((e) => e.category === errorCategory);
        const q = errorFilter.trim().toLowerCase();
        if (!q) return byCat;
        const terms = q.split(/\s+/).filter(Boolean);
        return byCat.filter((err) => {
            const haystack = [
                err.title,
                err.where,
                err.category,
                ...(err.exactMessages || []),
                ...(err.causes || []),
                ...(err.fixes || []),
                ...(err.keywords || []),
            ].join(' ').toLowerCase();
            return terms.every((t) => haystack.includes(t));
        });
    }, [errorCategory, errorFilter]);

    const toggleFaq = (id) => {
        setOpenFaqIds((prev) => ({ ...prev, [id]: !prev[id] }));
    };

    const toggleError = (id) => {
        setOpenErrorIds((prev) => ({ ...prev, [id]: !prev[id] }));
    };

    const handleCopyErrorLink = async (errId) => {
        if (typeof window === 'undefined') return;
        const url = `${window.location.origin}${buildTutorialPath('errors', errId)}`;
        try {
            if (navigator.clipboard?.writeText) {
                await navigator.clipboard.writeText(url);
                setCopiedErrorId(errId);
                setTimeout(() => {
                    setCopiedErrorId((prev) => (prev === errId ? null : prev));
                }, 1600);
            }
        } catch {
            // Clipboard unavailable in restricted context
        }
    };

    const renderBlock = (block, idx) => {
        switch (block.type) {
            case 'mockup':
                return <TutorialMockupRenderer key={idx} id={block.id} caption={block.caption} />;

            case 'steps':
                return (
                    <section key={idx} className="tut-block">
                        {block.title && <h2 className="tut-h2">{block.title}</h2>}
                        <div className="tut-steps-list">
                            {block.items.map((item, i) => (
                                <div key={i} className="tut-step-card">
                                    <div className="tut-step-card__title">{item.title}</div>
                                    <p className="tut-step-card__body">{item.body}</p>
                                    {item.example && (
                                        <div className="tut-step-card__example">{item.example}</div>
                                    )}
                                </div>
                            ))}
                        </div>
                    </section>
                );

            case 'fields':
                return (
                    <section key={idx} className="tut-block">
                        {block.title && <h2 className="tut-h2">{block.title}</h2>}
                        {block.intro && <p className="tut-lead-sm">{block.intro}</p>}
                        <div className="tut-fields-grid">
                            {block.items.map((field, i) => (
                                <div key={i} className="tut-field-card">
                                    <div className="tut-field-card__head">
                                        <strong>{field.name}</strong>
                                        {field.required && <span className="tut-pill tut-pill--info">Required</span>}
                                    </div>
                                    <p className="tut-field-card__desc">{field.desc}</p>
                                    {field.example && (
                                        <div className="tut-field-card__example">
                                            <span>Example:</span>
                                            <pre>{field.example}</pre>
                                        </div>
                                    )}
                                </div>
                            ))}
                        </div>
                    </section>
                );

            case 'comparison':
                return (
                    <section key={idx} className="tut-block">
                        {block.title && <h2 className="tut-h2">{block.title}</h2>}
                        <div className="tut-compare-grid">
                            <div className="tut-compare-card tut-compare-card--core">
                                <h3>{block.leftTitle}</h3>
                                <ul>
                                    {block.leftItems.map((it, i) => <li key={i}>{it}</li>)}
                                </ul>
                            </div>
                            <div className="tut-compare-card tut-compare-card--power">
                                <h3>{block.rightTitle}</h3>
                                <ul>
                                    {block.rightItems.map((it, i) => <li key={i}>{it}</li>)}
                                </ul>
                            </div>
                        </div>
                    </section>
                );

            case 'callout': {
                const meta = TONE_META[block.tone] || TONE_META.tip;
                return (
                    <aside key={idx} className={`tut-callout tut-callout--${block.tone || 'tip'}`}>
                        <div className="tut-callout__head">
                            <span aria-hidden="true">{meta.icon}</span>
                            <strong>{block.title || meta.label}</strong>
                        </div>
                        <p className="tut-callout__body">{block.body}</p>
                    </aside>
                );
            }

            default:
                return null;
        }
    };

    return (
        <div className="tut-shell" data-testid="tutorials-page">
            {/* Sticky Top Header */}
            <header className="tut-topbar">
                <div className="tut-topbar__left">
                    <button
                        type="button"
                        className="tut-mobile-menu-btn"
                        aria-label="Toggle tutorials navigation"
                        aria-expanded={mobileNavOpen}
                        onClick={() => setMobileNavOpen((v) => !v)}
                    >
                        ☰
                    </button>
                    <button
                        type="button"
                        className="tut-brand"
                        onClick={() => navigateToSection('welcome')}
                    >
                        <img src="/icon.ico" alt="JobPilot" className="tut-brand__logo" width="28" height="28" draggable={false} />
                        <span className="tut-brand__name">JobPilot</span>
                        <span className="tut-brand__pill">Tutorials &amp; Docs</span>
                    </button>
                </div>

                <div className="tut-topbar__search">
                    <label htmlFor="tut-global-search" className="tut-sr-only">
                        Search tutorials and troubleshooting Q&amp;A
                    </label>
                    <span className="tut-search-icon" aria-hidden="true">⌕</span>
                    <input
                        ref={searchInputRef}
                        id="tut-global-search"
                        type="search"
                        className="tut-search-input"
                        placeholder="Search guides, features, or troubleshooting… (press /)"
                        value={searchQuery}
                        onChange={(e) => setSearchQuery(e.target.value)}
                        data-testid="tutorials-search-input"
                    />
                    {searchQuery && (
                        <button
                            type="button"
                            className="tut-search-clear"
                            aria-label="Clear search"
                            onClick={() => setSearchQuery('')}
                        >
                            ✕
                        </button>
                    )}
                </div>

                <div className="tut-topbar__right">
                    <button
                        type="button"
                        className="tut-faq-jump-btn"
                        onClick={() => navigateToSection('errors')}
                    >
                        Errors
                    </button>
                    <button
                        type="button"
                        className="tut-faq-jump-btn"
                        onClick={() => navigateToSection('faq')}
                    >
                        Q&amp;A
                    </button>
                    <a href="/" className="btn btn-primary btn-sm tut-open-app-btn">
                        Open App →
                    </a>
                </div>
            </header>

            <div className="tut-body">
                {/* Mobile drawer overlay */}
                {mobileNavOpen && (
                    <div
                        className="tut-drawer-backdrop"
                        onClick={() => setMobileNavOpen(false)}
                        aria-hidden="true"
                    />
                )}

                {/* Left Sticky Sidebar Navigation */}
                <aside className={`tut-sidebar${mobileNavOpen ? ' is-open' : ''}`} aria-label="Tutorials table of contents">
                    <nav className="tut-nav">
                        {TUTORIAL_CHAPTERS.map((chapter) => {
                            const items = TUTORIAL_SECTIONS.filter((s) => s.chapterId === chapter.id);
                            return (
                                <div key={chapter.id} className="tut-nav-group">
                                    <div className="tut-nav-group__title">{chapter.title}</div>
                                    <ul className="tut-nav-list">
                                        {items.map((sec) => {
                                            const isActive = !searchResults && activeSection.id === sec.id;
                                            return (
                                                <li key={sec.id}>
                                                    <button
                                                        type="button"
                                                        className={`tut-nav-link${isActive ? ' is-active' : ''}`}
                                                        aria-current={isActive ? 'page' : undefined}
                                                        onClick={() => navigateToSection(sec.id)}
                                                    >
                                                        <span>{sec.shortTitle}</span>
                                                        {sec.id === 'faq' && (
                                                            <span className="tut-nav-count">{TUTORIAL_FAQS.length}</span>
                                                        )}
                                                        {sec.id === 'errors' && (
                                                            <span className="tut-nav-count">{TUTORIAL_ERRORS.length}</span>
                                                        )}
                                                    </button>
                                                </li>
                                            );
                                        })}
                                    </ul>
                                </div>
                            );
                        })}
                    </nav>
                </aside>

                {/* Main Content Area */}
                <main className="tut-main" ref={mainScrollRef}>
                    <div className="tut-container">
                        {searchResults ? (
                            <section className="tut-search-results" data-testid="tutorials-search-results">
                                <div className="tut-search-results__head">
                                    <div>
                                        <h1>
                                            Search results for &ldquo;{searchQuery.trim()}&rdquo;
                                        </h1>
                                        <p>
                                            Found <strong>{searchResults.total}</strong> matching{' '}
                                            {searchResults.total === 1 ? 'entry' : 'entries'} across Error Messages, Guides &amp; Q&amp;A.
                                        </p>
                                    </div>
                                    <button
                                        type="button"
                                        className="btn btn-sm"
                                        onClick={() => setSearchQuery('')}
                                    >
                                        Clear Search
                                    </button>
                                </div>

                                {searchResults.total === 0 ? (
                                    <div className="tut-empty-search">
                                        <p>No exact matches found for &ldquo;{searchQuery.trim()}&rdquo;. Try one of these common topics:</p>
                                        <div className="tut-chips">
                                            {QUICK_SEARCH_CHIPS.map((chip) => (
                                                <button
                                                    key={chip}
                                                    type="button"
                                                    className="tut-chip"
                                                    onClick={() => setSearchQuery(chip)}
                                                >
                                                    {chip}
                                                </button>
                                            ))}
                                        </div>
                                    </div>
                                ) : (
                                    <>
                                        {searchResults.errorsFirst && searchResults.errors.length > 0 && (
                                            <div className="tut-result-group">
                                                <h2>Error Messages &amp; Fixes ({searchResults.errors.length})</h2>
                                                <div className="tut-result-list">
                                                    {searchResults.errors.map(({ error: err, snippet }) => {
                                                        const sev = SEVERITY_META[err.severity] || SEVERITY_META.error;
                                                        return (
                                                            <button
                                                                key={err.id}
                                                                type="button"
                                                                className="tut-result-card tut-result-card--error"
                                                                onClick={() => navigateToSection('errors', err.id)}
                                                            >
                                                                <div className="tut-result-card__top">
                                                                    <strong>
                                                                        <HighlightText text={err.title} query={searchQuery} />
                                                                    </strong>
                                                                    <div className="tut-result-card__pills">
                                                                        <span className={`tut-pill ${sev.className}`}>{sev.label}</span>
                                                                        <span className="tut-pill tut-pill--info">{err.category}</span>
                                                                    </div>
                                                                </div>
                                                                <p>
                                                                    <HighlightText text={snippet} query={searchQuery} />
                                                                </p>
                                                            </button>
                                                        );
                                                    })}
                                                </div>
                                            </div>
                                        )}

                                        {searchResults.guides.length > 0 && (
                                            <div className="tut-result-group">
                                                <h2>Guides &amp; Features ({searchResults.guides.length})</h2>
                                                <div className="tut-result-list">
                                                    {searchResults.guides.map(({ section, snippet }) => (
                                                        <button
                                                            key={section.id}
                                                            type="button"
                                                            className="tut-result-card"
                                                            onClick={() => navigateToSection(section.id)}
                                                        >
                                                            <div className="tut-result-card__top">
                                                                <strong>
                                                                    <HighlightText text={section.title} query={searchQuery} />
                                                                </strong>
                                                                <span className="tut-pill tut-pill--info">{section.capabilityTag}</span>
                                                            </div>
                                                            <p>
                                                                <HighlightText text={snippet} query={searchQuery} />
                                                            </p>
                                                        </button>
                                                    ))}
                                                </div>
                                            </div>
                                        )}

                                        {!searchResults.errorsFirst && searchResults.errors.length > 0 && (
                                            <div className="tut-result-group">
                                                <h2>Error Messages &amp; Fixes ({searchResults.errors.length})</h2>
                                                <div className="tut-result-list">
                                                    {searchResults.errors.map(({ error: err, snippet }) => {
                                                        const sev = SEVERITY_META[err.severity] || SEVERITY_META.error;
                                                        return (
                                                            <button
                                                                key={err.id}
                                                                type="button"
                                                                className="tut-result-card tut-result-card--error"
                                                                onClick={() => navigateToSection('errors', err.id)}
                                                            >
                                                                <div className="tut-result-card__top">
                                                                    <strong>
                                                                        <HighlightText text={err.title} query={searchQuery} />
                                                                    </strong>
                                                                    <div className="tut-result-card__pills">
                                                                        <span className={`tut-pill ${sev.className}`}>{sev.label}</span>
                                                                        <span className="tut-pill tut-pill--info">{err.category}</span>
                                                                    </div>
                                                                </div>
                                                                <p>
                                                                    <HighlightText text={snippet} query={searchQuery} />
                                                                </p>
                                                            </button>
                                                        );
                                                    })}
                                                </div>
                                            </div>
                                        )}

                                        {searchResults.faqs.length > 0 && (
                                            <div className="tut-result-group">
                                                <h2>Q&amp;A &amp; Troubleshooting ({searchResults.faqs.length})</h2>
                                                <div className="tut-result-list">
                                                    {searchResults.faqs.map(({ faq, snippet }) => (
                                                        <button
                                                            key={faq.id}
                                                            type="button"
                                                            className="tut-result-card"
                                                            onClick={() => navigateToSection('faq', faq.id)}
                                                        >
                                                            <div className="tut-result-card__top">
                                                                <strong>
                                                                    <HighlightText text={faq.q} query={searchQuery} />
                                                                </strong>
                                                                <span className="tut-pill tut-pill--amber">{faq.category}</span>
                                                            </div>
                                                            <p>
                                                                <HighlightText text={snippet} query={searchQuery} />
                                                            </p>
                                                        </button>
                                                    ))}
                                                </div>
                                            </div>
                                        )}
                                    </>
                                )}
                            </section>
                        ) : (
                            <article className="tut-article">
                                {/* Hero Quick Troubleshooting Search on Welcome */}
                                {activeSection.id === 'welcome' && (
                                    <div className="tut-hero-search">
                                        <div className="tut-hero-search__eyebrow">JobPilot Help Center</div>
                                        <h2 className="tut-hero-search__title">How can we help you today?</h2>
                                        <p className="tut-hero-search__sub">
                                            Search any page, integration, or error message — or pick a common topic below.
                                        </p>
                                        <div className="tut-chips">
                                            {QUICK_SEARCH_CHIPS.map((chip) => (
                                                <button
                                                    key={chip}
                                                    type="button"
                                                    className="tut-chip"
                                                    onClick={() => setSearchQuery(chip)}
                                                >
                                                    {chip}
                                                </button>
                                            ))}
                                        </div>
                                    </div>
                                )}

                                {/* Guide Header */}
                                <header className="tut-article-header">
                                    <div className="tut-breadcrumb">
                                        <span>{activeChapter?.title}</span>
                                        <span aria-hidden="true">/</span>
                                        <span className="tut-pill tut-pill--info">{activeSection.capabilityTag}</span>
                                    </div>
                                    <h1>{activeSection.title}</h1>
                                    <p className="tut-summary">{activeSection.summary}</p>
                                    {activeSection.appLink && (
                                        <div className="tut-article-actions">
                                            <a
                                                href={buildAppHref(activeSection.appLink)}
                                                className="btn btn-primary btn-sm"
                                                style={{ textDecoration: 'none' }}
                                            >
                                                {activeSection.appLink.label} →
                                            </a>
                                            {activeSection.id !== 'errors' && (
                                                <button
                                                    type="button"
                                                    className="btn btn-sm"
                                                    onClick={() => navigateToSection('errors')}
                                                >
                                                    Browse Error Reference
                                                </button>
                                            )}
                                            {activeSection.id !== 'faq' && (
                                                <button
                                                    type="button"
                                                    className="btn btn-sm"
                                                    onClick={() => navigateToSection('faq')}
                                                >
                                                    View Troubleshooting Q&amp;A
                                                </button>
                                            )}
                                        </div>
                                    )}
                                </header>

                                {/* Guide Body Blocks / FAQ / Errors Reference */}
                                {activeSection.id === 'errors' ? (
                                    <section className="tut-errors-section" data-testid="tutorials-errors-section">
                                        <div className="tut-errors-filter-bar">
                                            <label htmlFor="tut-errors-filter" className="tut-sr-only">
                                                Filter error messages
                                            </label>
                                            <span className="tut-search-icon" aria-hidden="true">⌕</span>
                                            <input
                                                id="tut-errors-filter"
                                                type="search"
                                                className="tut-errors-filter-input"
                                                placeholder="Paste an error message or keyword (e.g. Invalid key, 429, App Password, bot/security)…"
                                                value={errorFilter}
                                                onChange={(e) => setErrorFilter(e.target.value)}
                                                data-testid="tutorials-errors-filter-input"
                                            />
                                            {errorFilter && (
                                                <button
                                                    type="button"
                                                    className="tut-search-clear"
                                                    aria-label="Clear error filter"
                                                    onClick={() => setErrorFilter('')}
                                                >
                                                    ✕
                                                </button>
                                            )}
                                        </div>

                                        <div className="tut-faq-cats" role="tablist" aria-label="Error Categories">
                                            {errorCategories.map((cat) => (
                                                <button
                                                    key={cat}
                                                    type="button"
                                                    role="tab"
                                                    aria-selected={errorCategory === cat}
                                                    className={`tut-chip${errorCategory === cat ? ' is-active' : ''}`}
                                                    onClick={() => setErrorCategory(cat)}
                                                >
                                                    {cat}
                                                </button>
                                            ))}
                                        </div>

                                        {filteredErrors.length === 0 ? (
                                            <div className="tut-empty-search">
                                                <p>No error entries matched &ldquo;{errorFilter.trim()}&rdquo; in this category.</p>
                                                <button
                                                    type="button"
                                                    className="btn btn-sm"
                                                    onClick={() => {
                                                        setErrorFilter('');
                                                        setErrorCategory('All');
                                                    }}
                                                >
                                                    Reset Filter
                                                </button>
                                            </div>
                                        ) : (
                                            <div className="tut-errors-list">
                                                {filteredErrors.map((err) => {
                                                    const isOpen = Boolean(openErrorIds[err.id]) || Boolean(errorFilter.trim());
                                                    const isHighlighted = highlightedErrorId === err.id;
                                                    const sev = SEVERITY_META[err.severity] || SEVERITY_META.error;
                                                    return (
                                                        <div
                                                            key={err.id}
                                                            id={err.id}
                                                            className={`tut-error-card${isOpen ? ' is-open' : ''}${isHighlighted ? ' is-highlighted' : ''}`}
                                                        >
                                                            <button
                                                                type="button"
                                                                className="tut-error-card__head"
                                                                aria-expanded={isOpen}
                                                                onClick={() => toggleError(err.id)}
                                                            >
                                                                <div className="tut-error-card__meta">
                                                                    <div className="tut-error-card__badges">
                                                                        <span className={`tut-pill ${sev.className}`}>{sev.label}</span>
                                                                        <span className="tut-faq-cat-label">{err.category}</span>
                                                                        <span className="tut-error-card__where">{err.where}</span>
                                                                    </div>
                                                                    <strong className="tut-error-card__title">
                                                                        <HighlightText text={err.title} query={errorFilter} />
                                                                    </strong>
                                                                    {!isOpen && err.exactMessages?.[0] && (
                                                                        <code className="tut-error-card__preview">
                                                                            &ldquo;{err.exactMessages[0]}&rdquo;
                                                                        </code>
                                                                    )}
                                                                </div>
                                                                <span className="tut-faq-chevron" aria-hidden="true">
                                                                    {isOpen ? '−' : '+'}
                                                                </span>
                                                            </button>

                                                            {isOpen && (
                                                                <div className="tut-error-card__body">
                                                                    {err.exactMessages?.length > 0 && (
                                                                        <div className="tut-error-block">
                                                                            <div className="tut-error-block__label">On-Screen Message</div>
                                                                            <div className="tut-error-quotes">
                                                                                {err.exactMessages.map((msg, i) => (
                                                                                    <code key={i} className="tut-error-quote">
                                                                                        <HighlightText text={msg} query={errorFilter} />
                                                                                    </code>
                                                                                ))}
                                                                            </div>
                                                                        </div>
                                                                    )}

                                                                    <div className="tut-error-cols">
                                                                        <div className="tut-error-block">
                                                                            <div className="tut-error-block__label">What Causes It</div>
                                                                            <ul className="tut-error-list">
                                                                                {(err.causes || []).map((c, i) => (
                                                                                    <li key={i}>
                                                                                        <HighlightText text={c} query={errorFilter} />
                                                                                    </li>
                                                                                ))}
                                                                            </ul>
                                                                        </div>

                                                                        <div className="tut-error-block">
                                                                            <div className="tut-error-block__label">How to Fix It</div>
                                                                            <ol className="tut-error-list tut-error-list--ordered">
                                                                                {(err.fixes || []).map((f, i) => (
                                                                                    <li key={i}>
                                                                                        <HighlightText text={f} query={errorFilter} />
                                                                                    </li>
                                                                                ))}
                                                                            </ol>
                                                                        </div>
                                                                    </div>

                                                                    <div className="tut-error-card__footer">
                                                                        {err.appLink && (
                                                                            <a
                                                                                href={buildAppHref(err.appLink)}
                                                                                className="btn btn-primary btn-sm"
                                                                                style={{ textDecoration: 'none' }}
                                                                            >
                                                                                {err.appLink.label} →
                                                                            </a>
                                                                        )}
                                                                        {err.relatedSectionId && (
                                                                            <button
                                                                                type="button"
                                                                                className="tut-inline-link"
                                                                                style={{ marginTop: 0 }}
                                                                                onClick={() => navigateToSection(err.relatedSectionId)}
                                                                            >
                                                                                Read full guide →
                                                                            </button>
                                                                        )}
                                                                        <button
                                                                            type="button"
                                                                            className="tut-inline-link tut-copy-link-btn"
                                                                            onClick={() => handleCopyErrorLink(err.id)}
                                                                        >
                                                                            {copiedErrorId === err.id ? 'Link copied ✓' : 'Copy direct link'}
                                                                        </button>
                                                                    </div>
                                                                </div>
                                                            )}
                                                        </div>
                                                    );
                                                })}
                                            </div>
                                        )}
                                    </section>
                                ) : activeSection.id !== 'faq' ? (
                                    <div className="tut-blocks">
                                        {(activeSection.blocks || []).map((block, idx) => renderBlock(block, idx))}
                                    </div>
                                ) : (
                                    <section className="tut-faq-section" data-testid="tutorials-faq-section">
                                        <div className="tut-faq-cats" role="tablist" aria-label="FAQ Categories">
                                            {faqCategories.map((cat) => (
                                                <button
                                                    key={cat}
                                                    type="button"
                                                    role="tab"
                                                    aria-selected={faqCategory === cat}
                                                    className={`tut-chip${faqCategory === cat ? ' is-active' : ''}`}
                                                    onClick={() => setFaqCategory(cat)}
                                                >
                                                    {cat}
                                                </button>
                                            ))}
                                        </div>

                                        <div className="tut-faq-list">
                                            {filteredFaqs.map((faq) => {
                                                const isOpen = Boolean(openFaqIds[faq.id]);
                                                return (
                                                    <div
                                                        key={faq.id}
                                                        id={faq.id}
                                                        className={`tut-faq-item${isOpen ? ' is-open' : ''}`}
                                                    >
                                                        <button
                                                            type="button"
                                                            className="tut-faq-q"
                                                            aria-expanded={isOpen}
                                                            onClick={() => toggleFaq(faq.id)}
                                                        >
                                                            <div className="tut-faq-q__text">
                                                                <span className="tut-faq-cat-label">{faq.category}</span>
                                                                <strong>{faq.q}</strong>
                                                            </div>
                                                            <span className="tut-faq-chevron" aria-hidden="true">
                                                                {isOpen ? '−' : '+'}
                                                            </span>
                                                        </button>
                                                        {isOpen && (
                                                            <div className="tut-faq-a">
                                                                <p>{faq.a}</p>
                                                                {faq.relatedSectionId && (
                                                                    <button
                                                                        type="button"
                                                                        className="tut-inline-link"
                                                                        onClick={() => navigateToSection(faq.relatedSectionId)}
                                                                    >
                                                                        Read full guide →
                                                                    </button>
                                                                )}
                                                            </div>
                                                        )}
                                                    </div>
                                                );
                                            })}
                                        </div>
                                    </section>
                                )}

                                {/* Prev / Next Guide Footer */}
                                <nav className="tut-pager" aria-label="Guide pagination">
                                    {prevSection ? (
                                        <button
                                            type="button"
                                            className="tut-pager-btn tut-pager-btn--prev"
                                            onClick={() => navigateToSection(prevSection.id)}
                                        >
                                            <small>← Previous</small>
                                            <strong>{prevSection.shortTitle}</strong>
                                        </button>
                                    ) : <span />}
                                    {nextSection ? (
                                        <button
                                            type="button"
                                            className="tut-pager-btn tut-pager-btn--next"
                                            onClick={() => navigateToSection(nextSection.id)}
                                        >
                                            <small>Next →</small>
                                            <strong>{nextSection.shortTitle}</strong>
                                        </button>
                                    ) : <span />}
                                </nav>
                            </article>
                        )}
                    </div>
                </main>
            </div>
        </div>
    );
};

export default TutorialsPage;
