import { expect, test, type Page } from '@playwright/test';
import { book, enterAs, TOMORROW } from './helpers';

async function switchTo(page: Page, role: string) {
  await page.getByRole('button', { name: /^(Switch role|Choose a role)/ }).click();
  await page
    .getByRole('list', { name: 'Demo roles' })
    .getByRole('button', { name: new RegExp(`^${role}`) })
    .click();
}

test('the role menu switches from any page, and each role keeps its place', async ({ page }) => {
  await enterAs(page, 'Passenger');
  const trip = await book(page, {
    from: 'LOS',
    to: 'PHC',
    date: TOMORROW,
    firstName: 'Kemi',
    lastName: 'Switch',
  });

  // The agent finds what the passenger just booked, without typing anything.
  await switchTo(page, 'Reservations agent');
  await expect(page).toHaveURL('/agent');
  await page.getByRole('link', { name: new RegExp(trip.locator) }).click();
  await expect(page.getByText('Kemi Switch').first()).toBeVisible();

  await switchTo(page, 'Ops controller');
  await expect(page).toHaveURL('/ops');
  await expect(page.getByRole('region', { name: 'Flight board' })).toBeVisible();
  await page.getByRole('link', { name: 'Gates' }).click();
  await expect(page).toHaveURL(/\/ops\/gates/);

  await switchTo(page, 'Passenger');
  await expect(page).toHaveURL(`/booking/${trip.locator}`);
  await switchTo(page, 'Ops controller');
  await expect(page).toHaveURL(/\/ops\/gates/);
});

test('going back to a role signs in without asking the API again', async ({ page }) => {
  let logins = 0;
  page.on('request', (r) => {
    if (r.method() === 'POST' && r.url().endsWith('/auth/login')) logins += 1;
  });
  await enterAs(page, 'Ops controller');
  await switchTo(page, 'Crew scheduler');
  await expect(page.getByRole('heading', { name: 'Crew roster' })).toBeVisible();
  await switchTo(page, 'Ops controller');
  await expect(page.getByRole('region', { name: 'Flight board' })).toBeVisible();
  expect(logins).toBe(2);
});

test('a page for another role offers to become them, in place', async ({ page }) => {
  await page.goto('/ops/turnarounds');
  await page.getByRole('button', { name: 'Continue as ops controller' }).click();
  await expect(page).toHaveURL('/ops/turnarounds');
  await expect(page.getByRole('button', { name: /Emeka Controller/ })).toBeVisible();
  await expect(page.getByText('Ops controllers only')).toBeHidden();
});

test('a demo link opens already signed in, and a dead session signs in again', async ({ page }) => {
  await page.goto('/demo/crew');
  await expect(page).toHaveURL('/crew');
  await expect(page.getByRole('heading', { name: 'Crew roster' })).toBeVisible();

  await page.evaluate(() => {
    const session = JSON.parse(localStorage.getItem('skyops.session') ?? '{}') as object;
    localStorage.setItem(
      'skyops.session',
      JSON.stringify({ ...session, accessToken: 'expired', refreshToken: 'expired' }),
    );
  });
  await page.reload();
  await expect(page.getByRole('button', { name: /^LOS–.*, legal/ }).first()).toBeVisible();
  await expect(page.getByRole('button', { name: /Ngozi Scheduler/ })).toBeVisible();
});

test('the role menu closes with Escape, and signs out', async ({ page }) => {
  await enterAs(page, 'Admin');
  const chip = page.getByRole('button', { name: /^Switch role/ });
  await chip.click();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('list', { name: 'Demo roles' })).toBeHidden();
  await expect(chip).toBeFocused();
  await chip.click();
  await page.getByRole('button', { name: 'Sign out' }).click();
  await expect(page.getByRole('button', { name: 'Choose a role' })).toBeVisible();
  await expect(page.getByText('Admins only')).toBeVisible();
});
