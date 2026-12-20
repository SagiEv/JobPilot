const csvService = require('../services/csv.service');
const AppError = require('../utils/AppError');

exports.uploadAndParse = async (req, res) => {
    if (!req.file) {
        throw new AppError('No file provided', 400);
    }

    const type = req.body?.type || req.query?.type || '';
    const { records, headers, parseWarning, timezone, analysis } = await csvService.processUploadedCsv(
        req.file.buffer,
        req.user?.id,
        req.supabase,
        {
            filename: req.file.originalname,
            type,
        }
    );

    res.json({
        success: true,
        filename: req.file.originalname,
        headers,
        rowCount: records.length,
        data: records,
        timezone,
        analysis: analysis || undefined,
        warning: parseWarning || undefined,
    });
};
