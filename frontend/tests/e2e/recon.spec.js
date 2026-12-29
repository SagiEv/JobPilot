import { test, expect } from '@playwright/test';

const MOCK_SUGGEST_RESPONSE = {
  query: 'IBI',
  sources: {
    theworker: { status: 'ok', count: 2, catalogCount: 11530, catalogAgeMs: 1000, error: null },
  },
  suggestions: [
    {
      source: 'theworker',
      sourceId: '/company/interviews/IBI בית השקעות/IBI investment house',
      displayName: 'IBI בית השקעות',
      englishAlias: 'IBI investment house',
      url: 'https://www.theworker.co.il/company/interviews/IBI',
      matchScore: 0.95,
    },
    {
      source: 'theworker',
      sourceId: '/company/interviews/אי.בי.אי בית השקעות/Ibi',
      displayName: 'אי.בי.אי בית השקעות',
      englishAlias: 'Ibi',
      url: 'https://www.theworker.co.il/company/interviews/Ibi',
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
      sourceId: '/company/interviews/IBI בית השקעות/IBI investment house',
      displayName: 'IBI בית השקעות',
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
      externalId: '66342',
      companyDisplay: 'IBI בית השקעות',
      role: 'מפתח C#',
      interviewDate: 'יולי 2024',
      postedDate: '01.05.2026',
      processDetails: '- ראיון טלפוני טכני\n- ראיון טכני בזום',
      questions: 'שאלות על פיצ׳רים של השפה C# ושאלות 2sum מליטקוד',
      answers: ['להסביר על Garbage Collector'],
      sourceUrl: 'https://www.theworker.co.il/company/interviews/IBI',
      relevance: null,
    },
    {
      source: 'theworker',
      externalId: '65127',
      companyDisplay: 'IBI בית השקעות',
      role: 'מתפעל',
      interviewDate: 'אוקטובר 2025',
      postedDate: '14.11.2025',
      processDetails: 'מבחני פסיפס לאחר ראיון HR',
      questions: 'ספר על עצמך',
      answers: [],
      sourceUrl: 'https://www.theworker.co.il/company/interviews/IBI',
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
    await expect(page.getByRole('heading', { name: 'Company Intel' })).toBeVisible({ timeout: 10000 });

    // Type IBI and select a suggested variant
    const companyInput = page.locator('#recon-company-input');
    await companyInput.fill('IBI');

    const firstOption = page.getByRole('option', { name: /IBI בית השקעות/i });
    await expect(firstOption).toBeVisible();
    await firstOption.click();

    // Gather questions without target role -> relevance stays null
    const gatherResponsePromise = page.waitForResponse(
      (res) => res.url().includes('/api/recon/gather') && res.request().method() === 'POST'
    );
    await page.getByRole('button', { name: /Get Intel/i }).click();
    const gatherRes = await gatherResponsePromise;
    expect(gatherRes.ok()).toBeTruthy();

    const devCard = page.getByTestId('recon-card-66342');
    const opsCard = page.getByTestId('recon-card-65127');
    await expect(devCard).toBeVisible();
    await expect(opsCard).toBeVisible();
    await expect(page.getByTestId('recon-score-66342')).not.toBeVisible();

    // Open Scoring drawer and type target role -> instant live relevance scoring without re-scraping
    await page.getByRole('button', { name: /Scoring/i }).click();
    await page.locator('#recon-role-input').fill('C# Backend Developer');
    await expect(page.getByTestId('recon-score-66342')).toContainText(/Strong Match/i);

    // Star the C# card and verify Starred tab
    await devCard.getByRole('button', { name: 'Star interview' }).click();
    await expect(page.getByRole('tab', { name: /Starred \(1\)/ })).toBeVisible();

    // Multi-select the Operations card and bulk Hide
    await opsCard.getByRole('checkbox').click();
    await expect(page.getByRole('region', { name: 'Bulk actions' })).toBeVisible();
    await page.getByRole('button', { name: 'Hide (1)' }).click();
    await expect(opsCard).not.toBeVisible();

    // All tab shows both cards and allows Unhide
    await page.getByRole('tab', { name: /All \(2\)/ }).click();
    await expect(devCard).toBeVisible();
    await expect(opsCard).toBeVisible();
    await opsCard.getByRole('button', { name: 'Unhide interview' }).click();
    await expect(page.getByRole('tab', { name: /Active \(2\)/ })).toBeVisible();
  });
});
