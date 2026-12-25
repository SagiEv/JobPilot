const settingsService = require('../services/settings.service');

exports.getSettings = async (req, res) => {
    const data = await settingsService.getSettings(req.user.id, req.supabase);
    res.json(data);
};

exports.putSettings = async (req, res) => {
    const data = await settingsService.saveSettings(req.user.id, req.body, req.supabase);
    res.json(data);
};

exports.testSmtpConnection = async (req, res) => {
    const result = await settingsService.testSmtpConnection(req.user.id, req.body, req.supabase);
    res.json(result);
};

exports.getEmailLogs = async (req, res) => {
    const logs = await settingsService.getEmailLogs(req.user.id, req.query.limit, req.supabase);
    res.json(logs);
};

exports.testAiToken = async (req, res) => {
    const result = await settingsService.testAiToken(req.user.id, req.body?.provider, req.supabase);
    res.json(result);
};
