const eventsService = require('../services/events.service');

// Strip internal email-sync tracking columns so public API callers cannot forge
// `source: 'email_auto'` or spoof another event's `external_uid`.
const stripInternalEventFields = (body) => {
    if (!body || typeof body !== 'object') return body;
    const {
        source: _source,
        external_uid: _externalUid,
        externalUid: _externalUidCamel,
        source_email_message_id: _sourceMsgId,
        ...clean
    } = body;
    return clean;
};

const getAll = async (req, res) => {
    const data = await eventsService.getAllEvents(req.user.id, req.supabase);
    res.json(data);
};

const create = async (req, res) => {
    const data = await eventsService.createEvent(req.user.id, stripInternalEventFields(req.body), req.supabase);
    res.json(data);
};

const update = async (req, res) => {
    const data = await eventsService.updateEvent(req.user.id, req.params.id, stripInternalEventFields(req.body), req.supabase);
    res.json(data);
};

const remove = async (req, res) => {
    const result = await eventsService.deleteEvent(req.user.id, req.params.id, req.supabase);
    res.json(result);
};

module.exports = { getAll, create, update, remove };
