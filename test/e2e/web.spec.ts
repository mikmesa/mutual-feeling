// End-to-end flows in a real browser. Every element is found by data-testid (or role), and
// <body data-ready="true"> marks a hydrated page. Playwright waits for each locator on its own, so there
// are no sleeps and no stale-element retries.

import { test, expect } from '@playwright/test';
import type { Locator, Page } from '@playwright/test';

async function open(page: Page, path = '/'): Promise<void> {
  await page.goto(path);
  await expect(page.locator('body[data-ready="true"]')).toBeAttached();
}

const fundRow = (page: Page, code: string): Locator =>
  page.locator(`[data-testid="funds-row"][data-code="${code}"]`);

test('report shows the label, five fund cards, market strip, headlines and disclaimer', async ({ page }) => {
  await open(page);
  await expect(page.getByTestId('report-label')).toHaveText(
    /^(No action needed|One fund worth watching|Consider reviewing your allocation)$/,
  );
  await expect(page.getByTestId('report-reason')).not.toBeEmpty();
  await expect(page.getByTestId('what-changed')).toContainText('What changed since last week');
  await expect(page.getByTestId('what-changed-item')).toHaveCount(2);
  const cards = page.getByTestId('fund-card');
  await expect(cards).toHaveCount(5);
  for (const card of await cards.all()) {
    await expect(card.getByTestId('fund-sentence')).toHaveCount(3);
    await expect(card.getByTestId('fund-return-wow')).toHaveText(/^[+−]?\d+\.\d{2}%$/);
    await expect(card.getByTestId('fund-attribution')).toHaveText(/^(Market-wide|Segment-wide|This fund)$/);
  }
  await expect(page.getByTestId('market-index')).toHaveCount(3);
  await expect(page.getByTestId('caveat-item').first()).toBeVisible();
  await expect(page.getByTestId('headline-item').first()).toBeVisible();
  await expect(page.getByTestId('market-headline-item')).toHaveCount(2);
  await expect(page.getByTestId('market-headlines').locator('h3')).toHaveText(/headlines this week/i);
  for (const name of await page.getByTestId('fund-name').allInnerTexts())
    expect(name.length).toBeLessThanOrEqual(40);
  await expect(page.getByTestId('report-as-of')).toContainText('Week ending');
  await expect(page.getByTestId('footer-disclaimer')).toContainText('not investment advice');
});

test('the funds page opens with no login and sets no cookie', async ({ page, context }) => {
  await open(page, '/funds');
  await expect(page.getByTestId('funds-row')).toHaveCount(5);
  await expect(page.getByTestId('funds-add-code')).toBeVisible();
  expect(await context.cookies()).toEqual([]);
});

test('add a fund: live preview, save with a SIP, then remove it', async ({ page }) => {
  await open(page, '/funds');
  await expect(page.getByTestId('funds-row')).toHaveCount(5);
  await expect(page.getByTestId('funds-add-submit')).toBeDisabled();
  await page.getByTestId('funds-add-code').fill('122639');
  await expect(page.getByTestId('funds-preview-name')).toContainText('Parag Parikh Flexi Cap');
  await expect(page.getByTestId('funds-preview-benchmark')).toContainText('Nifty 500');
  await expect(page.getByTestId('funds-preview-nav')).toContainText('₹');
  await expect(page.getByTestId('funds-add-submit')).toBeEnabled();
  await page.getByTestId('funds-add-sip').fill('4000');
  await page.getByTestId('funds-add-submit').click();
  await expect(page.getByTestId('funds-row')).toHaveCount(6);
  await expect(page.getByTestId('funds-add-done')).toContainText('Added');
  await expect(fundRow(page, '122639')).toContainText('₹4,000');

  await fundRow(page, '122639').getByTestId('funds-remove').click();
  await page.getByTestId('funds-remove-confirm').click();
  await expect(page.getByTestId('funds-row')).toHaveCount(5);
  await expect(page.locator('[data-code="122639"]')).toHaveCount(0);
});

test('an IDCW scheme code is rejected with a plain message', async ({ page }) => {
  await open(page, '/funds');
  await page.getByTestId('funds-add-code').fill('199999');
  await expect(page.getByTestId('funds-add-error')).toContainText('IDCW');
  await expect(page.getByTestId('funds-add-error')).toContainText('Growth version');
  await expect(page.getByTestId('funds-add-submit')).toBeDisabled();
  await expect(page.getByTestId('funds-row')).toHaveCount(5);
});

test('the SIP amount of a fund can be changed', async ({ page }) => {
  await open(page, '/funds');
  const row = fundRow(page, '119016');
  await row.getByTestId('funds-sip').fill('7500');
  await row.getByTestId('funds-save').click();
  await expect(row).toContainText('₹7,500');
});

test('a run-now button answers', async ({ page }) => {
  await open(page, '/funds');
  await page.getByTestId('run-daily').click();
  await expect(page.getByTestId('run-msg')).not.toBeEmpty();
});

