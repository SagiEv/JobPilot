'use strict';

jest.mock('../../repositories/experience.repository');
jest.mock('../../services/embedding.service', () => ({
    getEmbedding: jest.fn().mockResolvedValue([0.7, 0.8]),
}));
const experienceRepository = require('../../repositories/experience.repository');
const { getEmbedding } = require('../../services/embedding.service');
const experienceService = require('../../services/experience.service');
const { buildProject } = require('../helpers/factories');

describe('experience.service', () => {
    beforeEach(() => jest.clearAllMocks());

    describe('getAllProjects', () => {
        it('should return data', async () => {
            const projects = [buildProject()];
            experienceRepository.findAllProjects.mockResolvedValue({ data: projects, error: null });
            const result = await experienceService.getAllProjects('user-123');
            expect(result).toEqual(projects);
        });

        it('should throw on error', async () => {
            experienceRepository.findAllProjects.mockResolvedValue({ data: null, error: { message: 'fail' } });
            await expect(experienceService.getAllProjects('u')).rejects.toThrow('fail');
        });
    });

    describe('createProject', () => {
        it('should return new project', async () => {
            const project = buildProject({ id: 5 });
            experienceRepository.createProject.mockResolvedValue({ data: project, error: null });
            const result = await experienceService.createProject('user-123', { title: 'New' });
            expect(result).toEqual(project);
        });

        it('should wrap DB error in AppError while preserving code and details', async () => {
            const rawErr = { message: 'DB constraint', code: '23505', details: 'unique' };
            experienceRepository.createProject.mockResolvedValue({ data: null, error: rawErr });
            await expect(experienceService.createProject('u', {})).rejects.toMatchObject({
                name: 'AppError',
                message: 'DB constraint',
                status: 400,
                code: '23505',
                details: 'unique',
            });
        });
    });

    describe('updateProject', () => {
        it('should return updated project and re-embed using tenant-scoped findProjectById', async () => {
            const updated = buildProject({ title: 'Updated' });
            experienceRepository.findProjectById.mockResolvedValue({
                data: { id: 1, name: 'OldName', tech: 'Node.js', bullets: ['API'] },
                error: null,
            });
            experienceRepository.updateProject.mockResolvedValue({ data: updated, error: null });
            const result = await experienceService.updateProject('user-123', 1, { name: 'Updated' });
            expect(experienceRepository.findProjectById).toHaveBeenCalledWith('user-123', 1, undefined);
            expect(getEmbedding).toHaveBeenCalledWith('Updated API Node.js');
            expect(experienceRepository.updateProject).toHaveBeenCalledWith(
                'user-123',
                1,
                expect.objectContaining({ name: 'Updated', embedding: [0.7, 0.8] }),
                undefined
            );
            expect(result.title).toBe('Updated');
        });

        it('should throw on error', async () => {
            experienceRepository.updateProject.mockResolvedValue({ data: null, error: { message: 'fail' } });
            await expect(experienceService.updateProject('u', 1, {})).rejects.toThrow('fail');
        });
    });

    describe('deleteProject', () => {
        it('should return { success: true }', async () => {
            experienceRepository.removeProject.mockResolvedValue({ error: null });
            const result = await experienceService.deleteProject('user-123', 1);
            expect(result).toEqual({ success: true });
        });

        it('should throw on error', async () => {
            experienceRepository.removeProject.mockResolvedValue({ error: { message: 'fail' } });
            await expect(experienceService.deleteProject('u', 1)).rejects.toThrow('fail');
        });
    });
});
