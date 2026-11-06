import AxeBuilder from '@axe-core/playwright';
import { expect, test } from '@playwright/test';

test('la página inicial en alemán carga con lang="de"', async ({ page }) => {
  await page.goto('/de');
  await expect(page.locator('html')).toHaveAttribute('lang', 'de');
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
});

test('la página inicial no tiene violaciones de accesibilidad detectables por axe', async ({ page }) => {
  await page.goto('/de');
  const results = await new AxeBuilder({ page }).analyze();
  expect(results.violations).toEqual([]);
});

test('no hay scroll horizontal a 375 px (NFR-002)', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await page.goto('/de');
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth);
  expect(overflow).toBe(false);
});
