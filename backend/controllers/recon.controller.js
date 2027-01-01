'use strict';

const reconService = require('../services/recon.service');

const getSources = async (req, res) => {
    const result = await reconService.getAvailableSources({
        userId: req.user.id,
        supabase: req.supabase,
    });
    res.json(result);
};

const suggest = async (req, res) => {
    const parsed = req.validatedQuery || {};
    const q = String(parsed.q ?? req.query?.q ?? '').trim();
    const limit = Math.max(1, Math.min(25, Number(parsed.limit ?? req.query?.limit) || 10));
    const rawSources =
        parsed.sources !== undefined
            ? parsed.sources
            : req.query?.sources
                ? String(req.query.sources).split(',').map((s) => s.trim()).filter(Boolean)
                : null;

    if (q.length < 1) {
        return res.json({ query: '', sources: {}, suggestions: [] });
    }

    const result = await reconService.suggestCompanies({
        userId: req.user.id,
        supabase: req.supabase,
        query: q,
        sources: rawSources,
        limit,
    });

    // Short client-side cache so backspacing/retyping stays instant
    res.set('Cache-Control', 'private, max-age=300');
    return res.json(result);
};

const gather = async (req, res) => {
    const userId = req.user.id;
    const {
        applicationId,
        roleTitle,
        jobInfo,
        targets,
        forceRefresh,
        startPage,
        maxPages,
    } = req.body;

    const result = await reconService.gatherInterviews({
        userId,
        supabase: req.supabase,
        applicationId,
        roleTitle,
        jobInfo,
        targets,
        forceRefresh,
        startPage,
        maxPages,
    });

    return res.json(result);
};

const getCuration = async (req, res) => {
    const userId = req.user.id;
    const scopeKey = req.validatedQuery?.scopeKey || String(req.query?.scopeKey || '').trim();
    const result = await reconService.getCurationState({
        userId,
        scopeKey,
        supabase: req.supabase,
    });
    return res.json(result);
};

const updateCuration = async (req, res) => {
    const userId = req.user.id;
    const { scopeKey, items } = req.body;
    const result = await reconService.updateCurationState({
        userId,
        scopeKey,
        items,
        supabase: req.supabase,
    });
    return res.json(result);
};

module.exports = {
    getSources,
    suggest,
    gather,
    getCuration,
    updateCuration,
};

