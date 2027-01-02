import { screen, fireEvent, waitFor } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { http, HttpResponse } from 'msw';
import ApplicationsPage from '../ApplicationsPage';
import { renderWithProviders } from '../../test-utils';
import { setAccessToken } from '../../services/apiClient';
import { server } from '../../tests/setup';
import { UNSUPPORTED_PASTE_MESSAGE } from '../../utils/applicationJsonParser';
import { clearFailedUrls } from '../../utils/jobFetchGuard';

const API_URL = import.meta.env?.VITE_API_URL || 'http://localhost:5000';

vi.mock('../../hooks/useSettings', () => ({
    useSettings: () => ({ settings: { timezone: 'UTC' } })
}));

describe('ApplicationsPage Integration Test', () => {
    beforeEach(() => {
        vi.clearAllMocks();
        setAccessToken('fake-token');
    });

    it('renders page structure with inline loaders initially, then displays applications from API', async () => {
        renderWithProviders(<ApplicationsPage />);
        expect(screen.getByText('Loading applications…')).toBeInTheDocument();
        expect(screen.getByRole('status', { name: 'Loading active applications count' })).toBeInTheDocument();
        expect(screen.getByRole('status', { name: 'Loading applications' })).toBeInTheDocument();
        expect(screen.getByText('Company')).toBeInTheDocument();
        
        await waitFor(() => {
            expect(screen.getByText('Google')).toBeInTheDocument();
        });
        expect(screen.getByText('Frontend')).toBeInTheDocument();
    });

    it('can open New Application modal, submit, and display error if invalid hook is present', async () => {
        renderWithProviders(<ApplicationsPage />);
        
        // Wait for initial load
        await waitFor(() => {
            expect(screen.getByText('Google')).toBeInTheDocument();
        });

        // Open modal
        const newAppButton = screen.getByText('+ New Application');
        fireEvent.click(newAppButton);

        expect(screen.getByText('New Application')).toBeInTheDocument();

        // Fill form
        const companyInput = screen.getByPlaceholderText('e.g. Google');
        const roleInput = screen.getByPlaceholderText('e.g. Frontend Engineer');

        fireEvent.change(companyInput, { target: { value: 'TestCorp' } });
        fireEvent.change(roleInput, { target: { value: 'TestRole' } });

        // Submit form
        const submitButton = screen.getByText('Save Application');
        fireEvent.click(submitButton);

        // Since we are running the actual addApplicationMutation, if toDb contains a hook error, this will crash.
        // If it succeeds, the modal should close. We will just check that it doesn't crash here.
        await waitFor(() => {
            expect(screen.queryByText('New Application')).not.toBeInTheDocument();
        });
    });

    it('excludes Withdrawn applications from Active and displays them in Archived', async () => {
        server.use(
            http.get(`${API_URL}/api/applications`, () => {
                return HttpResponse.json([
                    { id: 1, company: 'Google', role_id: 'Frontend', status: 'Applied', date: '2026-01-01' },
                    { id: 2, company: 'Meta', role_id: 'Backend', status: 'Withdrawn', date: '2026-01-02' },
                    { id: 3, company: 'Netflix', role_id: 'Fullstack', status: 'Rejected', date: '2026-01-03' }
                ]);
            })
        );

        renderWithProviders(<ApplicationsPage />);

        // Active filter is default: Google shown, Meta (Withdrawn) & Netflix (Rejected) hidden
        await waitFor(() => {
            expect(screen.getByText('Google')).toBeInTheDocument();
        });
        expect(screen.queryByText('Meta')).not.toBeInTheDocument();
        expect(screen.queryByText('Netflix')).not.toBeInTheDocument();

        // Click Archived stat card
        fireEvent.click(screen.getByText('Archived'));

        await waitFor(() => {
            expect(screen.getByText('Meta')).toBeInTheDocument();
            expect(screen.getByText('Netflix')).toBeInTheDocument();
        });
        expect(screen.queryByText('Google')).not.toBeInTheDocument();
    });

    it('shows toast indication when changing application status', async () => {
        server.use(
            http.put(`${API_URL}/api/applications/:id`, async ({ request, params }) => {
                const body = await request.json();
                return HttpResponse.json({
                    id: Number(params.id),
                    company: 'Google',
                    role_id: 'Frontend',
                    status: body.status,
                    stage: body.stage || '',
                    date: '2026-01-01'
                });
            })
        );

        renderWithProviders(<ApplicationsPage />);

        await waitFor(() => {
            expect(screen.getByText('Google')).toBeInTheDocument();
        });

        const statusSelect = screen.getByDisplayValue('Applied');
        fireEvent.change(statusSelect, { target: { value: 'Screening' } });

        await waitFor(() => {
            expect(screen.getByText('Updated Google status to Screening')).toBeInTheDocument();
        });
    });

    it('sorts applications by fit score highest/lowest with unscored apps last', async () => {
        server.use(
            http.get(`${API_URL}/api/applications`, () => {
                return HttpResponse.json([
                    { id: 1, company: 'UnscoredCo', role_id: 'Dev', status: 'Applied', date: '2026-01-05' },
                    { id: 2, company: 'LowFitCo', role_id: 'Dev', status: 'Applied', date: '2026-01-02', fit_score_deterministic: 45 },
                    { id: 3, company: 'HighAiCo', role_id: 'Dev', status: 'Applied', date: '2026-01-01', fit_score_deterministic: 50, fit_analysis_ai: { ai_score: 92 } },
                    { id: 4, company: 'MidFitCo', role_id: 'Dev', status: 'Applied', date: '2026-01-03', fit_score_deterministic: 75 }
                ]);
            })
        );

        renderWithProviders(<ApplicationsPage />);

        await waitFor(() => {
            expect(screen.getByText('UnscoredCo')).toBeInTheDocument();
        });

        const sortSelect = screen.getByDisplayValue('Sort by Date');
        fireEvent.change(sortSelect, { target: { value: 'fit' } });

        const getRowCompanies = () =>
            Array.from(document.querySelectorAll('tbody tr')).map(row => row.querySelector('td')?.textContent);

        // Desc (Highest first): 92, 75, 45, null
        expect(getRowCompanies()).toEqual(['HighAiCo', 'MidFitCo', 'LowFitCo', 'UnscoredCo']);
        expect(screen.getByText('↓ Highest')).toBeInTheDocument();

        // Toggle to Asc (Lowest first): 45, 75, 92, null (unscored still last)
        fireEvent.click(screen.getByText('↓ Highest'));
        expect(screen.getByText('↑ Lowest')).toBeInTheDocument();
        expect(getRowCompanies()).toEqual(['LowFitCo', 'MidFitCo', 'HighAiCo', 'UnscoredCo']);
    });

    it('pre-fills CV File Applied from default CV version and allows overriding it', async () => {
        const submittedBodies = [];
        server.use(
            http.get(`${API_URL}/api/cv/versions`, () => {
                return HttpResponse.json({
                    versions: [
                        { id: 'v1', name: 'Jane_Default_CV.pdf', isDefault: true, cvData: {} },
                        { id: 'v2', name: 'Jane_Stripe_Tailored.pdf', isDefault: false, cvData: {} },
                    ],
                    maxVersions: 10,
                });
            }),
            http.post(`${API_URL}/api/applications`, async ({ request }) => {
                const body = await request.json();
                submittedBodies.push(body);
                return HttpResponse.json({ id: 99, ...body });
            })
        );

        renderWithProviders(<ApplicationsPage />);

        await waitFor(() => {
            expect(screen.getByText('Google')).toBeInTheDocument();
        });

        // Open modal and confirm CV File Applied is pre-filled with profile.cv
        fireEvent.click(screen.getByText('+ New Application'));
        const cvInput = await screen.findByDisplayValue('Jane_Default_CV.pdf');
        expect(cvInput).toBeInTheDocument();

        // Override CV file name and submit
        fireEvent.change(screen.getByPlaceholderText('e.g. Google'), { target: { value: 'Stripe' } });
        fireEvent.change(screen.getByPlaceholderText('e.g. Frontend Engineer'), { target: { value: 'Backend' } });
        fireEvent.change(cvInput, { target: { value: 'Jane_Stripe_Tailored.pdf' } });
        fireEvent.click(screen.getByText('Save Application'));

        await waitFor(() => {
            expect(screen.queryByText('New Application')).not.toBeInTheDocument();
        });
        expect(submittedBodies[0].cv_file).toBe('Jane_Stripe_Tailored.pdf');
    });

    it('sorts same-day applications by hour when timestamps are present (both Newest and Oldest)', async () => {
        server.use(
            http.get(`${API_URL}/api/applications`, () => {
                return HttpResponse.json([
                    { id: 1, company: 'MorningCo', role_id: 'Dev', status: 'Applied', date: '2026-06-15T08:30:00Z' },
                    { id: 2, company: 'EveningCo', role_id: 'Dev', status: 'Applied', date: '2026-06-15T19:45:00Z' },
                    { id: 3, company: 'NoonCo', role_id: 'Dev', status: 'Applied', date: '2026-06-15 12:15:00Z' },
                    { id: 4, company: 'YesterdayCo', role_id: 'Dev', status: 'Applied', date: '2026-06-14T23:00:00Z' }
                ]);
            })
        );

        renderWithProviders(<ApplicationsPage />);

        await waitFor(() => {
            expect(screen.getByText('EveningCo')).toBeInTheDocument();
        });

        const getRowCompanies = () =>
            Array.from(document.querySelectorAll('tbody tr')).map(row => row.querySelector('td')?.textContent);

        // Default is Date Desc (Newest): most recent hour first
        expect(getRowCompanies()).toEqual(['EveningCo', 'NoonCo', 'MorningCo', 'YesterdayCo']);

        // Toggle to Oldest (Asc): earliest day and earliest hour first
        fireEvent.click(screen.getByText('↓ Newest'));
        expect(screen.getByText('↑ Oldest')).toBeInTheDocument();
        expect(getRowCompanies()).toEqual(['YesterdayCo', 'MorningCo', 'NoonCo', 'EveningCo']);
    });

    it('supports network contact autocomplete and free text in Add Application modal', async () => {
        const submittedBodies = [];
        server.use(
            http.get(`${API_URL}/api/contacts`, () => {
                return HttpResponse.json([
                    { id: 1, name: 'Alice Cohen', company: 'Stripe', relation: 'Colleague' },
                    { id: 2, name: 'Bob Levi', company: 'Meta', relation: 'Friend' }
                ]);
            }),
            http.post(`${API_URL}/api/applications`, async ({ request }) => {
                const body = await request.json();
                submittedBodies.push(body);
                return HttpResponse.json({ id: 101, ...body });
            })
        );

        renderWithProviders(<ApplicationsPage />);

        await waitFor(() => {
            expect(screen.getByText('Google')).toBeInTheDocument();
        });

        // 1. Open modal and autocomplete Referral from network contacts (also fills empty Company)
        fireEvent.click(screen.getByText('+ New Application'));
        const referralInput = screen.getByLabelText('Referral Name');
        fireEvent.focus(referralInput);

        const aliceOption = await screen.findByRole('option', { name: /Alice Cohen/i });
        fireEvent.click(aliceOption);

        expect(referralInput).toHaveValue('Alice Cohen');
        expect(screen.getByPlaceholderText('e.g. Google')).toHaveValue('Stripe');

        fireEvent.change(screen.getByPlaceholderText('e.g. Frontend Engineer'), { target: { value: 'Platform Eng' } });
        fireEvent.click(screen.getByText('Save Application'));

        await waitFor(() => {
            expect(screen.queryByText('New Application')).not.toBeInTheDocument();
        });
        expect(submittedBodies[0].company).toBe('Stripe');
        expect(submittedBodies[0].referal).toBe('Alice Cohen');

        // 2. Open modal again and submit arbitrary free-text referral not in network
        fireEvent.click(screen.getByText('+ New Application'));
        fireEvent.change(screen.getByPlaceholderText('e.g. Google'), { target: { value: 'CustomCorp' } });
        fireEvent.change(screen.getByPlaceholderText('e.g. Frontend Engineer'), { target: { value: 'SWE' } });
        fireEvent.change(screen.getByLabelText('Referral Name'), { target: { value: 'External Referrer' } });
        fireEvent.click(screen.getByText('Save Application'));

        await waitFor(() => {
            expect(screen.queryByText('New Application')).not.toBeInTheDocument();
        });
        expect(submittedBodies[1].referal).toBe('External Referrer');
    });

    it('displays and sorts strictly by last_status_date (ignoring newer notes/activity)', async () => {
        server.use(
            http.get(`${API_URL}/api/applications`, () => {
                return HttpResponse.json([
                    {
                        id: 10,
                        company: 'Artlist',
                        role_id: 'Backend Eng',
                        status: 'Rejected',
                        date: '2026-10-22T00:00:00+00:00',
                        applied_date: '2026-10-22',
                        last_status_date: '2026-12-03T15:26:19Z',
                        last_activity_date: '2026-12-03T15:26:19Z'
                    },
                    {
                        id: 11,
                        company: 'NoteOnlyCo',
                        role_id: 'SWE',
                        status: 'Rejected',
                        date: '2026-11-10T00:00:00+00:00',
                        applied_date: '2026-11-10',
                        last_status_date: '2026-11-15T10:00:00Z',
                        last_activity_date: '2026-12-04T10:00:00Z'
                    }
                ]);
            })
        );

        renderWithProviders(<ApplicationsPage />);

        await waitFor(() => {
            expect(screen.getByText('Archived')).toBeInTheDocument();
        });

        fireEvent.click(screen.getByText('Archived'));

        await waitFor(() => {
            expect(screen.getByText('Artlist')).toBeInTheDocument();
        });

        // Artlist (status updated 03/12/2026) sorts above NoteOnlyCo (status updated 15/11/2026 even though it has a 04/12 note)
        const rows = Array.from(document.querySelectorAll('tbody tr'));
        expect(rows.map(r => r.querySelector('td')?.textContent)).toEqual(['Artlist', 'NoteOnlyCo']);

        const artlistDateCell = rows[0].querySelectorAll('td')[2];
        expect(artlistDateCell).toHaveTextContent('03/12/2026');
        expect(artlistDateCell).toHaveAttribute('title', 'Applied: 22/10/2026');

        const noteCoDateCell = rows[1].querySelectorAll('td')[2];
        expect(noteCoDateCell).toHaveTextContent('15/11/2026');
    });

    describe('JSON Paste Import', () => {
        const sampleJobJson = JSON.stringify({
            company: 'TSG',
            roleTitle: 'Java Developer - 2142',
            jobLink: 'https://www.linkedin.com/jobs/view/4498149799/',
            description: 'TSG is hiring a Java Developer\n\n- Develop and maintain Java software components',
            location: 'Or Yehuda, Tel Aviv District, Israel (On-site)',
        });

        const dispatchPaste = (target, text) => {
            const event = new window.Event('paste', { bubbles: true, cancelable: true });
            Object.defineProperty(event, 'clipboardData', {
                value: {
                    getData: (type) => (type === 'text/plain' ? text : ''),
                },
            });
            fireEvent(target, event);
            return event;
        };

        it('opens New Application modal filled with fields on page-level Ctrl+V JSON paste and submits cleanly', async () => {
            const submittedBodies = [];
            server.use(
                http.post(`${API_URL}/api/applications`, async ({ request }) => {
                    const body = await request.json();
                    submittedBodies.push(body);
                    return HttpResponse.json({ id: 200, ...body });
                })
            );

            renderWithProviders(<ApplicationsPage />);
            await waitFor(() => {
                expect(screen.getByText('Google')).toBeInTheDocument();
            });

            dispatchPaste(document.body, sampleJobJson);

            expect(await screen.findByText('New Application')).toBeInTheDocument();
            expect(screen.getByPlaceholderText('e.g. Google')).toHaveValue('TSG');
            expect(screen.getByPlaceholderText('e.g. Frontend Engineer')).toHaveValue('Java Developer - 2142');
            expect(screen.getByPlaceholderText('https://...')).toHaveValue('https://www.linkedin.com/jobs/view/4498149799/');
            expect(screen.getByPlaceholderText('Job description, notes, etc.')).toHaveValue(
                'TSG is hiring a Java Developer\n\n- Develop and maintain Java software components'
            );
            expect(screen.getByPlaceholderText('e.g. Tel Aviv / Remote')).toHaveValue(
                'Or Yehuda, Tel Aviv District, Israel (On-site)'
            );
            expect(screen.getByText('Opened New Application with 5 fields from JSON')).toBeInTheDocument();

            fireEvent.click(screen.getByText('Save Application'));

            await waitFor(() => {
                expect(screen.queryByText('New Application')).not.toBeInTheDocument();
            });
            expect(submittedBodies[0]).toMatchObject({
                company: 'TSG',
                role_id: 'Java Developer - 2142',
                link: 'https://www.linkedin.com/jobs/view/4498149799/',
                info: 'TSG is hiring a Java Developer\n\n- Develop and maintain Java software components',
                location: 'Or Yehuda, Tel Aviv District, Israel (On-site)',
            });
        });

        it('shows error toast and does not open modal when pasting non-JSON content on Applications page', async () => {
            renderWithProviders(<ApplicationsPage />);
            await waitFor(() => {
                expect(screen.getByText('Google')).toBeInTheDocument();
            });

            dispatchPaste(document.body, 'not valid json content');

            expect(await screen.findByText(UNSUPPORTED_PASTE_MESSAGE)).toBeInTheDocument();
            expect(screen.queryByText('New Application')).not.toBeInTheDocument();
        });

        it('does not hijack paste or show error toast when pasting plain text into the search input', async () => {
            renderWithProviders(<ApplicationsPage />);
            await waitFor(() => {
                expect(screen.getByText('Google')).toBeInTheDocument();
            });

            const searchInput = screen.getByPlaceholderText('Search company or role...');
            searchInput.focus();
            const event = dispatchPaste(searchInput, 'Google');

            expect(event.defaultPrevented).toBe(false);
            expect(screen.queryByText('New Application')).not.toBeInTheDocument();
            expect(screen.queryByText(UNSUPPORTED_PASTE_MESSAGE)).not.toBeInTheDocument();
        });

        it('auto-fills form when pasting JSON inside an open modal even when focused on a field, while preserving untouched fields', async () => {
            renderWithProviders(<ApplicationsPage />);
            await waitFor(() => {
                expect(screen.getByText('Google')).toBeInTheDocument();
            });

            fireEvent.click(screen.getByText('+ New Application'));
            const referralInput = screen.getByLabelText('Referral Name');
            fireEvent.change(referralInput, { target: { value: 'Dana' } });

            const companyInput = screen.getByPlaceholderText('e.g. Google');
            companyInput.focus();
            const jsonEvent = dispatchPaste(companyInput, sampleJobJson);

            expect(jsonEvent.defaultPrevented).toBe(true);
            expect(companyInput).toHaveValue('TSG');
            expect(screen.getByPlaceholderText('e.g. Frontend Engineer')).toHaveValue('Java Developer - 2142');
            expect(referralInput).toHaveValue('Dana');
            expect(screen.getByText('Filled 5 fields from JSON')).toBeInTheDocument();

            // Pasting plain text into an input inside the modal should not be prevented or trigger an error toast
            const plainEvent = dispatchPaste(companyInput, 'Plain Text');
            expect(plainEvent.defaultPrevented).toBe(false);
            expect(screen.queryByText(UNSUPPORTED_PASTE_MESSAGE)).not.toBeInTheDocument();
        });

        it('shows error toast when pasting non-JSON on the modal background', async () => {
            renderWithProviders(<ApplicationsPage />);
            await waitFor(() => {
                expect(screen.getByText('Google')).toBeInTheDocument();
            });

            fireEvent.click(screen.getByText('+ New Application'));
            const modalHeading = screen.getByText('New Application');
            dispatchPaste(modalHeading, '{broken json');

            expect(await screen.findByText(UNSUPPORTED_PASTE_MESSAGE)).toBeInTheDocument();
        });

        it('does not render the commented-out modal JSON paste controls or tip', async () => {
            renderWithProviders(<ApplicationsPage />);
            await waitFor(() => {
                expect(screen.getByText('Google')).toBeInTheDocument();
            });

            fireEvent.click(screen.getByText('+ New Application'));

            expect(screen.queryByText('Paste JSON')).not.toBeInTheDocument();
            expect(screen.queryByText('Enter JSON')).not.toBeInTheDocument();
            expect(screen.queryByText(/Press Ctrl\+V anywhere on Applications/i)).not.toBeInTheDocument();
        });

        it('renders mobile persistent layout wrappers and toolbar button hierarchy on list view', async () => {
            const { container } = renderWithProviders(<ApplicationsPage />);
            await waitFor(() => {
                expect(screen.getByText('Google')).toBeInTheDocument();
            });

            expect(container.querySelector('.apps-section')).toBeInTheDocument();
            expect(container.querySelector('.apps-stats-bar')).toBeInTheDocument();
            expect(container.querySelector('.apps-toolbar')).toBeInTheDocument();
            expect(container.querySelector('.apps-toolbar-actions')).toBeInTheDocument();
            expect(container.querySelector('.apps-btn-new')).toHaveClass('btn-primary');
            expect(container.querySelector('.apps-btn-csv')).not.toHaveClass('btn-primary');
            expect(container.querySelector('.sort-group')).toBeInTheDocument();
            expect(container.querySelector('.apps-tbl-wrap')).toBeInTheDocument();
            expect(container.querySelector('.apps-tbl-head')).toBeInTheDocument();
            expect(container.querySelector('.apps-tbl-body')).toBeInTheDocument();
        });

        it('auto-fills fields when clicking Fetch next to Job Link in Add Application modal', async () => {
            server.use(
                http.post(`${API_URL}/api/tailor/fetch-job`, async ({ request }) => {
                    const body = await request.json();
                    return HttpResponse.json({
                        success: true,
                        source: 'jsonld',
                        job: {
                            company: 'Wiz',
                            roleTitle: 'Senior Fullstack Engineer',
                            location: 'Tel Aviv, Israel',
                            jobLink: body.url,
                            description: 'About Wiz\n\n\n\nBuild cloud security tools.\n\n',
                        },
                    });
                })
            );

            renderWithProviders(<ApplicationsPage />);
            await waitFor(() => {
                expect(screen.getByText('Google')).toBeInTheDocument();
            });

            fireEvent.click(screen.getByText('+ New Application'));
            const linkInput = screen.getByPlaceholderText('https://...');
            fireEvent.change(linkInput, { target: { value: 'https://wiz.io/jobs/123' } });

            fireEvent.click(screen.getByRole('button', { name: 'Fetch' }));

            await waitFor(() => {
                expect(screen.getByPlaceholderText('e.g. Google')).toHaveValue('Wiz');
            });
            expect(screen.getByPlaceholderText('e.g. Frontend Engineer')).toHaveValue('Senior Fullstack Engineer');
            expect(screen.getByPlaceholderText('e.g. Tel Aviv / Remote')).toHaveValue('Tel Aviv, Israel');
            expect(screen.getByPlaceholderText('Job description, notes, etc.')).toHaveValue(
                'About Wiz\n\nBuild cloud security tools.'
            );
        });

        it('auto-fetches on pasting a job URL without overwriting user-filled fields, and skips when all fields are filled', async () => {
            clearFailedUrls();
            let fetchCount = 0;
            server.use(
                http.post(`${API_URL}/api/tailor/fetch-job`, async ({ request }) => {
                    fetchCount += 1;
                    const body = await request.json();
                    return HttpResponse.json({
                        success: true,
                        source: 'jsonld',
                        job: {
                            company: 'Scraped Co',
                            roleTitle: 'Backend Developer',
                            location: 'Tel Aviv',
                            jobLink: body.url,
                            description: 'Build distributed services in Go and Node.js.',
                        },
                    });
                })
            );

            renderWithProviders(<ApplicationsPage />);
            await waitFor(() => {
                expect(screen.getByText('Google')).toBeInTheDocument();
            });

            fireEvent.click(screen.getByText('+ New Application'));
            // User already filled Company manually
            fireEvent.change(screen.getByPlaceholderText('e.g. Google'), { target: { value: 'My Custom Company' } });

            const linkInput = screen.getByPlaceholderText('https://...');
            linkInput.focus();
            dispatchPaste(linkInput, 'https://example.com/jobs/backend-1');

            await waitFor(() => {
                expect(screen.getByPlaceholderText('e.g. Frontend Engineer')).toHaveValue('Backend Developer');
            });
            // User-filled Company must NOT be overwritten
            expect(screen.getByPlaceholderText('e.g. Google')).toHaveValue('My Custom Company');
            expect(screen.getByPlaceholderText('e.g. Tel Aviv / Remote')).toHaveValue('Tel Aviv');
            expect(screen.getByPlaceholderText('Job description, notes, etc.')).toHaveValue(
                'Build distributed services in Go and Node.js.'
            );
            expect(fetchCount).toBe(1);

            // Pasting a second URL when all 4 fields are already populated should NOT fire another fetch
            dispatchPaste(linkInput, 'https://example.com/jobs/another-2');
            expect(fetchCount).toBe(1);
        });

        it('locks the Fetch button for a failed URL so it cannot re-fire until changed to a different URL', async () => {
            clearFailedUrls();
            let fetchCount = 0;
            server.use(
                http.post(`${API_URL}/api/tailor/fetch-job`, () => {
                    fetchCount += 1;
                    return HttpResponse.json(
                        {
                            status: 'error',
                            code: 'SITE_NOT_FETCHABLE',
                            message: 'This job page requires login or blocked automated scraping (bot/security check).',
                        },
                        { status: 422 }
                    );
                })
            );

            renderWithProviders(<ApplicationsPage />);
            await waitFor(() => {
                expect(screen.getByText('Google')).toBeInTheDocument();
            });

            fireEvent.click(screen.getByText('+ New Application'));
            const linkInput = screen.getByPlaceholderText('https://...');
            fireEvent.change(linkInput, {
                target: { value: 'https://play-perfect.com/careers/co/tel-aviv/61.773/backend-developer/all/' },
            });

            fireEvent.click(screen.getByRole('button', { name: 'Fetch' }));

            const unavailableBtn = await screen.findByRole('button', { name: 'Unavailable' });
            expect(unavailableBtn).toBeDisabled();
            expect(screen.getByRole('alert')).toHaveTextContent(/bot\/security check/i);
            expect(fetchCount).toBe(1);

            // Re-pasting the same failed URL (even with different tracking params) must not trigger another server request
            dispatchPaste(linkInput, 'https://play-perfect.com/careers/co/tel-aviv/61.773/backend-developer/all/?trk=retry_123');
            expect(fetchCount).toBe(1);

            // Editing to a different URL re-enables the Fetch button
            fireEvent.change(linkInput, { target: { value: 'https://boards.greenhouse.io/wiz/jobs/123' } });
            const fetchBtnAgain = screen.getByRole('button', { name: 'Fetch' });
            expect(fetchBtnAgain).not.toBeDisabled();
        });

        it('opens CSV column mapping modal when uploaded spreadsheet has unmatched mandatory columns', async () => {
            const bulkPayloads = [];
            let uploadContentType = '';
            let uploadRawBody = '';
            server.use(
                http.post(`${API_URL}/api/csv/upload`, async ({ request }) => {
                    uploadContentType = request.headers.get('content-type') || '';
                    uploadRawBody = await request.text();
                    return HttpResponse.json({
                        success: true,
                        filename: 'custom.xlsx',
                        headers: ['Firm', 'Role', 'When', 'Outcome'],
                        rowCount: 1,
                        timezone: 'Asia/Jerusalem',
                        data: [{ Firm: 'Apple', Role: 'SWE', When: '15/12/2026', Outcome: 'Applied' }],
                        analysis: {
                            autoMapping: { ROLE_ID: 'Role', STATUS: 'Outcome' },
                            unmatchedMandatory: ['COMPANY', 'DATE'],
                            needsManualMapping: true,
                        },
                    });
                }),
                http.post(`${API_URL}/api/applications/bulk`, async ({ request }) => {
                    const body = await request.json();
                    bulkPayloads.push(body);
                    return HttpResponse.json({ success: true, count: body.applications.length });
                })
            );

            const { container } = renderWithProviders(<ApplicationsPage />);
            await waitFor(() => {
                expect(screen.getByText('Google')).toBeInTheDocument();
            });

            const fileInput = container.querySelector('#app-csv');
            const file = new window.File(['dummy'], 'custom.xlsx', {
                type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
            });
            fireEvent.change(fileInput, { target: { files: [file] } });

            expect(await screen.findByText('Match Spreadsheet Columns')).toBeInTheDocument();
            expect(uploadContentType).toContain('multipart/form-data');
            expect(uploadRawBody).toContain('name="file"');
            expect(uploadRawBody).toContain('name="type"');
            expect(uploadRawBody).toContain('applications');
            fireEvent.change(screen.getByLabelText(/Company/i), { target: { value: 'Firm' } });
            fireEvent.change(screen.getByLabelText(/Date/i), { target: { value: 'When' } });

            fireEvent.click(screen.getByRole('button', { name: /Import 1 Application/i }));

            await waitFor(() => {
                expect(screen.queryByText('Match Spreadsheet Columns')).not.toBeInTheDocument();
            });
            expect(bulkPayloads).toHaveLength(1);
            expect(bulkPayloads[0].applications[0]).toMatchObject({
                company: 'Apple',
                role_id: 'SWE',
                date: '2026-12-15',
                status: 'Applied',
            });
        });

        it('shows an error toast without injecting an inline status banner when CSV upload fails', async () => {
            server.use(
                http.post(`${API_URL}/api/csv/upload`, () =>
                    HttpResponse.json({ error: 'Only CSV, XLSX, and XLS files are allowed' }, { status: 400 })
                )
            );

            const { container } = renderWithProviders(<ApplicationsPage />);
            await waitFor(() => {
                expect(screen.getByText('Google')).toBeInTheDocument();
            });

            const fileInput = container.querySelector('#app-csv');
            const file = new window.File(['bad'], 'bad.csv', { type: 'text/csv' });
            fireEvent.change(fileInput, { target: { files: [file] } });

            expect(await screen.findByText('Import failed: Only CSV, XLSX, and XLS files are allowed')).toBeInTheDocument();
            expect(container.querySelector('.status-msg')).toBeNull();
        });

        it('immediately displays the pasted job link while auto-fetch is in progress', async () => {
            let resolveFetch;
            const pendingFetchPromise = new Promise((resolve) => {
                resolveFetch = resolve;
            });

            server.use(
                http.post(`${API_URL}/api/tailor/fetch-job`, async () => {
                    await pendingFetchPromise;
                    return HttpResponse.json({
                        job: {
                            company: 'Wiz',
                            roleTitle: 'Frontend Engineer',
                            location: 'Tel Aviv',
                            description: 'React & TypeScript',
                            jobLink: 'https://boards.greenhouse.io/wiz/jobs/999',
                        },
                    });
                })
            );

            renderWithProviders(<ApplicationsPage />);
            await waitFor(() => {
                expect(screen.getByText('Google')).toBeInTheDocument();
            });

            fireEvent.click(screen.getByText('+ New Application'));
            const linkInput = screen.getByPlaceholderText('https://...');

            dispatchPaste(linkInput, 'https://boards.greenhouse.io/wiz/jobs/999');

            // Link must appear immediately while Fetching… is still running
            expect(linkInput).toHaveValue('https://boards.greenhouse.io/wiz/jobs/999');
            expect(screen.getByRole('button', { name: /Fetching/i })).toBeDisabled();

            resolveFetch();

            await waitFor(() => {
                expect(screen.getByPlaceholderText('e.g. Google')).toHaveValue('Wiz');
                expect(screen.getByPlaceholderText('e.g. Frontend Engineer')).toHaveValue('Frontend Engineer');
            });
            expect(linkInput).toHaveValue('https://boards.greenhouse.io/wiz/jobs/999');
        });

        it('does NOT trigger auto-fetch when pasting SnapJob JSON with a link into the Job Link input', async () => {
            let fetchCalls = 0;
            server.use(
                http.post(`${API_URL}/api/tailor/fetch-job`, () => {
                    fetchCalls += 1;
                    return HttpResponse.json({ job: {} });
                })
            );

            renderWithProviders(<ApplicationsPage />);
            await waitFor(() => {
                expect(screen.getByText('Google')).toBeInTheDocument();
            });

            fireEvent.click(screen.getByText('+ New Application'));
            const linkInput = screen.getByPlaceholderText('https://...');

            const jsonPayload = JSON.stringify({
                company: 'SolarEdge',
                roleTitle: 'Junior C# Software Developer',
                jobLink: 'https://careers.solaredge.com/jobs/123',
                location: 'Herzliya',
                description: 'Build C# services for energy platforms.',
            });

            dispatchPaste(linkInput, jsonPayload);

            await waitFor(() => {
                expect(screen.getByPlaceholderText('e.g. Google')).toHaveValue('SolarEdge');
                expect(screen.getByPlaceholderText('e.g. Frontend Engineer')).toHaveValue('Junior C# Software Developer');
            });
            expect(linkInput).toHaveValue('https://careers.solaredge.com/jobs/123');
            expect(fetchCalls).toBe(0);
        });
    });

    it('fetches only GET /api/applications/:id when deep-linked to an uncached initialAppId and upserts it into cache', async () => {
        let fullListFetches = 0;
        let detailFetches = 0;

        server.use(
            http.get(`${API_URL}/api/applications`, () => {
                fullListFetches++;
                return HttpResponse.json([
                    { id: 1, company: 'Google', role_id: 'Frontend', status: 'Applied', date: '2026-12-20' },
                ]);
            }),
            http.get(`${API_URL}/api/applications/635`, () => {
                detailFetches++;
                return HttpResponse.json({
                    id: 635,
                    company: 'New Finance',
                    role_id: 'Junior Software Engineer',
                    status: 'Applied',
                    date: '2026-12-24T16:59:25.000Z',
                    location: 'Tel Aviv District, Israel',
                    info: 'Fintech backend and full-stack role.',
                });
            }),
            http.get(`${API_URL}/api/application-history/635`, () => HttpResponse.json([]))
        );

        renderWithProviders(<ApplicationsPage initialAppId={635} />);

        // Should open ApplicationDetailPage for New Finance directly via single-row detail fetch
        await waitFor(() => {
            expect(screen.getByText('New Finance')).toBeInTheDocument();
            expect(screen.getByText('Junior Software Engineer')).toBeInTheDocument();
        });
        expect(detailFetches).toBe(1);
        const listFetchesBeforeBack = fullListFetches;

        // Going back to tracker should immediately show New Finance in the table without re-fetching all apps
        fireEvent.click(screen.getByRole('button', { name: /Back to Tracker/i }));
        await waitFor(() => {
            expect(screen.getByText('New Finance')).toBeInTheDocument();
            expect(screen.getByText('Google')).toBeInTheDocument();
        });
        expect(fullListFetches).toBe(listFetchesBeforeBack);
    });

    it('deletes an application from detail view via DELETE /api/applications/:id and returns to tracker', async () => {
        let deletedId = null;
        let currentApps = [
            { id: 1, company: 'Google', role_id: 'Frontend', status: 'Applied', date: '2026-01-01' },
            { id: 2, company: 'Stripe', role_id: 'Backend', status: 'Applied', date: '2026-01-02' },
        ];
        server.use(
            http.get(`${API_URL}/api/applications`, () => HttpResponse.json(currentApps)),
            http.delete(`${API_URL}/api/applications/:id`, ({ params }) => {
                deletedId = Number(params.id);
                currentApps = currentApps.filter((a) => a.id !== deletedId);
                return HttpResponse.json({ success: true });
            })
        );

        renderWithProviders(<ApplicationsPage />);

        await waitFor(() => {
            expect(screen.getByText('Google')).toBeInTheDocument();
        });

        // Open Google application detail view
        fireEvent.click(screen.getByText('Google'));
        await waitFor(() => {
            expect(screen.getByText('Back to Tracker')).toBeInTheDocument();
        });

        // Click Delete and confirm in ConfirmProvider dialog
        fireEvent.click(screen.getByRole('button', { name: /^Delete$/i }));
        const dialog = await screen.findByRole('dialog', { name: 'Delete Application' });
        const confirmDeleteBtn = dialog.querySelectorAll('button')[1];
        fireEvent.click(confirmDeleteBtn);

        await waitFor(() => {
            expect(deletedId).toBe(1);
            expect(screen.queryByText('Back to Tracker')).not.toBeInTheDocument();
        });

        await waitFor(() => {
            expect(screen.queryByText('Google')).not.toBeInTheDocument();
            expect(screen.getByText('Stripe')).toBeInTheDocument();
        });
    });

    it('edits application metadata and job description via PUT /api/applications/:id and updates cache', async () => {
        let receivedPatch = null;
        let currentApp = {
            id: 1,
            company: 'Google',
            role_id: 'Frontend',
            status: 'Applied',
            date: '2026-01-01',
            location: 'Remote',
            info: '',
        };
        server.use(
            http.get(`${API_URL}/api/applications`, () => HttpResponse.json([currentApp])),
            http.get(`${API_URL}/api/applications/1`, () => HttpResponse.json(currentApp)),
            http.put(`${API_URL}/api/applications/1`, async ({ request }) => {
                receivedPatch = await request.json();
                currentApp = { ...currentApp, ...receivedPatch, fit_score_deterministic: 84 };
                return HttpResponse.json(currentApp);
            })
        );

        renderWithProviders(<ApplicationsPage />);
        await waitFor(() => {
            expect(screen.getByText('Google')).toBeInTheDocument();
        });

        fireEvent.click(screen.getByText('Google'));
        await waitFor(() => {
            expect(screen.getByText('Back to Tracker')).toBeInTheDocument();
        });

        fireEvent.click(screen.getByRole('button', { name: /Edit Details/i }));
        fireEvent.change(screen.getByLabelText(/Location/i), { target: { value: 'Tel Aviv' } });
        fireEvent.change(screen.getByLabelText(/^Description/i), {
            target: { value: 'Build modern React and TypeScript web applications.' },
        });
        fireEvent.click(screen.getByRole('button', { name: 'Save Changes' }));

        await waitFor(() => {
            expect(receivedPatch).toEqual({
                location: 'Tel Aviv',
                info: 'Build modern React and TypeScript web applications.',
            });
            expect(screen.getByText('Tel Aviv')).toBeInTheDocument();
            expect(screen.getByText('Build modern React and TypeScript web applications.')).toBeInTheDocument();
        });
    });

    it('renders non-wrapping 100% Fit Score and consistent non-squishing ghosting + quick-reject action classes', async () => {
        const staleDate = new Date(Date.now() - 45 * 24 * 60 * 60 * 1000).toISOString();
        server.use(
            http.get(`${API_URL}/api/applications`, () =>
                HttpResponse.json([
                    {
                        id: 10,
                        company: 'Acme Cloud',
                        role_id: 'Backend Engineer',
                        status: 'Applied',
                        date: staleDate,
                        last_activity_date: staleDate,
                        fit_score_deterministic: 100,
                    },
                ])
            )
        );

        const { container } = renderWithProviders(<ApplicationsPage />);
        await waitFor(() => {
            expect(screen.getByText('Acme Cloud')).toBeInTheDocument();
        });

        const fitSpan = screen.getByText('100%');
        expect(fitSpan).toHaveClass('apps-fit-score');
        expect(fitSpan.closest('td')).toHaveClass('apps-fit-cell');

        const statusSelect = container.querySelector('.apps-status-select');
        expect(statusSelect).toBeInTheDocument();
        expect(statusSelect).toHaveClass('status-select-table');

        const ghostBtn = container.querySelector('.apps-row-action-btn--ghost');
        const rejectBtn = container.querySelector('.apps-row-action-btn--reject');
        expect(ghostBtn).toHaveClass('apps-row-action-btn');
        expect(rejectBtn).toHaveClass('apps-row-action-btn');
        expect(rejectBtn).toHaveAttribute('title', 'Quick Reject');
    });
});
