'use strict';

const XLSX = require('xlsx');
const csvService = require('../../services/csv.service');

jest.mock('../../services/settings.service', () => ({
    getSettings: jest.fn().mockResolvedValue({ timezone: 'Asia/Jerusalem' }),
}));

const settingsService = require('../../services/settings.service');

describe('csv.service', () => {
    beforeEach(() => {
        jest.clearAllMocks();
        settingsService.getSettings.mockResolvedValue({ timezone: 'Asia/Jerusalem' });
    });

    it('auto-matches standard application CSV headers and normalizes dates in Israel format', async () => {
        const csv = 'COMPANY,ROLE_ID,DATE,STATUS,STAGE\nGoogle,SWE,20/12/2026,Applied,\nMeta,Backend,05/08/2026,Interviewing,Technical';
        const result = await csvService.processUploadedCsv(
            Buffer.from(csv),
            'user-1',
            {},
            { filename: 'apps.csv', type: 'applications' }
        );

        expect(result.analysis.needsManualMapping).toBe(false);
        expect(result.analysis.autoMapping).toMatchObject({
            COMPANY: 'COMPANY',
            ROLE_ID: 'ROLE_ID',
            DATE: 'DATE',
            STATUS: 'STATUS',
            STAGE: 'STAGE',
        });
        expect(result.records[0].DATE).toBe('2026-12-20');
        expect(result.records[1].DATE).toBe('2026-08-05');
    });

    it('triggers manual column mapping when headers are custom but data plausibly represents applications', async () => {
        const csv = 'Where,What,When,State\nGoogle,Frontend Engineer,15/11/2026,Applied\nWix,Fullstack Dev,18/11/2026,Rejected';
        const result = await csvService.processUploadedCsv(
            Buffer.from(csv),
            'user-1',
            {},
            { filename: 'custom.csv', type: 'applications' }
        );

        expect(result.analysis.needsManualMapping).toBe(true);
        expect(result.analysis.unmatchedMandatory).toEqual(expect.arrayContaining(['COMPANY', 'ROLE_ID', 'DATE']));
        expect(result.headers).toEqual(['Where', 'What', 'When', 'State']);
        expect(result.records).toHaveLength(2);
    });

    it('rejects a food menu CSV with no date column', async () => {
        const foodMenuCsv = 'Dish,Category,Price,Calories\nMargherita Pizza,Main,$14.50,820\nCaesar Salad,Starter,$9.00,340\nTiramisu,Dessert,$7.50,480';
        await expect(
            csvService.processUploadedCsv(
                Buffer.from(foodMenuCsv),
                'user-1',
                {},
                { filename: 'menu.csv', type: 'applications' }
            )
        ).rejects.toThrow(/no valid date column/i);
    });

    it('rejects a food menu / expense sheet even if it includes a date column', async () => {
        const menuWithDates = 'Dish,Category,Price,AddedOn\nMargherita Pizza,Main Course,$14.50,20/12/2026\nCaesar Salad,Appetizer,$9.00,19/12/2026\nTiramisu,Dessert,$7.50,18/12/2026';
        await expect(
            csvService.processUploadedCsv(
                Buffer.from(menuWithDates),
                'user-1',
                {},
                { filename: 'menu-dated.csv', type: 'applications' }
            )
        ).rejects.toThrow(/doesn't appear to contain job applications/i);
    });

    it('parses .xlsx Excel workbooks cleanly and handles missing optional columns like Stage/Fit', async () => {
        const wb = XLSX.utils.book_new();
        const ws = XLSX.utils.aoa_to_sheet([
            ['Company', 'Job Title', 'Applied Date', 'Status'],
            ['Monday.com', 'Fullstack Engineer', '14/12/2026', 'Applied'],
            ['Wiz', 'Backend Engineer', '18/12/2026', 'Interviewing'],
        ]);
        XLSX.utils.book_append_sheet(wb, ws, 'Applications');
        const buffer = XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' });

        const result = await csvService.processUploadedCsv(
            buffer,
            'user-1',
            {},
            { filename: 'jobs.xlsx', type: 'applications' }
        );

        expect(result.analysis.needsManualMapping).toBe(false);
        expect(result.records).toHaveLength(2);
        expect(result.records[0]['Applied Date']).toBe('2026-12-14');
        expect(result.records[1]['Company']).toBe('Wiz');
    });

    it('parses legacy .xls Excel workbooks cleanly', async () => {
        const wb = XLSX.utils.book_new();
        const ws = XLSX.utils.aoa_to_sheet([
            ['Firm', 'Role', 'When', 'Outcome'],
            ['Apple', 'iOS Developer', '10/12/2026', 'Applied'],
            ['Nvidia', 'ML Engineer', '12/12/2026', 'Rejected'],
        ]);
        XLSX.utils.book_append_sheet(wb, ws, 'Sheet1');
        const buffer = XLSX.write(wb, { type: 'buffer', bookType: 'biff8' });

        const result = await csvService.processUploadedCsv(
            buffer,
            'user-1',
            {},
            { filename: 'legacy.xls', type: 'applications' }
        );

        expect(result.analysis.needsManualMapping).toBe(true);
        expect(result.records).toHaveLength(2);
        expect(result.headers).toEqual(['Firm', 'Role', 'When', 'Outcome']);
    });

    it('does not block Contacts CSV uploads (type !== applications)', async () => {
        const contactsCsv = 'Name,Company,Email\nAlice,Google,alice@example.com';
        const result = await csvService.processUploadedCsv(
            Buffer.from(contactsCsv),
            'user-1',
            {},
            { filename: 'contacts.csv', type: 'network' }
        );

        expect(result.analysis).toBeNull();
        expect(result.records).toHaveLength(1);
    });
});
