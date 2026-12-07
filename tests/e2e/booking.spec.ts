import { expect, test } from '@playwright/test';

test.describe('Alder Barbershop Booking SaaS', () => {
  test('renders hero, texture filters, searchable catalog, and barber scheduler', async ({ page }) => {
    await page.goto('/');
    await expect(page.getByRole('heading', { name: /Cut Sharp/i })).toBeVisible();
    await expect(page.getByText('Browse by hair texture')).toBeVisible();

    const searchInput = page.getByLabel('Search haircuts or enter a custom haircut');
    await searchInput.fill('Burst Fade');
    await expect(page.getByText(/Burst Fade/i).first()).toBeVisible();

    await expect(page.getByLabel('Preferred barber')).toBeVisible();
    await expect(page.getByText('Booking confirmation')).toBeVisible();
  });

  test('blocks unauthenticated access to security diagnostics endpoint', async ({ request }) => {
    const res = await request.get('/api/security/audit');
    expect(res.status()).toBe(401);
  });

  test('rejects invalid calendar dates on availability API', async ({ request }) => {
    const res = await request.get('/api/availability?date=2026-02-30&serviceId=1');
    expect(res.status()).toBe(400);
  });
});
