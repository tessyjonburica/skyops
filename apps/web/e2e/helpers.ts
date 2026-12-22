import { expect, type Page } from '@playwright/test';

export type RoleCard = 'Passenger' | 'Ops controller' | 'Crew scheduler' | 'Admin';

/** Signs in the way a visitor does: one click on a role card of the landing page. */
export async function enterAs(page: Page, role: RoleCard) {
  await page.goto('/');
  await page.getByRole('button', { name: new RegExp(`^${role}`) }).click();
  await expect(page).not.toHaveURL('/');
}

/** The simulated day is Friday 15 January 2027, 06:00 in Lagos. */
export const TODAY = '2027-01-15';
export const TOMORROW = '2027-01-16';

export interface Booked {
  locator: string;
  flightNo: string;
  seat: string;
}

/** Search → seat → details: ends on the booking page, waiting for payment. */
export async function book(
  page: Page,
  trip: {
    from: string;
    to: string;
    date: string;
    firstName: string;
    lastName: string;
    /** The day's last flight: today's first one stops selling an hour before it leaves. */
    last?: boolean;
  },
): Promise<Booked> {
  await page.goto('/search');
  await page.getByLabel('From').selectOption(trip.from);
  await page.getByLabel('To', { exact: true }).selectOption(trip.to);
  await page.getByLabel('Depart').fill(trip.date);
  await page.getByRole('button', { name: 'Search flights' }).click();
  const flights = page.getByRole('link', { name: 'Select' });
  await (trip.last ? flights.last() : flights.first()).click();

  const seat = page.getByRole('button', { name: /^\d+[A-Z], Available/ }).first();
  const seatNo = ((await seat.getAttribute('aria-label')) ?? '').split(',')[0] ?? '';
  await seat.click();
  await page.getByRole('button', { name: 'Hold seat for 10 minutes' }).click();
  await expect(page.getByText(`${seatNo} held for you`)).toBeVisible();
  await page.getByRole('link', { name: 'Continue to passenger details' }).click();

  await page.getByLabel('First name').fill(trip.firstName);
  await page.getByLabel('Last name').fill(trip.lastName);
  await page.getByLabel('Email').fill('e2e@example.com');
  await page.getByRole('button', { name: 'Book and continue to payment' }).click();
  await expect(page).toHaveURL(/\/booking\/[A-Z0-9]{6}$/);

  const text = (await page.getByText(/^SKO\d+ · \d\d:\d\d/).textContent()) ?? '';
  return {
    locator: page.url().slice(-6),
    flightNo: text.split(' ')[0] ?? '',
    seat: seatNo,
  };
}

export async function pay(page: Page, card: 'Approves' | 'Declines' = 'Approves') {
  await page.getByRole('button', { name: new RegExp(`^${card}`) }).click();
  await page.getByRole('button', { name: 'Pay now' }).click();
}
