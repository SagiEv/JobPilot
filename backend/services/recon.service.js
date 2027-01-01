'use strict';

const { getAdapter, listAdapters, isAdapterAvailable, listAvailableAdapters } = require('../utils/recon/reconRegistry');
const { scoreReconItems } = require('../utils/recon/relevanceScorer');
const { DEFAULT_TIMEZONE, sanitizeTimezone } = require('../utils/timezone.util');
const applicationService = require('./applications.service');
const settingsRepository = require('../repositories/settings.repository');
const reconRepository = require('../repositories/recon.repository');
const AppError = require('../utils/AppError');

const RECON_UNAVAILABLE_CODE = 'RECON_SOURCE_UNAVAILABLE';
const DEFAULT_UNAVAILABLE_MESSAGE =
    'Company Intel search is currently only available for Israel timezone users. Global sources are coming soon.';

const resolveUserTimezone = async (
    { userId, supabase, timezone } = {},
    { settingsRepo = settingsRepository } = {}
) => {
    if (typeof timezone === 'string' && timezone.trim()) {
        return sanitizeTimezone(timezone, DEFAULT_TIMEZONE);
    }
    if (!userId || !supabase || !settingsRepo || typeof settingsRepo.findSettings !== 'function') {
        return DEFAULT_TIMEZONE;
    }
    try {
        const { data } = await settingsRepo.findSettings(userId, supabase);
        return sanitizeTimezone(data?.timezone, DEFAULT_TIMEZONE);
    } catch {
        return DEFAULT_TIMEZONE;
    }
};

const getAvailableSources = async (
    { userId, supabase, timezone } = {},
    { registry, settingsRepo = settingsRepository } = {}
) => {
    const resolvedTimezone = await resolveUserTimezone({ userId, supabase, timezone }, { settingsRepo });
    const context = { timezone: resolvedTimezone };
    const allAdapters = listAdapters(null, registry);

    const sources = [];
    const unavailableSources = [];

    for (const adapter of allAdapters) {
        if (isAdapterAvailable(adapter, context)) {
            sources.push({
                name: adapter.name,
                label: adapter.label || adapter.name,
                region: adapter.region || 'global',
                catalog: typeof adapter.getCatalogMeta === 'function' ? adapter.getCatalogMeta() : null,
            });
        } else {
            unavailableSources.push({
                name: adapter.name,
                label: adapter.label || adapter.name,
                region: adapter.region || 'regional',
                reason: adapter.unavailableReason || DEFAULT_UNAVAILABLE_MESSAGE,
            });
        }
    }

    return {
        timezone: resolvedTimezone,
        hasAvailableSources: sources.length > 0,
        sources,
        unavailableSources,
    };
};

const suggestCompanies = async (
    { userId, supabase, timezone, query, sources = null, limit = 10 } = {},
    { registry, settingsRepo = settingsRepository } = {}
) => {
    const cleanQuery = String(query || '').trim();
    const safeLimit = Math.max(1, Math.min(25, Number(limit) || 10));

    const resolvedTimezone = await resolveUserTimezone({ userId, supabase, timezone }, { settingsRepo });
    const allRequestedAdapters = listAdapters(sources, registry);
    const adapters = listAvailableAdapters(sources, { timezone: resolvedTimezone }, registry);

    if (allRequestedAdapters.length > 0 && adapters.length === 0) {
        throw new AppError(DEFAULT_UNAVAILABLE_MESSAGE, 403, RECON_UNAVAILABLE_CODE);
    }

    if (!cleanQuery || cleanQuery.length < 1 || adapters.length === 0) {
        return {
            query: cleanQuery,
            sources: {},
            suggestions: [],
        };
    }

    const settled = await Promise.allSettled(
        adapters.map(async (adapter) => {
            const list = await adapter.suggestCompanies(cleanQuery, { limit: safeLimit });
            return { adapter, list };
        })
    );

    const sourceStatus = {};
    const suggestions = [];

    settled.forEach((result, idx) => {
        const adapter = adapters[idx];
        if (result.status === 'fulfilled') {
            const meta = typeof adapter.getCatalogMeta === 'function' ? adapter.getCatalogMeta() : null;
            sourceStatus[adapter.name] = {
                status: 'ok',
                count: result.value.list.length,
                catalogCount: meta?.count ?? null,
                catalogAgeMs: meta?.ageMs ?? null,
                error: null,
            };
            suggestions.push(...result.value.list);
        } else {
            sourceStatus[adapter.name] = {
                status: 'error',
                count: 0,
                error: result.reason?.message || 'Suggestion lookup failed',
            };
        }
    });

    suggestions.sort((a, b) => (b.matchScore || 0) - (a.matchScore || 0));

    return {
        query: cleanQuery,
        sources: sourceStatus,
        suggestions: suggestions.slice(0, safeLimit),
    };
};

