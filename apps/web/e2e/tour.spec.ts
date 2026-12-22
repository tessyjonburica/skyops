import { expect, test } from '@playwright/test';

test('the guided tour runs from the landing page to the rebooked passenger', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'Take the 5-step tour' }).click();
  const tour = page.getByRole('complementary', { name: 'Guided tour' });

  await expect(tour).toContainText('Step 1 of 5');
  await expect(page).toHaveURL(/\/search\?.*to=ABV/);
  await expect(page.getByRole('link', { name: 'Select' }).first()).toBeVisible();
  await expect(page.getByText('Ada Passenger').filter({ visible: true })).toBeVisible();
  await tour.getByRole('button', { name: 'Go to the control centre' }).click();

  await expect(tour).toContainText('Step 2 of 5');
  await expect(page.getByRole('region', { name: 'Flight board' })).toBeVisible();
  await page.getByRole('link', { name: 'SkyOps Control' }).click();
  await tour.getByRole('button', { name: 'Back to this step' }).click();
  await expect(page).toHaveURL('/ops');
  await tour.getByRole('button', { name: 'Break something' }).click();

  await expect(tour).toContainText('Step 3 of 5');
  await page.getByRole('button', { name: 'Run the bad day' }).click();

  await expect(tour).toContainText('Step 4 of 5');
  await tour.getByRole('button', { name: 'See it as the passenger' }).click();
  await expect(tour.getByRole('alert')).toContainText('Approve and apply');
  await page.getByRole('button', { name: 'Approve and apply' }).click();
  await expect(page.getByText(/^Plan applied/)).toBeVisible();
  await tour.getByRole('button', { name: 'See it as the passenger' }).click();

  await expect(tour).toContainText('Step 5 of 5');
  await expect(page.getByRole('region', { name: 'Your flight was disrupted' })).toBeVisible();
  await tour.getByRole('button', { name: 'Finish at the crew roster' }).click();
  await expect(page.getByRole('heading', { name: 'Crew roster' })).toBeVisible();
  await expect(tour).toBeHidden();
});
