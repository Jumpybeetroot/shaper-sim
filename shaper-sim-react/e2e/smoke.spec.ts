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
    const hud = page.locator('.corner-canvas-hud');
    await expect(hud).toContainText('Printed path error');
    await expect(hud).toContainText('Cross-track response');
    await expect(hud).toContainText('Along-track lag');
    await expect(hud).not.toContainText('Nozzle tracking error');
    await expect(hud).not.toContainText('High dynamic tracking error');

    const metricValue = async (label: string) => {
      const text = await hud.locator('.corner-hud-row').filter({ hasText: label }).locator('.corner-hud-value').textContent();
      return Number.parseFloat(text ?? 'NaN');
    };
    const printedPathError = await metricValue('Printed path error');
    const alongTrackLag = await metricValue('Along-track lag');
    expect(printedPathError).toBeLessThan(alongTrackLag);
    await expect(page.getByText('Printed Surface Texture Preview')).toBeVisible();
  });

  test('surface texture canvas matches its rendered size after loading and resize', async ({ page }) => {
    await page.goto('/');
    await expect(page.locator('.shaper-detail-primary').first()).toBeVisible({ timeout: 10000 });
    const canvas = page.locator('.surface-texture-canvas');
    await expect(canvas).toBeVisible({ timeout: 10000 });

    const expectCanvasToMatchCssSize = async () => {
      await expect.poll(async () => {
        const dimensions = await canvas.evaluate((element) => {
          const rect = element.getBoundingClientRect();
          const dpr = window.devicePixelRatio || 1;
          return {
            widthError: Math.abs(element.width - Math.floor(rect.width * dpr)),
            heightError: Math.abs(element.height - Math.floor(rect.height * dpr)),
          };
        });
        return Math.max(dimensions.widthError, dimensions.heightError);
      }, {
        message: 'canvas backing bitmap should catch up with its rendered CSS size',
        timeout: 5000,
      }).toBeLessThanOrEqual(1);
    };

    await expectCanvasToMatchCssSize();
    await page.setViewportSize({ width: 900, height: 800 });
    await expectCanvasToMatchCssSize();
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
