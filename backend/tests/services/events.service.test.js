'use strict';

jest.mock('../../repositories/events.repository');
const eventsRepository = require('../../repositories/events.repository');
const eventsService = require('../../services/events.service');
const { buildEvent } = require('../helpers/factories');

describe('events.service', () => {
    beforeEach(() => jest.clearAllMocks());

    describe('getAllEvents', () => {
        it('should return data on success', async () => {
            const events = [buildEvent()];
            eventsRepository.findAll.mockResolvedValue({ data: events, error: null });
            const result = await eventsService.getAllEvents('user-123');
            expect(result).toEqual(events);
        });

        it('should throw on error', async () => {
            eventsRepository.findAll.mockResolvedValue({ data: null, error: { message: 'fail' } });
            await expect(eventsService.getAllEvents('u')).rejects.toThrow('fail');
        });
    });

    describe('createEvent', () => {
        it('should return new event', async () => {
            const event = buildEvent({ id: 5 });
            eventsRepository.create.mockResolvedValue({ data: event, error: null });
            const result = await eventsService.createEvent('user-123', { title: 'Call' });
            expect(result).toEqual(event);
        });

        it('should throw on error', async () => {
            eventsRepository.create.mockResolvedValue({ data: null, error: { message: 'create fail' } });
            await expect(eventsService.createEvent('u', {})).rejects.toThrow('create fail');
        });
    });

    describe('updateEvent', () => {
        it('should return updated event', async () => {
            const updated = buildEvent({ title: 'Updated' });
            eventsRepository.update.mockResolvedValue({ data: updated, error: null });
            const result = await eventsService.updateEvent('user-123', 1, { title: 'Updated' });
            expect(result.title).toBe('Updated');
        });

        it('should throw on error', async () => {
            eventsRepository.update.mockResolvedValue({ data: null, error: { message: 'update fail' } });
            await expect(eventsService.updateEvent('u', 1, {})).rejects.toThrow('update fail');
        });

        it('should reject invalid event status values', async () => {
            await expect(eventsService.updateEvent('u', 1, { status: 'bogus' })).rejects.toThrow(/Invalid event status/);
        });

        it('should cancel linked interview event and remove auto-logged history', async () => {
            const canceled = buildEvent({ id: 7, type: 'interview', application_id: 99, title: 'Intro', status: 'canceled', cancelReason: 'Role paused' });
            eventsRepository.update.mockResolvedValue({ data: canceled, error: null });

            const eqChain = { eq: jest.fn() };
            eqChain.eq.mockReturnValue(eqChain);
            const deleteFn = jest.fn().mockReturnValue(eqChain);
            const mockSb = { from: jest.fn().mockReturnValue({ delete: deleteFn }) };

            const result = await eventsService.updateEvent('user-123', 7, { status: 'canceled', cancelReason: '  Role paused  ' }, mockSb);
            expect(eventsRepository.update).toHaveBeenCalledWith(
                'user-123',
                7,
                expect.objectContaining({ status: 'canceled', cancelReason: 'Role paused' }),
                mockSb
            );
            expect(mockSb.from).toHaveBeenCalledWith('application_history');
            expect(deleteFn).toHaveBeenCalled();
            expect(result.status).toBe('canceled');
        });

        it('should log interview history when retro-linking an unlinked interview event to an application', async () => {
            const linked = buildEvent({ id: 9, type: 'interview', application_id: 42, title: 'Tech Call', company: 'Acme', status: 'scheduled', date: '2026-10-01T10:00:00Z' });
            eventsRepository.update.mockResolvedValue({ data: linked, error: null });

            const queryChain = {
                select: jest.fn(),
                eq: jest.fn(),
                limit: jest.fn().mockResolvedValue({ data: [] }),
                insert: jest.fn(),
                single: jest.fn().mockResolvedValue({ data: { id: 1 }, error: null }),
            };
            queryChain.select.mockReturnValue(queryChain);
            queryChain.eq.mockReturnValue(queryChain);
            queryChain.insert.mockReturnValue(queryChain);
            const mockSb = { from: jest.fn().mockReturnValue(queryChain) };

            const result = await eventsService.updateEvent('user-123', 9, { application_id: 42 }, mockSb);
            expect(result.application_id).toBe(42);
            expect(mockSb.from).toHaveBeenCalledWith('application_history');
            expect(queryChain.insert).toHaveBeenCalledWith(
                expect.objectContaining({
                    application_id: 42,
                    event_type: 'Interview',
                    notes: 'Scheduled interview: Tech Call',
                })
            );
        });
    });

    describe('deleteEvent', () => {
        it('should return { success: true }', async () => {
            eventsRepository.remove.mockResolvedValue({ error: null });
            const result = await eventsService.deleteEvent('user-123', 1);
            expect(result).toEqual({ success: true });
        });

        it('should throw on error', async () => {
            eventsRepository.remove.mockResolvedValue({ error: { message: 'delete fail' } });
            await expect(eventsService.deleteEvent('u', 1)).rejects.toThrow('delete fail');
        });
    });
});