test('history shows 12 weeks per fund with a sparkline', async ({ page }) => {
  await open(page, '/history');
  const tables = page.getByTestId('history-table');
  await expect(tables).toHaveCount(5);
  for (const t of await tables.all()) await expect(t.getByTestId('history-row')).toHaveCount(12);
  await expect(page.getByTestId('history-sparkline')).toHaveCount(5);
  await expect(page.getByTestId('history-report-row').first()).toBeVisible();
});

test('navigation works and an unknown address shows the not-found page', async ({ page }) => {
  await open(page);
  await page.getByTestId('nav-about').click();
  await expect(page.getByTestId('about')).toBeVisible();
  await open(page, '/no-such-page');
  await expect(page.getByTestId('not-found')).toBeVisible();
});

test('pointer links render and navigate', async ({ page }) => {
  await open(page);
  await expect(page.getByTestId('report-pointer-text')).toContainText('what this data cannot see');
  for (const key of ['exposure', 'signals', 'decide']) {
    const link = page.getByTestId(`pointer-link-${key}`);
    await expect(link).toBeVisible();
    await expect(link).toHaveAttribute('href', new RegExp(`/${key}$`));
  }
  for (const key of ['exposure', 'signals', 'decide']) {
    await open(page);
    await page.getByTestId(`pointer-link-${key}`).click();
    await expect(page).toHaveURL(new RegExp(`/${key}/?$`));
    await expect(page.locator('body[data-ready="true"]')).toBeAttached();
    await expect(page.locator('main')).toBeVisible();
  }
});

test('a signal added on the site needs a note and is labelled neutrally', async ({ page }) => {
  await open(page, '/signals');
  await expect(page.getByTestId('advice-banner')).toContainText(/not advice/i);
  await page.getByTestId('signal-fund').selectOption('120716');
  await page.getByTestId('signal-direction').selectOption('down');
  await page.getByTestId('signal-submit').click();
  await expect(page.getByTestId('signal-msg')).toContainText(/note/i);
  await expect(page.getByTestId('signal-item')).toHaveCount(0);
  await page.getByTestId('signal-note').fill('Fund manager mentioned a rising cash position');
  await page.getByTestId('signal-submit').click();
  await expect(page.getByTestId('signal-label').first()).toHaveText('Added on the site');
  await expect(page.getByTestId('signal-feed')).toContainText('rising cash position');
  await expect(page.getByTestId('signal-item').first()).toHaveAttribute('data-author', 'meera');
});

test('the edit log lists changes made through the site, without addresses', async ({ page, request }) => {
  await open(page, '/signals');
  await page.getByTestId('signal-fund').selectOption('120716');
  await page.getByTestId('signal-direction').selectOption('down');
  await page.getByTestId('signal-submit').click();
  await open(page, '/edits');
  await expect(page.getByTestId('edit-row').first()).toBeVisible();
  const res = await request.get('/api/edits');
  const body = (await res.json()) as { edits: Record<string, unknown>[] };
  expect(body.edits.length).toBeGreaterThan(0);
  for (const e of body.edits) expect(e).not.toHaveProperty('client');
  await open(page, '/');
  await expect(page.getByTestId('footer-edits')).toHaveAttribute('href', '/edits');
});

test('a decision needs a reason, then shows as the last decision', async ({ page }) => {
  await open(page, '/decide/120716');
  await expect(page.getByTestId('blind-spot').first()).toBeVisible();
  await page.getByTestId('decision-submit').click();
  await expect(page.getByTestId('decision-msg')).toContainText(/reason/i);
  await expect(page.getByTestId('last-decision')).toHaveCount(0);
  await page.getByTestId('decision-action').selectOption('watch');
  await page
    .getByTestId('decision-reason')
    .fill('Gap to similar funds is widening, will look again next month');
  await page.getByTestId('decision-submit').click();
  await expect(page.getByTestId('last-decision')).toContainText('Gap to similar funds');
});

test('SWP planner validates, then shows three cases', async ({ page }) => {
  await open(page, '/swp');
  await expect(page.getByTestId('advice-banner')).toContainText(/not advice/i);
  await page.getByTestId('swp-submit').click();
  await expect(page.getByTestId('swp-error')).toBeVisible();
  for (const [name, val] of [
    ['corpus', '5000000'],
    ['monthly', '30000'],
    ['years', '20'],
    ['r1', '4'],
    ['r2', '8'],
    ['r3', '12'],
  ] as const)
    await page.getByTestId(`swp-${name}`).fill(val);
  await page.getByTestId('swp-submit').click();
  await expect(page.getByTestId('swp-case')).toHaveCount(3);
  await expect(page.getByTestId('swp-illustration')).toContainText('Illustration only');
});

test('exposure shows an empty state, and the decision pages are in the nav', async ({ page }) => {
  await open(page, '/exposure');
  await expect(page.getByTestId('exposure-empty').or(page.getByTestId('exposure-sectors'))).toBeVisible();
  for (const key of ['exposure', 'signals', 'decide', 'swp'])
    await expect(page.getByTestId(`nav-${key}`)).toBeVisible();
});
