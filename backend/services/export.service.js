'use strict';

/**
 * Public facade for JobPilot data export services.
 * Implementation is split by format under `services/export/`:
 * - `exportCommon.js`: RAM concurrency limiter, timezone & bullet helpers
 * - `sheetBuilders.js`: shared Applications / Interviews / Contacts sheet column & row mappers
 * - `excel.exporter.js`: single-domain & full workspace `.xlsx` workbooks
 * - `interviewsDocx.exporter.js`: native BiDi Hebrew/English Word `.docx` dossier
 * - `contactsVcf.exporter.js`: vCard 3.0 `.vcf` contact exporter
 */
const {
    exportApplicationsExcel,
    exportInterviewsExcel,
    exportContactsExcel,
    exportAllWorkspaceExcel,
} = require('./export/excel.exporter');
const { exportInterviewsDocx } = require('./export/interviewsDocx.exporter');
const { exportContactsVcf } = require('./export/contactsVcf.exporter');

module.exports = {
    exportApplicationsExcel,
    exportInterviewsDocx,
    exportInterviewsExcel,
    exportContactsExcel,
    exportContactsVcf,
    exportAllWorkspaceExcel,
};
