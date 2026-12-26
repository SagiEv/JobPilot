'use strict';

jest.mock('../../repositories/cvVersions.repository');
jest.mock('../../repositories/profile.repository');
jest.mock('../../utils/cvPdfParser.util');

const cvVersionsRepo = require('../../repositories/cvVersions.repository');
const profileRepo = require('../../repositories/profile.repository');
const cvPdfParser = require('../../utils/cvPdfParser.util');
const service = require('../../services/cvVersions.service');

const makeRow = (id, name, is_default = false, cv_data = {}) => ({
    id,
    user_id: 'u1',
    name,
    cv_data,
    is_default,
    source: 'manual',
    source_meta: null,
    created_at: '2026-12-17T10:00:00Z',
    updated_at: '2026-12-17T10:00:00Z',
});

describe('cvVersions.service', () => {
    beforeEach(() => jest.clearAllMocks());

    it('auto-seeds Version 1 from profile.cv_data when user has 0 versions', async () => {
        cvVersionsRepo.findAllByUser.mockResolvedValue({ data: [], error: null });
        profileRepo.findFirstProfile.mockResolvedValue({
            data: { name: 'Sagi', cv: 'Sagi_Main.pdf', cv_data: { summary: '<p>Hi</p>' } },
        });
        cvVersionsRepo.create.mockResolvedValue({
            data: makeRow('v1', 'Sagi_Main.pdf', true, { summary: '<p>Hi</p>' }),
            error: null,
        });

        const versions = await service.listVersions('u1', {});
        expect(versions).toHaveLength(1);
        expect(versions[0].name).toBe('Sagi_Main.pdf');
        expect(versions[0].isDefault).toBe(true);
    });

    it('enforces max 10 CV versions when creating a new version', async () => {
        const tenRows = Array.from({ length: 10 }, (_, i) => makeRow(`v${i}`, `CV_${i}.pdf`, i === 0));
        cvVersionsRepo.findAllByUser.mockResolvedValue({ data: tenRows, error: null });

        await expect(
            service.createVersion('u1', { name: 'CV_11.pdf', mode: 'blank' }, {})
        ).rejects.toThrow(/Maximum of 10 CV versions/);
    });

    it('allows replacing an existing version even when already at 10/10', async () => {
        const tenRows = Array.from({ length: 10 }, (_, i) => makeRow(`v${i}`, `CV_${i}.pdf`, i === 0));
        cvVersionsRepo.findAllByUser.mockResolvedValue({ data: tenRows, error: null });
        cvVersionsRepo.findById.mockResolvedValue({ data: tenRows[2], error: null });
        cvVersionsRepo.updateById.mockResolvedValue({
            data: makeRow('v2', 'Tailored_JFrog.pdf', false, { summary: '<p>New</p>' }),
            error: null,
        });

        const updated = await service.createVersion(
            'u1',
            {
                name: 'Tailored_JFrog.pdf',
                mode: 'tailored',
                cvData: { summary: '<p>New</p>' },
                replaceVersionId: 'v2',
            },
            {}
        );

        expect(updated.id).toBe('v2');
        expect(updated.name).toBe('Tailored_JFrog.pdf');
    });

    it('blocks deleting the last remaining version', async () => {
        cvVersionsRepo.findAllByUser.mockResolvedValue({
            data: [makeRow('v1', 'Main.pdf', true)],
            error: null,
        });

        await expect(service.deleteVersion('u1', 'v1', {})).rejects.toThrow(
            /Cannot delete your only CV version/
        );
    });

    it('promotes the next version when deleting the default version', async () => {
        const rows = [makeRow('v1', 'Default.pdf', true), makeRow('v2', 'Backup.pdf', false)];
        cvVersionsRepo.findAllByUser.mockResolvedValue({ data: rows, error: null });
        cvVersionsRepo.deleteById.mockResolvedValue({ error: null });
        cvVersionsRepo.findById.mockResolvedValue({ data: rows[1], error: null });
        cvVersionsRepo.clearDefaultForUser.mockResolvedValue({ error: null });
        cvVersionsRepo.updateById.mockResolvedValue({
            data: makeRow('v2', 'Backup.pdf', true),
            error: null,
        });
        profileRepo.findFirstProfile.mockResolvedValue({ data: { id: 1 } });
        profileRepo.updateProfile.mockResolvedValue({ data: { id: 1 } });

        const res = await service.deleteVersion('u1', 'v1', {});
        expect(res.deletedId).toBe('v1');
        expect(res.newDefaultId).toBe('v2');
    });

    it('imports a PDF into structured cvData sections', async () => {
        const existing = [makeRow('v1', 'Main.pdf', true)];
        cvVersionsRepo.findAllByUser.mockResolvedValue({ data: existing, error: null });
        cvPdfParser.parsePdfBuffer.mockResolvedValue({
            text: 'Alex Morgan\nalex@example.com\nSummary\nExperienced Software Engineer.\nSkills\nNode.js, Python',
        });
        cvPdfParser.parsePdfTextToCvData.mockReturnValue({
            summary: '<p>Experienced Dev</p>',
            technicalSkills: '<p>Node.js</p>',
        });
        cvPdfParser.extractPersonalInfoHints.mockReturnValue({
            name: 'Alex Morgan',
            email: 'alex@example.com',
            github: 'https://github.com/alexm',
        });
        profileRepo.findFirstProfile.mockResolvedValue({
            data: { id: 1, name: '', email: 'existing@example.com', phone: '', linkedin: '', website: '' },
        });
        profileRepo.updateProfile.mockResolvedValue({ data: { id: 1 }, error: null });
        cvVersionsRepo.create.mockResolvedValue({
            data: makeRow('v2', 'Imported.pdf', false, {
                summary: '<p>Experienced Dev</p>',
                technicalSkills: '<p>Node.js</p>',
            }),
            error: null,
        });

        const created = await service.importCvFileVersion(
            'u1',
            { buffer: Buffer.from('%PDF-1.4\nbody'), originalname: 'Imported.pdf' },
            {},
            {}
        );
        expect(created.name).toBe('Imported.pdf');
        expect(created.cvData.summary).toContain('Experienced Dev');
        expect(profileRepo.updateProfile).toHaveBeenCalledWith(
            'u1',
            { name: 'Alex Morgan', website: 'https://github.com/alexm' },
            {}
        );
        expect(created.filledProfileFields).toEqual(['Full Name', 'GitHub']);
    });

    it('auto-increments duplicate CV version names with (1), (2) while preserving file extensions', async () => {
        const existing = [
            makeRow('v1', 'Main_CV.pdf', true),
            makeRow('v2', 'Main_CV (1).pdf', false),
            makeRow('v3', 'Backend Resume', false),
        ];
        expect(service.resolveUniqueVersionName('Main_CV.pdf', existing)).toBe('Main_CV (2).pdf');
        expect(service.resolveUniqueVersionName('main_cv.pdf', existing)).toBe('main_cv (2).pdf');
        expect(service.resolveUniqueVersionName('Main_CV (1).pdf', existing)).toBe('Main_CV (2).pdf');
        expect(service.resolveUniqueVersionName('Backend Resume', existing)).toBe('Backend Resume (1)');
        expect(service.resolveUniqueVersionName('Unique_CV.pdf', existing)).toBe('Unique_CV.pdf');

        cvVersionsRepo.findAllByUser.mockResolvedValue({ data: existing, error: null });
        cvVersionsRepo.create.mockImplementation((_uid, payload) =>
            Promise.resolve({ data: makeRow('v4', payload.name, false, payload.cv_data), error: null })
        );

        const created = await service.createVersion(
            'u1',
            { name: 'Main_CV.pdf', mode: 'blank' },
            {}
        );
        expect(created.name).toBe('Main_CV (2).pdf');
        expect(cvVersionsRepo.create).toHaveBeenCalledWith(
            'u1',
            expect.objectContaining({ name: 'Main_CV (2).pdf' }),
            {}
        );
    });

    it('replaces an untouched empty Main_CV.pdf placeholder in-place when importing first CV as default', async () => {
        const placeholder = makeRow('v-placeholder', 'Main_CV.pdf', true, {
            summary: '',
            technicalSkills: '',
            education: '',
            projects: '',
            experience: '',
            additionalInformation: '',
        });
        cvVersionsRepo.findAllByUser.mockResolvedValue({ data: [placeholder], error: null });
        cvVersionsRepo.findById.mockResolvedValue({ data: placeholder, error: null });
        cvVersionsRepo.updateById.mockResolvedValue({
            data: {
                ...placeholder,
                name: 'Oren_CV.pdf',
                source: 'imported',
                cv_data: { summary: '<p>Engineer</p>' },
            },
            error: null,
        });
        cvPdfParser.parsePdfBuffer.mockResolvedValue({
            text: 'Oren Savich\nSummary\nExperienced Software Engineer.\nSkills\nJava, Python',
        });
        cvPdfParser.parsePdfTextToCvData.mockReturnValue({
            summary: '<p>Engineer</p>',
        });
        cvPdfParser.extractPersonalInfoHints.mockReturnValue({});
        profileRepo.findFirstProfile.mockResolvedValue({ data: { id: 'u1' } });
        profileRepo.updateProfile.mockResolvedValue({ data: { id: 'u1' }, error: null });

        const imported = await service.importCvFileVersion(
            'u1',
            { buffer: Buffer.from('%PDF-1.4\nbody'), originalname: 'Oren_CV.pdf', mimetype: 'application/pdf' },
            { setAsDefault: true },
            {}
        );

        expect(imported.id).toBe('v-placeholder');
        expect(imported.name).toBe('Oren_CV.pdf');
        expect(cvVersionsRepo.create).not.toHaveBeenCalled();
        expect(cvVersionsRepo.updateById).toHaveBeenCalledWith(
            'u1',
            'v-placeholder',
            expect.objectContaining({ name: 'Oren_CV.pdf', source: 'imported' }),
            {}
        );
    });

    it('rejects 1-character or gibberish names when manually creating a CV version', async () => {
        cvVersionsRepo.findAllByUser.mockResolvedValue({
            data: [makeRow('v1', 'Main_CV.pdf', true)],
            error: null,
        });

        await expect(
            service.createVersion('u1', { name: 'a', mode: 'blank' }, {})
        ).rejects.toThrow(/at least 2 characters/i);

        await expect(
            service.createVersion('u1', { name: 'x.pdf', mode: 'blank' }, {})
        ).rejects.toThrow(/at least 2 characters/i);
    });

    it('succeeds importing a valid CV file named x.pdf by assigning clean CV.pdf (and auto-incrementing duplicates)', async () => {
        cvVersionsRepo.findAllByUser.mockResolvedValue({
            data: [makeRow('v1', 'CV.pdf', true)],
            error: null,
        });
        cvVersionsRepo.create.mockImplementation(async (_uid, record) => ({
            data: makeRow('v2', record.name, record.is_default, record.cv_data),
            error: null,
        }));
        cvPdfParser.parsePdfBuffer.mockResolvedValue({
            text: 'Alex Morgan\nSummary\nExperienced Software Engineer.\nSkills\nNode.js, Python',
        });
        cvPdfParser.parsePdfTextToCvData.mockReturnValue({ summary: '<p>Experienced Dev</p>' });
        cvPdfParser.extractPersonalInfoHints.mockReturnValue({});

        const imported = await service.importCvFileVersion(
            'u1',
            { buffer: Buffer.from('%PDF-1.4\nbody'), originalname: 'x.pdf', mimetype: 'application/pdf' },
            { setAsDefault: false, fillEmptyProfile: false },
            {}
        );

        expect(imported.name).toBe('CV (1).pdf');
    });
});
