import { test, expect } from '@playwright/test';

const MOCK_SUGGEST_RESPONSE = {
  query: 'ACME',
  sources: {
    theworker: { status: 'ok', count: 2, catalogCount: 11530, catalogAgeMs: 1000, error: null },
  },
  suggestions: [
    {
      source: 'theworker',
      sourceId: '/company/interviews/ACME מערכות/ACME Systems',
      displayName: 'ACME מערכות',
      englishAlias: 'ACME Systems',
      url: 'https://www.theworker.co.il/company/interviews/ACME',
      matchScore: 0.95,
    },
    {
      source: 'theworker',
      sourceId: '/company/interviews/א.ק.מ.י מערכות/Acme',
      displayName: 'א.ק.מ.י מערכות',
      englishAlias: 'Acme',
      url: 'https://www.theworker.co.il/company/interviews/Acme',
      matchScore: 1,
    },
  ],
};

const MOCK_GATHER_RESPONSE = {
  linkedApplication: null,
  scoringContext: null,
  sources: {
    theworker: {
      status: 'ok',
      pagesFetched: 5,
      hasMorePages: false,
      nextPage: null,
      cached: false,
      count: 2,
      error: null,
    },
  },
  targetResults: [
    {
      source: 'theworker',
      sourceId: '/company/interviews/ACME מערכות/ACME Systems',
      displayName: 'ACME מערכות',
      status: 'ok',
      count: 2,
      pagesFetched: 5,
      hasMorePages: false,
      nextPage: null,
      cached: false,
      error: null,
    },
  ],
  totalCount: 2,
  items: [
    {
      source: 'theworker',
      externalId: '1001',
      companyDisplay: 'ACME מערכות',
      role: 'מפתח C#',
      interviewDate: 'מרץ 2025',
      postedDate: '10.04.2026',
      processDetails: '- שיחת היכרות\n- ראיון טכני',
      questions: 'שאלות טכניות על C# ותרגיל מליטקוד',
      answers: ['תשובה לדוגמה על ניהול זיכרון'],
      sourceUrl: 'https://www.theworker.co.il/company/interviews/ACME',
      relevance: null,
    },
    {
      source: 'theworker',
      externalId: '1002',
      companyDisplay: 'ACME מערכות',
      role: 'מתאם תפעול',
      interviewDate: 'נובמבר 2025',
      postedDate: '18.12.2025',
      processDetails: 'שיחת היכרות כללית',
      questions: 'שאלות רקע כלליות',
      answers: [],
      sourceUrl: 'https://www.theworker.co.il/company/interviews/ACME',
      relevance: null,
    },
  ],
};

test.describe('Interview Recon Journeys', () => {
  test('supports live company suggestions, live relevance scoring, bookmarking, multi-select hide, and All view', async ({ page }) => {
    await page.route('**/api/recon/suggest**', async (route) => {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify(MOCK_SUGGEST_RESPONSE),
      });
    });

    await page.route('**/api/recon/gather', async (route) => {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify(MOCK_GATHER_RESPONSE),
      });
    });

    await page.goto('/');
    await page.locator('.sidebar .nav-item', { hasText: 'Company Intel' }).click();
    await expect(page.getByRole('heading', { name: 'Company Intel', exact: true })).toBeVisible({ timeout: 10000 });

    // Type ACME and select a suggested variant
    const companyInput = page.locator('#recon-company-input');
    await companyInput.fill('ACME');

    const firstOption = page.getByRole('option', { name: /ACME מערכות/i });
    await expect(firstOption).toBeVisible();
    await firstOption.click();

    // Gather questions without target role -> relevance stays null
    const gatherResponsePromise = page.waitForResponse(
      (res) => res.url().includes('/api/recon/gather') && res.request().method() === 'POST'
    );
    await page.getByRole('button', { name: /Get Intel/i }).click();
    const gatherRes = await gatherResponsePromise;
    expect(gatherRes.ok()).toBeTruthy();

    const devCard = page.getByTestId('recon-card-1001');
    const opsCard = page.getByTestId('recon-card-1002');
    await expect(devCard).toBeVisible();
    await expect(opsCard).toBeVisible();
    await expect(page.getByTestId('recon-score-1001')).not.toBeVisible();

    // Open Scoring drawer and type target role -> instant live relevance scoring without re-scraping
    await page.getByRole('button', { name: /Scoring/i }).click();
    await page.locator('#recon-role-input').fill('C# Backend Developer');
    await expect(page.getByTestId('recon-score-1001')).toContainText(/Strong Match/i);

    // Star the C# card and verify Starred tab
    await devCard.getByRole('button', { name: 'Star interview' }).click();
    await expect(page.getByRole('tab', { name: /Starred \(1\)/ })).toBeVisible();

    // Multi-select the Operations card and bulk Hide
    await opsCard.getByRole('checkbox').click();
    const bulkBar = page.getByRole('region', { name: 'Bulk actions' });
    await expect(bulkBar).toBeVisible();
    await bulkBar.getByRole('button', { name: 'Hide (1)', exact: true }).click();
    await expect(opsCard).not.toBeVisible();

    // All tab shows both cards and allows Unhide
    await page.getByRole('tab', { name: /All \(2\)/ }).click();
    await expect(devCard).toBeVisible();
    await expect(opsCard).toBeVisible();
    await opsCard.getByRole('button', { name: 'Unhide interview' }).click();
    await expect(page.getByRole('tab', { name: /Active \(2\)/ })).toBeVisible();
  });
});
