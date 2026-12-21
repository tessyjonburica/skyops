import { expect, test } from '@playwright/test';
import { book, enterAs, pay, TODAY } from './helpers';

test('a cancelled flight is recovered: plan, approval, passenger rebooked', async ({
  page,
  browser,
}) => {
  const trip = await book(page, {
    from: 'LOS',
    to: 'PHC',
    date: TODAY,
    firstName: 'Chika',
    lastName: 'Nnadi',
  });
  await pay(page);
  await expect(page.getByText('Ticketed').first()).toBeVisible();

  const occ = await browser.newContext();
  const ops = await occ.newPage();
  await enterAs(ops, 'Ops controller');
  const board = ops.getByRole('region', { name: 'Flight board' });
  await board.getByRole('button', { name: trip.flightNo, exact: true }).click();
  const drawer = ops.getByRole('complementary', { name: `Flight ${trip.flightNo}` });
  await drawer.getByRole('button', { name: 'Cancel flight' }).click();
  await drawer.getByLabel('Reason').fill('Aircraft technical fault');
  await drawer.getByRole('button', { name: 'Cancel flight' }).last().click();

  await ops.getByRole('link', { name: /recovery plan/ }).click();
  await expect(ops.getByRole('heading', { name: 'Recovery plan' })).toBeVisible();
  const passengers = ops.getByRole('region', { name: 'Passengers, in rebooking order' });
  await expect(passengers).toContainText(trip.locator);
  await ops.getByRole('button', { name: 'Approve and apply' }).click();
  await expect(ops.getByText(/^Plan applied/)).toBeVisible();
  await expect(ops.getByRole('button', { name: 'Roll back' })).toBeEnabled();
  await occ.close();

  await page.reload();
  const offer = page.getByRole('region', { name: 'Your flight was disrupted' });
  await expect(offer).toContainText('Keep the new flight we booked');
  await offer.getByRole('button', { name: 'Confirm my choice' }).click();
  await expect(page.getByText('You kept the new flight we booked.')).toBeVisible();
});

test('the bad day is approved, then rolled back', async ({ page }) => {
  await enterAs(page, 'Ops controller');
  await page.getByRole('link', { name: 'Recovery', exact: true }).click();
  await page.getByRole('button', { name: 'Run the bad day' }).click();
  await expect(page).toHaveURL(/\/ops\/recovery\/.+/);

  const passengers = page.getByRole('region', { name: 'Passengers, in rebooking order' });
  for (const name of ['Tobi Okon', 'Funmilayo Adeyemi', 'Chinedu Eze'])
    await expect(passengers).toContainText(name);

  await page.getByRole('button', { name: 'Approve and apply' }).click();
  await expect(page.getByText(/^Plan applied/)).toBeVisible();
  await page.getByRole('button', { name: 'Roll back' }).click();
  await expect(page.getByText(/^Plan rolled back/)).toBeVisible();
  await expect(page.getByText('Rolled back', { exact: true })).toBeVisible();
});
