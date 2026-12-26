const applicationService = require('../services/applications.service');
const AppError = require('../utils/AppError');

const getAll = async (req, res) => {
    const userId = req.user.id;
    const slimArchived = String(req.query?.slim || '').toLowerCase() === 'archived';
    const data = slimArchived
        ? await applicationService.getAllApplications(userId, req.supabase, { slimArchived: true })
        : await applicationService.getAllApplications(userId, req.supabase);
    res.json(data);
};

const getById = async (req, res) => {
    const userId = req.user.id;
    const data = await applicationService.getApplicationById(userId, req.params.id, req.supabase);
    res.json(data);
};

const create = async (req, res) => {
    const userId = req.user.id;
    const data = await applicationService.createApplication(userId, { ...req.body }, req.supabase);
    res.json(data);
};

const update = async (req, res) => {
    const userId = req.user.id;
    const data = await applicationService.updateApplication(userId, req.params.id, req.body, req.supabase);
    res.json(data);
};

const remove = async (req, res) => {
    const userId = req.user.id;
    const result = await applicationService.deleteApplication(userId, req.params.id, req.supabase);
    res.json(result);
};

const analyzeFit = async (req, res) => {
    const userId = req.user.id;
    const result = await applicationService.reanalyzeApplicationFit(userId, req.params.id, req.supabase);
    res.json(result);
};

const bulkCreate = async (req, res) => {
    const userId = req.user.id;
    const apps = Array.isArray(req.body?.applications) ? req.body.applications : [];
    const updates = Array.isArray(req.body?.updates) ? req.body.updates : [];
    const result = await applicationService.bulkCreateApplications(userId, apps, req.supabase, updates);
    res.json(result);
};

const getAnalyticsMetrics = async (req, res) => {
    const userId = req.user.id;
    const result = await applicationService.getAnalyticsMetrics(userId, req.supabase);
    res.json(result);
};

const getDailyStats = async (req, res) => {
    const userId = req.user.id;
    const { start, end } = req.query;
    if (!start || !end) {
        throw new AppError("Missing start or end query parameters", 400);
    }
    const stats = await applicationService.getDailyStats(userId, start, end, req.supabase);
    res.json(stats);
};

module.exports = {
    getAll,
    getById,
    create,
    update,
    remove,
    analyzeFit,
    bulkCreate,
    getAnalyticsMetrics,
    getDailyStats
};