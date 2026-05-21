import { test, expect } from '@playwright/test';

test.describe('shaper-sim smoke tests', () => {
  test('app loads without crashing', async ({ page }) => {
    await page.goto('/');
    // The app renders the main heading
    await expect(page.locator('h1')).toContainText('Predicted ADXL Resonance');
    // No error boundary visible
    await expect(page.locator('text=Something went wrong')).not.toBeVisible();
  });

  test('worker returns shaper recommendations', async ({ page }) => {
    await page.goto('/');
    // Wait for the shaper detail to appear (means worker completed)
    // The "Calculating..." text should be replaced by actual shaper info
    await expect(page.locator('.shaper-detail-primary').first()).toBeVisible({ timeout: 10000 });
    // Should show a frequency value (e.g., "ZV @ 52.3 Hz")
    const text = await page.locator('.shaper-detail-primary').first().textContent();
    expect(text).toMatch(/@ \d+\.\d+ Hz/);
  });

  test('PSD graph renders', async ({ page }) => {
    await page.goto('/');
    // Chart.js renders into a canvas
    await expect(page.locator('canvas').first()).toBeVisible({ timeout: 10000 });
  });

  test('switching X/Y axis works', async ({ page }) => {
    await page.goto('/');
    // Wait for initial load
    await expect(page.locator('.shaper-detail-primary').first()).toBeVisible({ timeout: 10000 });

    // Switch to Y axis
    await page.locator('select').filter({ hasText: 'X Axis' }).selectOption('y');
    // Should still show shaper details (Y axis)
    await expect(page.locator('.shaper-detail-primary').first()).toBeVisible();
  });

  test('switching PSD/step mode works', async ({ page }) => {
    await page.goto('/');
    await expect(page.locator('.shaper-detail-primary').first()).toBeVisible({ timeout: 10000 });

    // Switch to step response mode
    await page.locator('select').filter({ hasText: 'Frequency (PSD)' }).selectOption('step');
    // Chart should still be visible
    await expect(page.locator('canvas').first()).toBeVisible();
  });

  test('corner simulation section renders after worker completes', async ({ page }) => {
    await page.goto('/');
    await expect(page.locator('.shaper-detail-primary').first()).toBeVisible({ timeout: 10000 });
    await expect(page.getByText('2D Corner Ringing & Smoothing Simulation')).toBeVisible();
    await expect(page.locator('.corner-sim-canvas')).toBeVisible({ timeout: 10000 });
    await expect(page.getByText('Printed Surface Texture Preview')).toBeVisible();
  });

  test('shaper selector is available in PSD mode', async ({ page }) => {
    await page.goto('/');
    await expect(page.locator('.shaper-detail-primary').first()).toBeVisible({ timeout: 10000 });
    const shaperSelect = page.locator('select.toggle-select').filter({ has: page.locator('option[value="recommended"]') });
    await expect(shaperSelect).toBeVisible();
    await shaperSelect.selectOption('zv');
    await expect(shaperSelect).toHaveValue('zv');
  });

  test('reset/default flow works', async ({ page }) => {
    await page.goto('/');
    await expect(page.locator('.shaper-detail-primary').first()).toBeVisible({ timeout: 10000 });

    // Accept the confirm dialog
    page.on('dialog', dialog => dialog.accept());
    // Click reset button (it's in the sidebar — "Reset All Defaults")
    await page.getByRole('button', { name: 'Reset All Defaults' }).click();
    // App should still work after reset
    await expect(page.locator('.shaper-detail-primary').first()).toBeVisible({ timeout: 10000 });
  });
});
