import { getAccessToken } from './apiClient';
import {
    CORE_INITIAL_QUERIES,
    BACKGROUND_INITIAL_QUERIES,
    TAB_PREFETCH_QUERIES,
} from '../queries/queryDefinitions';

/**
 * Prefetches core Dashboard/Applications queries first, followed by secondary
 * dashboard feeds. Auth callers invoke this without awaiting so the Dashboard
 * renders immediately while React Query deduplicates in-flight fetches.
 */
export const prefetchInitialData = async (queryClient) => {
    if (!queryClient || !getAccessToken()) return;

    // Prioritize core dashboard & tracker queries first in the browser connection queue
    const corePromise = Promise.allSettled(
        CORE_INITIAL_QUERIES.map((query) => queryClient.prefetchQuery(query))
    );

    // Warm secondary dashboard feeds right behind them without blocking callers
    void Promise.allSettled(
        BACKGROUND_INITIAL_QUERIES.map((query) => queryClient.prefetchQuery(query))
    );

    await corePromise;
};

/**
 * Prefetches data for a target sidebar tab on hover/focus intent.
 */
export const prefetchTabData = (queryClient, tabId) => {
    if (!queryClient || !getAccessToken()) return;
    const queries = TAB_PREFETCH_QUERIES[tabId];
    if (!queries?.length) return;
    Promise.allSettled(queries.map((query) => queryClient.prefetchQuery(query)));
};
