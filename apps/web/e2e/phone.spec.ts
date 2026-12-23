import { expect, test, type Page } from '@playwright/test';
import { enterAs, TOMORROW } from './helpers';

test.use({ viewport: { width: 375, height: 760 }, hasTouch: true });

/** Nothing may push the page wider than the phone. */
async function fits(page: Page) {
  const extra = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  expect(extra, `${page.url()} scrolls sideways`).toBeLessThanOrEqual(0);
}

test('a passenger picks a seat without scrolling back for the button', async ({ page }) => {
  await page.goto('/');
  await fits(page);
  await page.goto(`/search?from=LOS&to=ABV&date=${TOMORROW}&pax=1`);
  await page.getByRole('link', { name: 'Select' }).first().click();
  const cabin = page.getByRole('group', { name: /^Seat map/ });
  await expect(cabin).toBeVisible();
  await fits(page);
  const box = await cabin.boundingBox();
  expect((box?.x ?? 0) + (box?.width ?? 999)).toBeLessThanOrEqual(375);

  await page
    .getByRole('button', { name: /^\d+[A-Z], Available/ })
    .first()
    .click();
  const hold = page.getByRole('button', { name: 'Hold seat for 10 minutes' });
  await expect(hold).toBeInViewport();
  await hold.click();
  await expect(page.getByRole('link', { name: 'Continue to passenger details' })).toBeInViewport();
});

test('the control centre lists flights and opens one over the page', async ({ page }) => {
  await enterAs(page, 'Ops controller');
  const board = page.getByRole('region', { name: 'Flight board' });
  await board
    .getByRole('button', { name: /^Lagos to Abuja/ })
    .first()
    .click();
  await expect(page.getByRole('complementary', { name: /^Flight SKO/ })).toBeInViewport();
  await page.getByRole('button', { name: 'Close' }).click();

  for (const name of ['Gates', 'Turnarounds', 'Recovery']) {
    await fits(page);
    await page.getByRole('link', { name, exact: true }).click();
    await expect(page.getByRole('region', { name: 'About this page' })).toBeVisible();
  }
  await fits(page);
});

test('the page guide explains the words, and stays as it was left', async ({ page }) => {
  await enterAs(page, 'Crew scheduler');
  await page.getByRole('button', { name: 'How this page works' }).click();
  await expect(page.getByText('A set of flights one crew works together')).toBeVisible();
  await page.reload();
  await page.getByRole('button', { name: 'Hide guide' }).click();
  await expect(page.getByText('A set of flights one crew works together')).toBeHidden();

  // One day at a time, and a duty opens over the list.
  await page.getByRole('button', { name: /^LOS–/ }).first().click();
  await expect(page.getByRole('complementary', { name: 'Duty details' })).toContainText('Report');
  await fits(page);
});