const gatherInterviews = async (
    {
        userId,
        supabase,
        timezone,
        applicationId = null,
        roleTitle = '',
        jobInfo = '',
        targets = [],
        forceRefresh = false,
        startPage = 1,
        maxPages = 20,
    } = {},
    { registry, appService = applicationService, settingsRepo = settingsRepository } = {}
) => {
    const resolvedTimezone = await resolveUserTimezone({ userId, supabase, timezone }, { settingsRepo });
    const availabilityContext = { timezone: resolvedTimezone };

    for (const target of targets) {
        const adapter = getAdapter(target.source || 'theworker', registry);
        if (!adapter) {
            throw new AppError(`Unsupported recon source: ${target.source}`, 400);
        }
        if (!isAdapterAvailable(adapter, availabilityContext)) {
            throw new AppError(
                adapter.unavailableReason || DEFAULT_UNAVAILABLE_MESSAGE,
                403,
                RECON_UNAVAILABLE_CODE
            );
        }
    }

    let resolvedRoleTitle = String(roleTitle || '').trim();
    let resolvedJobInfo = String(jobInfo || '').trim();
    let linkedApplication = null;

    if (applicationId !== null && applicationId !== undefined && userId && supabase) {
        try {
            const app = await appService.getApplicationById(userId, applicationId, supabase);
            if (app) {
                const appCompany = app.company || app.COMPANY || '';
                const appRole = app.role_id || app.ROLE_ID || '';
                const appStatus = app.status || app.STATUS || '';
                const appInfo = app.info || app.INFO || '';
                linkedApplication = {
                    id: app.id,
                    company: appCompany,
                    role: appRole,
                    status: appStatus,
                };
                if (!resolvedRoleTitle && appRole) {
                    resolvedRoleTitle = String(appRole).trim();
                }
                if (!resolvedJobInfo && appInfo) {
                    resolvedJobInfo = String(appInfo).trim();
                }
            }
        } catch (err) {
            // Do not fail recon if application lookup misses (e.g. deleted app); fall back to passed context
            console.warn('[ReconService] Optional application context lookup failed:', err.message);
        }
    }

    const settled = await Promise.allSettled(
        targets.map(async (target) => {
            const adapter = getAdapter(target.source || 'theworker', registry);
            if (!adapter) {
                throw new AppError(`Unsupported recon source: ${target.source}`, 400);
            }
            const targetStart = target.startPage || startPage;
            const res = await adapter.fetchInterviews(target, {
                startPage: targetStart,
                maxPages,
                forceRefresh,
            });
            return { target, adapter, res };
        })
    );

    const sourcesSummary = {};
    const targetResults = [];
    const seenKeys = new Set();
    const rawItems = [];

    settled.forEach((outcome, idx) => {
        const target = targets[idx];
        const sourceName = String(target.source || 'theworker').toLowerCase();

        if (!sourcesSummary[sourceName]) {
            sourcesSummary[sourceName] = {
                status: 'ok',
                pagesFetched: 0,
                hasMorePages: false,
                nextPage: null,
                cached: true,
                count: 0,
                error: null,
            };
        }

        if (outcome.status === 'fulfilled') {
            const { res } = outcome.value;
            let uniqueAdded = 0;
            for (const item of res.items || []) {
                const key = `${item.source}:${item.externalId}`;
                if (seenKeys.has(key)) continue;
                seenKeys.add(key);
                rawItems.push(item);
                uniqueAdded += 1;
            }

            sourcesSummary[sourceName].pagesFetched += res.pagesFetched || 0;
            sourcesSummary[sourceName].count += uniqueAdded;
            sourcesSummary[sourceName].cached = sourcesSummary[sourceName].cached && Boolean(res.cached);
            if (res.hasMorePages) {
                sourcesSummary[sourceName].hasMorePages = true;
                sourcesSummary[sourceName].nextPage = res.nextPage;
            }

            targetResults.push({
                source: sourceName,
                sourceId: res.sourceId || target.sourceId,
                displayName: res.companyDisplay || target.displayName || target.sourceId,
                status: 'ok',
                count: uniqueAdded,
                pagesFetched: res.pagesFetched || 0,
                hasMorePages: Boolean(res.hasMorePages),
                nextPage: res.nextPage || null,
                cached: Boolean(res.cached),
                error: null,
            });
        } else {
            const message = outcome.reason?.message || 'Failed to gather interviews';
            sourcesSummary[sourceName].cached = false;
            if (sourcesSummary[sourceName].count === 0) {
                sourcesSummary[sourceName].status = 'error';
                sourcesSummary[sourceName].error = message;
            } else {
                sourcesSummary[sourceName].status = 'partial';
                sourcesSummary[sourceName].error = message;
            }

            targetResults.push({
                source: sourceName,
                sourceId: target.sourceId,
                displayName: target.displayName || target.sourceId,
                status: 'error',
                count: 0,
                pagesFetched: 0,
                hasMorePages: false,
                nextPage: null,
                cached: false,
                error: message,
            });
        }
    });

    const scored = scoreReconItems(rawItems, {
        roleTitle: resolvedRoleTitle,
        jobInfo: resolvedJobInfo,
    });

    return {
        linkedApplication,
        scoringContext: scored.scoringContext,
        sources: sourcesSummary,
        targetResults,
        totalCount: scored.items.length,
        items: scored.items,
    };
};

