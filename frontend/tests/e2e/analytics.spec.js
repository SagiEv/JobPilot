import { test, expect } from '@playwright/test';

test.describe('Analytics Journeys', () => {

  test('can view analytics and charts', async ({ page }) => {
    await page.goto('/');
    await page.getByText('Analytics', { exact: true }).first().click();
    
    const analyticsSection = page.locator('#sec-analytics');

    // Wait for the Analytics header to be visible
    await expect(analyticsSection.getByRole('heading', { name: 'Performance Analytics' })).toBeVisible();

    // Verify some of the key analytics sections are present
    await expect(analyticsSection.getByText('Conversion Funnel').first()).toBeVisible();
    await expect(analyticsSection.getByText('Monthly Volume').first()).toBeVisible();

    // Verify that the RingMeter SVG charts are rendered within the analytics page content.
    // We scope to #sec-analytics to avoid matching hidden sidebar icon SVGs.
    await expect(analyticsSection.locator('svg').first()).toBeVisible();
  });
});
