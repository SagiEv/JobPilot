import { test, expect } from '@playwright/test';

test.describe('CV and Tailoring Journeys', () => {
  test('can tailor CV with AI and export it (mocked AI response)', async ({ page }) => {
    // Register route mocks BEFORE navigating so no reload is needed
    await page.route('**/api/settings', async (route) => {
      const response = await route.fetch();
      const json = await response.json();
      json.groq_token_set = true;
      json.ai_routing = { cvTailoring: { provider: 'groq' } };
      await route.fulfill({ response, json });
    });

    await page.route('**/api/tailor', async (route) => {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ jobId: 'mock-job-123' }),
      });
    });

    await page.route('**/api/tailor/jobs/mock-job-123', async (route) => {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          status: 'completed',
          result_data: {
            tailored_cv: '# Tailored CV\n\nThis is a mocked tailored CV response.',
            tailoring_report: { job_title: 'Software Engineer' },
            overall_score: 85,
            projected_score: 95,
          },
        }),
      });
    });

    await page.goto('/');
    await page.getByText('CV Tailoring', { exact: true }).first().click();
    await expect(page.getByRole('heading', { name: 'Tailor Your CV' })).toBeVisible();

    // Fill in job details
    await page.getByPlaceholder('https://jobs...').fill('https://example.com/job');
    await page.locator('textarea').first().fill('Looking for a React developer with Playwright experience.');

    // Select "Profile CV" source (segmented radio control)
    const profileCvRadio = page.getByRole('radio', { name: 'Profile CV' });
    await profileCvRadio.click();
    await expect(profileCvRadio).toHaveAttribute('aria-checked', 'true');

    // Run AI Tailor
    const runBtn = page.getByRole('button', { name: /Run AI Tailor/i });
    await expect(runBtn).toBeEnabled();
    await runBtn.click();

    // Verify Tailored CV Studio modal opens with score & mocked CV content
    const studioDialog = page.getByRole('dialog', { name: 'Tailored CV Studio' });
    await expect(studioDialog).toBeVisible({ timeout: 10000 });
    await expect(studioDialog.getByText('Score 85 → 95')).toBeVisible();
    await expect(studioDialog.getByText('This is a mocked tailored CV response.')).toBeVisible();

    // Test Export (Download .md from Studio modal)
    const downloadPromise = page.waitForEvent('download');
    await studioDialog.getByRole('button', { name: 'Download .md' }).click();
    const download = await downloadPromise;

    expect(download.suggestedFilename()).toBe('Tailored_CV.md');
  });
});