const getCurationState = async ({ userId, scopeKey, supabase } = {}, { repo = reconRepository } = {}) => {
    const { data, error } = await repo.findStatesByUserAndScope(userId, scopeKey, supabase);
    if (error) {
        throw new AppError(error.message || 'Failed to load curation state', 500);
    }

    const bookmarked = {};
    const hidden = {};
    for (const row of data || []) {
        const key = `${row.source || 'theworker'}:${row.external_id}`;
        const ts = row.updated_at ? Date.parse(row.updated_at) || Date.now() : Date.now();
        if (row.starred) bookmarked[key] = ts;
        if (row.hidden) hidden[key] = ts;
    }

    return { scopeKey, bookmarked, hidden };
};

const updateCurationState = async (
    { userId, scopeKey, items = [], supabase } = {},
    { repo = reconRepository } = {}
) => {
    const nowIso = new Date().toISOString();
    const toUpsert = [];
    const toDeleteBySource = new Map();

    // Deduplicate batch by (source, externalId) — last entry wins
    const latestByKey = new Map();
    for (const item of items) {
        const key = `${item.source}:${item.externalId}`;
        latestByKey.set(key, item);
    }

    for (const item of latestByKey.values()) {
        if (item.starred || item.hidden) {
            toUpsert.push({
                user_id: userId,
                scope_key: scopeKey,
                source: item.source,
                external_id: item.externalId,
                starred: Boolean(item.starred),
                hidden: Boolean(item.hidden),
                updated_at: nowIso,
            });
        } else {
            if (!toDeleteBySource.has(item.source)) {
                toDeleteBySource.set(item.source, []);
            }
            toDeleteBySource.get(item.source).push(item.externalId);
        }
    }

    if (toUpsert.length > 0) {
        const { error } = await repo.upsertStates(toUpsert, supabase);
        if (error) {
            throw new AppError(error.message || 'Failed to save curation state', 500);
        }
    }

    let deletedCount = 0;
    for (const [source, ids] of toDeleteBySource.entries()) {
        const { error } = await repo.deleteClearedStates(userId, scopeKey, source, ids, supabase);
        if (error) {
            throw new AppError(error.message || 'Failed to clear curation state', 500);
        }
        deletedCount += ids.length;
    }

    return {
        ok: true,
        scopeKey,
        updated: toUpsert.length,
        deleted: deletedCount,
    };
};

module.exports = {
    RECON_UNAVAILABLE_CODE,
    resolveUserTimezone,
    getAvailableSources,
    suggestCompanies,
    gatherInterviews,
    getCurationState,
    updateCurationState,
};
