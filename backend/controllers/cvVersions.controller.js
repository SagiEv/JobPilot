'use strict';

const cvVersionsService = require('../services/cvVersions.service');

const listVersions = async (req, res) => {
    const versions = await cvVersionsService.listVersions(req.user.id, req.supabase);
    res.json({
        versions,
        maxVersions: cvVersionsService.MAX_CV_VERSIONS,
    });
};

const createVersion = async (req, res) => {
    const version = await cvVersionsService.createVersion(req.user.id, req.body, req.supabase);
    res.status(201).json(version);
};

const importPdfVersion = async (req, res) => {
    const version = await cvVersionsService.importPdfVersion(
        req.user.id,
        req.file,
        req.body || {},
        req.supabase
    );
    res.status(201).json(version);
};

const importCvFileVersion = async (req, res) => {
    const version = await cvVersionsService.importCvFileVersion(
        req.user.id,
        req.file,
        req.body || {},
        req.supabase
    );
    res.status(201).json(version);
};

const updateVersion = async (req, res) => {
    const version = await cvVersionsService.updateVersion(
        req.user.id,
        req.params.id,
        req.body,
        req.supabase
    );
    res.json(version);
};

const setDefaultVersion = async (req, res) => {
    const version = await cvVersionsService.setDefaultVersion(
        req.user.id,
        req.params.id,
        req.supabase
    );
    res.json(version);
};

const deleteVersion = async (req, res) => {
    const result = await cvVersionsService.deleteVersion(
        req.user.id,
        req.params.id,
        req.supabase
    );
    res.json(result);
};

module.exports = {
    listVersions,
    createVersion,
    importPdfVersion,
    importCvFileVersion,
    updateVersion,
    setDefaultVersion,
    deleteVersion,
};
