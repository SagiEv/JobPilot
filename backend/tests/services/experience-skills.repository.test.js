'use strict';

jest.mock('../../services/embedding.service', () => ({
    getEmbedding: jest.fn().mockResolvedValue([0.1, 0.2, 0.3]),
}));

const { getEmbedding } = require('../../services/embedding.service');
const experienceService = require('../../services/experience.service');
const skillsService = require('../../services/skills.service');
const experienceRepo = require('../../repositories/experience.repository');
const skillsRepo = require('../../repositories/skills.repository');

const makeMockClient = (returnedRow) => {
    const single = jest.fn().mockResolvedValue({ data: returnedRow, error: null });
    const select = jest.fn().mockReturnValue({ single });
    const eq2 = jest.fn().mockReturnValue({ select, single });
    const eq1 = jest.fn().mockReturnValue({ eq: eq2, single, select });
    const insert = jest.fn().mockReturnValue({ select });
    const update = jest.fn().mockReturnValue({ eq: eq1 });
    const del = jest.fn().mockReturnValue({ eq: eq1 });
    const from = jest.fn().mockReturnValue({
        select: jest.fn().mockReturnValue({ eq: eq1 }),
        insert,
        update,
        delete: del,
    });
    return { from, insert, update, del, eq1, eq2 };
};

describe('experience & skills services + repositories — embedding in service layer & tenant-scoped persistence', () => {
    beforeEach(() => {
        jest.clearAllMocks();
    });

    it('buildProjectEmbeddingText extracts real DB columns (name, bullets, tech)', () => {
        const text = experienceService.buildProjectEmbeddingText({
            name: 'TubeFlow',
            tech: 'React, Node.js',
            bullets: ['Built pipeline', 'Added webhook'],
        });
        expect(text).toBe('TubeFlow Built pipeline Added webhook React, Node.js');
    });

    it('experienceService.createProject generates embedding in service layer and passes it to repository', async () => {
        const client = makeMockClient({ id: 1, name: 'TubeFlow' });
        const res = await experienceService.createProject(
            'user-1',
            { name: 'TubeFlow', tech: 'React', bullets: ['Fast UI'] },
            client
        );

        expect(getEmbedding).toHaveBeenCalledWith('TubeFlow Fast UI React');
        expect(client.from).toHaveBeenCalledWith('projects');
        expect(client.insert).toHaveBeenCalledWith(
            expect.objectContaining({
                user_id: 'user-1',
                name: 'TubeFlow',
                embedding: [0.1, 0.2, 0.3],
            })
        );
        expect(res.id).toBe(1);
    });

    it('skillsService.createSkill generates embedding in service layer and passes it to repository', async () => {
        const client = makeMockClient({ id: 10, name: 'PostgreSQL' });
        const res = await skillsService.createSkill(
            'user-1',
            { name: 'PostgreSQL', category: 'Database', level: 'Advanced' },
            client
        );

        expect(getEmbedding).toHaveBeenCalledWith('PostgreSQL Database Advanced');
        expect(client.from).toHaveBeenCalledWith('skills');
        expect(client.insert).toHaveBeenCalledWith([
            expect.objectContaining({
                user_id: 'user-1',
                name: 'PostgreSQL',
                embedding: [0.1, 0.2, 0.3],
            }),
        ]);
        expect(res.id).toBe(10);
    });

    it('repositories stay pure DB persistence without calling embedding service and scope findById by user_id', async () => {
        const client = makeMockClient({ id: 7, name: 'Redis' });

        await skillsRepo.findById('user-1', 7, client);
        expect(client.eq1).toHaveBeenCalledWith('id', 7);
        expect(client.eq2).toHaveBeenCalledWith('user_id', 'user-1');

        await experienceRepo.findProjectById('user-1', 9, client);
        expect(client.eq1).toHaveBeenCalledWith('id', 9);
        expect(client.eq2).toHaveBeenCalledWith('user_id', 'user-1');

        await skillsRepo.create('user-1', { name: 'Redis' }, client);
        await experienceRepo.createProject('user-1', { name: 'Demo' }, client);
        expect(getEmbedding).not.toHaveBeenCalled();
    });
});
