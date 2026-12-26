const profileService = require('../services/profile.service');

const getProfile = async (req, res) => {
    const includeCvData = req.query?.includeCvData === '1' || req.query?.includeCvData === 'true';
    const profile = await profileService.getProfile(req.user.id, req.supabase, { includeCvData });
    res.json(profile);
};

const updateProfile = async (req, res) => {
    const data = await profileService.upsertProfile(req.user.id, req.body, req.supabase);
    res.json(data);
};

module.exports = { getProfile, updateProfile };