import { expect, test } from '@playwright/test';
import { enterAs } from './helpers';

test('the ops day opens planned, and a delay reaches the board', async ({ page }) => {
  await enterAs(page, 'Ops controller');
  const board = page.getByRole('region', { name: 'Flight board' });
  await expect(board.getByRole('row')).not.toHaveCount(1);
  // The demo reset plans gates too.
  await expect(page.getByText(/needs a gate/)).toHaveCount(0);

  const flight = board.getByRole('row').filter({ hasText: 'LOS–ACC' }).last();
  await flight.getByRole('button').click();
  await expect(page.getByRole('button', { name: /^Delay D/ })).toBeVisible();
  // The drawer takes focus once it listens for its shortcuts.
  await expect(page.getByRole('button', { name: 'Close' })).toBeFocused();
  await page.keyboard.press('d');
  await page.getByLabel('Minutes late').fill('45');
  await page.getByRole('button', { name: 'Delay flight' }).click();
  await expect(flight).toContainText('Delayed');
  await expect(flight).toContainText('+45');
});

test('the crew scheduler sees why a delay would make a duty illegal', async ({ page }) => {
  await enterAs(page, 'Crew scheduler');
  await expect(page.getByRole('heading', { name: 'Crew roster' })).toBeVisible();
  await page
    .getByRole('button', { name: /^LOS–.*, legal/ })
    .first()
    .click();
  const duty = page.getByRole('complementary', { name: 'Duty details' });
  await duty.getByRole('button', { name: 'What if delayed?' }).click();
  await duty.getByLabel('Late by (min)').fill('900');
  await duty.getByRole('button', { name: 'Check', exact: true }).click();
  await expect(duty.getByRole('status')).toContainText('Illegal');
  await expect(duty.getByRole('status')).toContainText('limit');
});

test('passengers are kept out of the staff tools', async ({ page }) => {
  await enterAs(page, 'Passenger');
  await page.goto('/ops');
  await expect(page.getByText('for ops controllers and admins')).toBeVisible();
  await page.goto('/crew');
  await expect(page.getByText('Crew schedulers only')).toBeVisible();
  await page.goto('/admin');
  await expect(page.getByText('Admins only')).toBeVisible();
});
