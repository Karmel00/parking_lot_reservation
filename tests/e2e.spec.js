const { test, expect } = require('@playwright/test');

test('Użytkownik rezerwuje miejsce i widzi je w „Moje rezerwacje”', async ({ page, request }) => {
  let reservationId;

  try {
    // 1. Otwarcie aplikacji w chmurze
    await page.goto('/');
    await expect(page.getByRole('heading', { name: /Dostępne miejsca/ })).toBeVisible();

    // 2. Wybór pierwszego parkingu z wolnymi miejscami (selektory po etykietach)
    await page.getByRole('button', { name: 'Rezerwuj', disabled: false }).first().click();
    await expect(page.getByRole('dialog')).toBeVisible();

    // 3. Potwierdzenie rezerwacji; numer bierzemy z odpowiedzi API
    const [response] = await Promise.all([
      page.waitForResponse((res) =>
        res.request().method() === 'POST' && new URL(res.url()).pathname.endsWith('/api/reservations')
      ),
      page.getByRole('button', { name: /Potwierdź rezerwację/ }).click()
    ]);
    reservationId = (await response.json()).id;
    expect(response.status()).toBe(201);
    expect(reservationId).toMatch(/^PF-\d+$/);

    // 4. Komunikat o sukcesie zawiera numer rezerwacji
    await expect(page.getByRole('status')).toContainText(reservationId);

    // 5. Rezerwacja widoczna na liście „Moje rezerwacje”
    await expect(page.getByRole('heading', { name: 'Moje rezerwacje' })).toBeVisible();
    await expect(
      page.getByRole('list', { name: 'Lista rezerwacji' }).getByText(reservationId, { exact: true })
    ).toBeVisible();
  } finally {
    // Sprzątanie: usunięcie rezerwacji testowej z bazy produkcyjnej (API przyjmuje "PF-12")
    if (reservationId) {
      const response = await request.delete(`/api/reservations/${reservationId}`);
      expect(response.status()).toBe(200);
    }
  }
});