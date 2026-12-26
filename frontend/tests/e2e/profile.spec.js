import { test, expect } from '@playwright/test';

test.describe('CV Editor & Candidate Data', () => {
  test.beforeEach(async ({ page }) => {
    // Navigate to root (Dashboard) which uses the globally authenticated state
    await page.goto('/');

    // Ensure Dashboard is fully loaded by waiting for its specific heading
    await expect(page.getByRole('heading', { name: 'Welcome back, Job Hunter!' })).toBeVisible({ timeout: 10000 });
  });

  test('should render CV Editor with Personal Info and editable CV File Name', async ({ page }) => {
    await page.getByText('CV Editor', { exact: true }).first().click();

    await expect(page.locator('.profile-grid')).toBeVisible({ timeout: 15000 });
    await expect(page.getByText('Personal Info').first()).toBeVisible({ timeout: 10000 });
    const renameBtn = page.getByRole('button', { name: 'Rename CV version' });
    await expect(renameBtn).toBeVisible({ timeout: 10000 });
    await renameBtn.click();
    await expect(page.getByLabel('CV File Name')).toBeVisible({ timeout: 10000 });
  });

  test('should display toast when trying to add empty experience in Candidate Data', async ({ page }) => {
    await page.getByText('Candidate Data', { exact: true }).first().click();

    await expect(page.getByRole('tab', { name: /^CV/ })).toHaveAttribute('aria-selected', 'true', { timeout: 15000 });
    const careerTab = page.getByRole('tab', { name: 'Career & Goals' });
    await expect(careerTab).toBeVisible({ timeout: 10000 });
    await careerTab.click();

    const currentExpSection = page.locator('.experience-editor').filter({ hasText: 'Current Position' });
    const addRoleBtn = currentExpSection.locator('button', { hasText: '+ Add Position' });

    // Add one role (if list is empty, this adds an empty role)
    await addRoleBtn.click();

    // Attempt to add another role while the previous one is still empty
    await addRoleBtn.click();

    // Verify toast appears
    await expect(
      page.getByText('Please fill out the existing experience before adding a new one.').first()
    ).toBeVisible({ timeout: 5000 });
  });
});
