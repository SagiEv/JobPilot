'use strict';

const exportService = require('../services/export.service');
const AppError = require('../utils/AppError');

const sendExportBuffer = (res, { buffer, filename, contentType }) => {
    res.setHeader('Content-Type', contentType);
    res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
    res.setHeader('Cache-Control', 'no-store');
    res.send(buffer);
};

exports.exportApplications = async (req, res) => {
    const result = await exportService.exportApplicationsExcel(req.user.id, req.supabase);
    sendExportBuffer(res, result);
};

exports.exportInterviews = async (req, res) => {
    const format = String(req.query.format || 'docx').toLowerCase();
    if (format === 'docx') {
        const result = await exportService.exportInterviewsDocx(req.user.id, req.supabase);
        return sendExportBuffer(res, result);
    }
    if (format === 'xlsx') {
        const result = await exportService.exportInterviewsExcel(req.user.id, req.supabase);
        return sendExportBuffer(res, result);
    }
    throw new AppError('Unsupported format. Use format=docx or format=xlsx.', 400);
};

exports.exportContacts = async (req, res) => {
    const format = String(req.query.format || 'xlsx').toLowerCase();
    if (format === 'xlsx') {
        const result = await exportService.exportContactsExcel(req.user.id, req.supabase);
        return sendExportBuffer(res, result);
    }
    if (format === 'vcf') {
        const result = await exportService.exportContactsVcf(req.user.id, req.supabase);
        return sendExportBuffer(res, result);
    }
    throw new AppError('Unsupported format. Use format=xlsx or format=vcf.', 400);
};

exports.exportAll = async (req, res) => {
    const result = await exportService.exportAllWorkspaceExcel(req.user.id, req.supabase);
    sendExportBuffer(res, result);
};
