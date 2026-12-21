import { render, screen, fireEvent, within } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import DashboardCalendar from '../DashboardCalendar';
import * as helpers from '../../utils/helpers';

describe('DashboardCalendar', () => {
    beforeEach(() => {
        vi.useFakeTimers();
        vi.setSystemTime(new Date(2026, 5, 10, 9, 0, 0));
    });

    afterEach(() => {
        vi.useRealTimers();
        vi.restoreAllMocks();
    });

    it('pre-indexes events once and performs zero timezone date conversions when hovering days', () => {
        const toDateSpy = vi.spyOn(helpers, 'toDateStringInTimezone');
        const events = [
            { id: 1, type: 'interview', title: 'Tech Screen', company: 'Stripe', date: '2026-06-15T12:00:00.000Z', application_id: 10 },
            { id: 2, type: 'generic', title: 'Career Fair', date: '2026-06-18T15:00:00.000Z' },
            { id: 3, type: 'generic', title: 'Follow-up', date: '2026-06-22T09:00:00.000Z' },
        ];

        render(
            <DashboardCalendar
                events={events}
                timezone="Asia/Jerusalem"
                todayStr="2026-06-10"
                onAddEventClick={vi.fn()}
            />
        );

        // Initial indexing converts each event once (3 events, not 31 * 3 = 93)
        expect(toDateSpy).toHaveBeenCalledTimes(3);

        // Hovering across multiple event days should not re-run date conversion
        const day15 = screen.getByText('15');
        const day18 = screen.getByText('18');
        const day22 = screen.getByText('22');

        fireEvent.mouseEnter(day15.parentElement);
        expect(within(screen.getByRole('dialog')).getByText('Tech Screen')).toBeInTheDocument();

        fireEvent.mouseEnter(day18.parentElement);
        expect(within(screen.getByRole('dialog')).getByText('Career Fair')).toBeInTheDocument();

        fireEvent.mouseEnter(day22.parentElement);
        expect(within(screen.getByRole('dialog')).getByText('Follow-up')).toBeInTheDocument();

        expect(toDateSpy).toHaveBeenCalledTimes(3);
    });

    it('pins event details on click and closes on Escape or close button', () => {
        const onAddEventClick = vi.fn();
        const events = [
            { id: 1, type: 'generic', title: 'Networking Coffee', date: '2026-06-18T10:00:00.000Z' },
        ];

        render(
            <DashboardCalendar
                events={events}
                timezone="UTC"
                todayStr="2026-06-10"
                onAddEventClick={onAddEventClick}
            />
        );

        fireEvent.click(screen.getByRole('button', { name: '+ Add Event' }));
        expect(onAddEventClick).toHaveBeenCalledTimes(1);

        const day18 = screen.getByText('18');
        fireEvent.click(day18);

        const dialog = screen.getByRole('dialog');
        expect(within(dialog).getByText('Networking Coffee')).toBeInTheDocument();
        expect(within(dialog).getByRole('button', { name: 'Close event details' })).toBeInTheDocument();

        fireEvent.keyDown(document, { key: 'Escape' });
        expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    });
});
