import { useState, useCallback, useEffect, useMemo, useRef } from 'react';
import { getUserScopedKey } from '../utils/userScopedStorage';
import { getAccessToken } from '../services/apiClient';
import { fetchReconCuration, syncReconCuration } from '../services/reconService';

const STORAGE_BASE_KEY = 'jobpilot_recon_curation_v1';
const GLOBAL_SCOPE = 'global';

const EMPTY_BUCKET = {
    bookmarked: {},
    hidden: {},
};

const readGlobalBucket = () => {
    try {
        const raw = globalThis.localStorage?.getItem(getUserScopedKey(STORAGE_BASE_KEY));
        if (!raw) return EMPTY_BUCKET;
        const parsed = JSON.parse(raw);

        // Support flat `{ bookmarked, hidden }` directly
        if (parsed && !parsed.scopes) {
            return {
                bookmarked: parsed.bookmarked && typeof parsed.bookmarked === 'object' ? parsed.bookmarked : {},
                hidden: parsed.hidden && typeof parsed.hidden === 'object' ? parsed.hidden : {},
            };
        }

        // Merge any legacy per-scope buckets into the unified global per-user bucket
        const mergedBookmarked = {};
        const mergedHidden = {};
        if (parsed?.scopes && typeof parsed.scopes === 'object') {
            for (const bucket of Object.values(parsed.scopes)) {
                if (!bucket || typeof bucket !== 'object') continue;
                if (bucket.bookmarked && typeof bucket.bookmarked === 'object') {
                    Object.assign(mergedBookmarked, bucket.bookmarked);
                }
                if (bucket.hidden && typeof bucket.hidden === 'object') {
                    Object.assign(mergedHidden, bucket.hidden);
                }
            }
        }
        return { bookmarked: mergedBookmarked, hidden: mergedHidden };
    } catch {
        return EMPTY_BUCKET;
    }
};

const writeGlobalBucket = (bucket) => {
    try {
        globalThis.localStorage?.setItem(getUserScopedKey(STORAGE_BASE_KEY), JSON.stringify(bucket));
    } catch {
        // Ignore private-browsing/quota errors
    }
};

export const makeReconItemKey = (item) => `${item?.source || 'theworker'}:${item?.externalId || ''}`;

const splitItemKey = (itemKey = '') => {
    const idx = String(itemKey).indexOf(':');
    if (idx <= 0) return null;
    const source = itemKey.slice(0, idx);
    const externalId = itemKey.slice(idx + 1);
    if (!source || !externalId) return null;
    return { source, externalId };
};

/**
 * Global per-user Starred/Hidden curation state for Company Intel.
 * Keyed by `(user_id, source, external_id)` so a starred or hidden report stays consistent
 * regardless of search text or which application is linked.
 * Uses localStorage for instant 0ms UI + syncs with Supabase (`recon_item_states`) when authenticated.
 */
