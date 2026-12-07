// Phone width and accessibility on every page. axe-core checks each page against WCAG 2.2 A and AA;
// any serious or critical violation fails the test with the rule, the element and the help link.

import { test, expect, devices } from '@playwright/test';
import type { Page } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';

// A phone viewport with touch, minus the browser choice (that is set per project in the config).
const { defaultBrowserType: _browser, ...phone } = devices['Pixel 7'];

const PAGES = [
  '/',
  '/funds',
  '/history',
  '/about',
  '/exposure',
  '/signals',
  '/decide',
  '/decide/120716',
  '/swp',
];

async function open(page: Page, path: string): Promise<void> {
  await page.goto(path);
  await expect(page.locator('body[data-ready="true"]')).toBeAttached();
}

test.describe('phone width', () => {
  test.use(phone);

  test('no page scrolls sideways at phone width (412px)', async ({ page }) => {
    for (const path of PAGES) {
      await open(page, path);
      const over = await page.evaluate(
        () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
      );
      expect(over, `${path} scrolls sideways by ${over}px`).toBeLessThanOrEqual(0);
    }
  });
});

test.describe('accessibility', () => {
  for (const path of PAGES) {
    test(`axe: no serious or critical WCAG 2.2 AA violations on ${path}`, async ({ page }) => {
      await open(page, path);
      const { violations } = await new AxeBuilder({ page })
        .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'])
        .analyze();
      const bad = violations.filter((v) => v.impact === 'serious' || v.impact === 'critical');
      const report = bad.map(
        (v) =>
          `${v.id} (${String(v.impact)}): ${v.nodes.map((n) => n.target.join(' ')).join(', ')} ${v.helpUrl}`,
      );
      expect(report, report.join('\n')).toEqual([]);
    });
  }
});
