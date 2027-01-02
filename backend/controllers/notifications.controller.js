const notificationsService = require('../services/notifications.service');

const getAll = async (req, res) => {
    const data = await notificationsService.getNotifications(req.user.id, req.supabase);
    res.json(data);
};

const getUnreadCount = async (req, res) => {
    const count = await notificationsService.getUnreadCount(req.user.id, req.supabase);
    res.json({ count });
};

const markRead = async (req, res) => {
    const result = await notificationsService.markAsRead(req.user.id, req.params.id, req.supabase);
    res.json(result);
};

const markAllRead = async (req, res) => {
    const result = await notificationsService.markAllAsRead(req.user.id, req.supabase);
    res.json(result);
};

const revertNotification = async (req, res) => {
    const result = await notificationsService.revertNotification(
        req.user.id,
        req.params.id,
        req.supabase,
        { scope: req.body?.scope }
    );
    res.json(result);
};

const unrevertNotification = async (req, res) => {
    const result = await notificationsService.unrevertNotification(req.user.id, req.params.id, req.supabase);
    res.json(result);
};

const dismissSuggestion = async (req, res) => {
    const result = await notificationsService.dismissSuggestion(req.user.id, req.params.id, req.supabase);
    res.json(result);
};

const acceptSuggestion = async (req, res) => {
    const result = await notificationsService.acceptSuggestion(
        req.user.id,
        req.params.id,
        {
            applicationId: req.body?.applicationId,
            updateStatus: req.body?.updateStatus,
        },
        req.supabase
    );
    res.json(result);
};

module.exports = {
    getAll,
    getUnreadCount,
    markRead,
    markAllRead,
    revertNotification,
    unrevertNotification,
    dismissSuggestion,
    acceptSuggestion,
};