export const useReconCuration = (items = []) => {
    const [bucket, setBucket] = useState(() => readGlobalBucket());
    const hydratedRef = useRef(false);

    useEffect(() => {
        writeGlobalBucket(bucket);
    }, [bucket]);

    // Hydrate authoritative global curation state from Supabase once per mount when authenticated
    useEffect(() => {
        if (!getAccessToken?.() || hydratedRef.current) return;

        let active = true;
        hydratedRef.current = true;

        fetchReconCuration(GLOBAL_SCOPE)
            .then((remote) => {
                if (!active || !remote) return;
                const remoteBookmarked =
                    remote.bookmarked && typeof remote.bookmarked === 'object' ? remote.bookmarked : {};
                const remoteHidden =
                    remote.hidden && typeof remote.hidden === 'object' ? remote.hidden : {};
                const remoteHasData =
                    Object.keys(remoteBookmarked).length > 0 || Object.keys(remoteHidden).length > 0;

                if (!remoteHasData) return;

                setBucket({
                    bookmarked: remoteBookmarked,
                    hidden: remoteHidden,
                });
            })
            .catch(() => {
                // Gracefully fall back to localStorage if offline or migration not yet applied
            });

        return () => {
            active = false;
        };
    }, []);

    const pushBatchToDb = useCallback((changedKeys, nextBucket) => {
        if (!getAccessToken?.()) return;
        const payloadItems = [];
        for (const key of changedKeys) {
            const parsed = splitItemKey(key);
            if (!parsed) continue;
            payloadItems.push({
                source: parsed.source,
                externalId: parsed.externalId,
                starred: Boolean(nextBucket.bookmarked[key]),
                hidden: Boolean(nextBucket.hidden[key]),
            });
        }
        if (payloadItems.length === 0) return;

        syncReconCuration({
            scopeKey: GLOBAL_SCOPE,
            items: payloadItems.slice(0, 200),
        }).catch(() => {
            // Keep optimistic localStorage state intact if background sync fails
        });
    }, []);

    const updateBucket = useCallback(
        (changedKeys, updater) => {
            let computedNext = null;
            setBucket((prev) => {
                const nextBucket = updater({
                    bookmarked: { ...(prev.bookmarked || {}) },
                    hidden: { ...(prev.hidden || {}) },
                });
                computedNext = nextBucket;
                return nextBucket;
            });
            if (computedNext) {
                pushBatchToDb(changedKeys, computedNext);
            }
        },
        [pushBatchToDb]
    );

    const toggleBookmark = useCallback(
        (itemKey) => {
            if (!itemKey) return;
            updateBucket([itemKey], (next) => {
                if (next.bookmarked[itemKey]) {
                    delete next.bookmarked[itemKey];
                } else {
                    next.bookmarked[itemKey] = Date.now();
                }
                return next;
            });
        },
        [updateBucket]
    );

    const toggleHide = useCallback(
        (itemKey) => {
            if (!itemKey) return;
            updateBucket([itemKey], (next) => {
                if (next.hidden[itemKey]) {
                    delete next.hidden[itemKey];
                } else {
                    next.hidden[itemKey] = Date.now();
                }
                return next;
            });
        },
        [updateBucket]
    );

    const setManyBookmarked = useCallback(
        (itemKeys = [], bookmarked = true) => {
            if (!Array.isArray(itemKeys) || itemKeys.length === 0) return;
            updateBucket(itemKeys, (next) => {
                const now = Date.now();
                for (const key of itemKeys) {
                    if (!key) continue;
                    if (bookmarked) {
                        next.bookmarked[key] = now;
                    } else {
                        delete next.bookmarked[key];
                    }
                }
                return next;
            });
        },
        [updateBucket]
    );

    const setManyHidden = useCallback(
        (itemKeys = [], hidden = true) => {
            if (!Array.isArray(itemKeys) || itemKeys.length === 0) return;
            updateBucket(itemKeys, (next) => {
                const now = Date.now();
                for (const key of itemKeys) {
                    if (!key) continue;
                    if (hidden) {
                        next.hidden[key] = now;
                    } else {
                        delete next.hidden[key];
                    }
                }
                return next;
            });
        },
        [updateBucket]
    );

    const unhideItems = useCallback(
        (itemKeys = []) => setManyHidden(itemKeys, false),
        [setManyHidden]
    );

    const isBookmarked = useCallback((itemKey) => Boolean(bucket.bookmarked[itemKey]), [bucket.bookmarked]);
    const isHidden = useCallback((itemKey) => Boolean(bucket.hidden[itemKey]), [bucket.hidden]);

    const counts = useMemo(() => {
        let bookmarkedCount = 0;
        let hiddenCount = 0;
        for (const item of items) {
            const key = makeReconItemKey(item);
            if (bucket.bookmarked[key]) bookmarkedCount += 1;
            if (bucket.hidden[key]) hiddenCount += 1;
        }
        return {
            total: items.length,
            active: items.length - hiddenCount,
            bookmarked: bookmarkedCount,
            hidden: hiddenCount,
        };
    }, [items, bucket.bookmarked, bucket.hidden]);

    return {
        isBookmarked,
        isHidden,
        toggleBookmark,
        toggleHide,
        setManyBookmarked,
        setManyHidden,
        unhideItems,
        counts,
    };
};
