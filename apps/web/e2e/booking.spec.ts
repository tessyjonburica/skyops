import { expect, test } from '@playwright/test';
import { book, pay, TODAY, TOMORROW } from './helpers';

test('a guest books, survives a declined card, checks in and gets a boarding pass', async ({
  page,
}) => {
  const trip = await book(page, {
    from: 'LOS',
    to: 'ABV',
    date: TODAY,
    firstName: 'Amaka',
    lastName: 'Obi',
    last: true,
  });
  await expect(page.getByText('Awaiting payment').first()).toBeVisible();

  await pay(page, 'Declines');
  await expect(page.getByRole('alert').filter({ hasText: 'Not paid' })).toBeVisible();
  await pay(page);
  await expect(page.getByText('Ticketed').first()).toBeVisible();

  await page.getByRole('button', { name: 'Check in' }).click();
  await expect(page).toHaveURL(/boarding-pass$/);
  const pass = page.getByRole('article', { name: /Boarding pass for Amaka Obi/i });
  await expect(pass).toContainText(trip.flightNo);
  await expect(pass).toContainText(trip.seat);
});

test('both directions of a return trip are booked together', async ({ page }) => {
  await page.goto(`/search?from=LOS&to=ABV&date=${TOMORROW}&returnDate=${TOMORROW}&pax=1`);
  const back = page.getByRole('region', { name: /^Return/ });
  await expect(back.getByText('Select your outbound flight first').first()).toBeVisible();
  await page
    .getByRole('region', { name: /^Outbound/ })
    .getByRole('link', { name: 'Select' })
    .first()
    .click();
  await expect(page.getByRole('link', { name: 'Change', exact: true })).toBeVisible();
  await back.getByRole('link', { name: 'Select' }).last().click();

  const hold = page.getByRole('button', { name: 'Hold seat for 10 minutes' });
  const flights = page.getByRole('navigation', { name: 'Flights in this trip' });
  for (const flight of ['Flight 1', 'Flight 2']) {
    await expect(flights.getByRole('button', { name: flight })).toHaveAttribute(
      'aria-current',
      'step',
    );
    await page
      .getByRole('button', { name: /^\d+[A-Z], Available/ })
      .first()
      .click();
    await hold.click();
    await expect(flights.getByRole('button', { name: `${flight} · held` })).toBeVisible();
  }
  await page.getByRole('link', { name: 'Continue to passenger details' }).click();
  await page.getByLabel('First name').fill('Chidi');
  await page.getByLabel('Last name').fill('Eze');
  await page.getByLabel('Email').fill('e2e@example.com');
  await page.getByRole('button', { name: 'Book and continue to payment' }).click();
  await expect(page).toHaveURL(/\/booking\/[A-Z0-9]{6}$/);
  await expect(page.getByRole('heading', { name: 'Lagos → Abuja' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Abuja → Lagos' })).toBeVisible();

  await pay(page);
  await expect(page.getByText('Ticketed').first()).toBeVisible();
  // Not a connection, so each flight can be changed on its own.
  await page
    .getByRole('button', { name: /^Change SKO/ })
    .first()
    .click();
  await expect(page.getByText('Pick a new flight (local times)')).toBeVisible();
});

test('a seat someone else holds cannot be picked', async ({ page, browser }) => {
  await page.goto(`/search?from=LOS&to=PHC&date=${TOMORROW}&pax=1`);
  await page.getByRole('link', { name: 'Select' }).first().click();
  const seat = page.getByRole('button', { name: /^\d+[A-Z], Available/ }).first();
  const seatNo = ((await seat.getAttribute('aria-label')) ?? '').split(',')[0] ?? '';
  await seat.click();
  await page.getByRole('button', { name: 'Hold seat for 10 minutes' }).click();
  await expect(page.getByText(`${seatNo} held for you`)).toBeVisible();

  const other = await browser.newContext();
  const rival = await other.newPage();
  await rival.goto(page.url());
  await expect(
    rival.getByRole('button', { name: `${seatNo}, Held by someone else` }),
  ).toBeDisabled();
  await other.close();
});

test('a booking is found by reference and last name, changed, then cancelled', async ({
  page,
  browser,
}) => {
  const trip = await book(page, {
    from: 'LOS',
    to: 'ABV',
    date: TOMORROW,
    firstName: 'Bayo',
    lastName: 'Ade',
  });
  await pay(page);
  await expect(page.getByText('Ticketed').first()).toBeVisible();

  // Another device knows nothing about this booking.
  const other = await browser.newContext();
  const phone = await other.newPage();
  const lookUp = async (lastName: string) => {
    await phone.goto('/manage');
    await phone.getByLabel('Booking reference').fill(trip.locator);
    await phone.getByLabel('Last name').fill(lastName);
    await phone.getByRole('button', { name: 'Find booking' }).click();
  };
  await lookUp('Wrong');
  await expect(phone.getByRole('alert').filter({ hasText: 'Not found' })).toBeVisible();
  await lookUp('Ade');

  await phone.getByRole('button', { name: `Change ${trip.flightNo}` }).click();
  await phone.getByRole('radio').last().check();
  const card = phone.getByRole('button', { name: /^Use test card/ });
  if (await card.isVisible()) await card.click();
  await phone.getByRole('button', { name: 'Change flight' }).click();
  await expect(phone.getByRole('button', { name: 'Change flight' })).toBeHidden();
  await expect(phone.getByRole('main').getByRole('alert')).toHaveCount(0);

  await phone.getByRole('button', { name: 'Cancel booking' }).click();
  await phone.getByRole('button', { name: 'Yes, cancel the booking' }).click();
  await expect(phone.getByText(/Cancelled/).first()).toBeVisible();
  await other.close();
});
