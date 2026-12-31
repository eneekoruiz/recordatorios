import { expect, test, type Page } from '@playwright/test';
import { API, openAccount } from './support/openAccount';

const IPHONE = 'Mozilla/5.0 (iPhone; CPU iPhone OS 19_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/19.0 Mobile/15E148 Safari/604.1';
const edit = async (page: Page) => {
  await page.evaluate(() => window.dispatchEvent(new CustomEvent('open-task-editor', { detail: 'recado_1' })));
  await expect(page.getByRole('switch', { name: 'Fecha' })).toBeVisible();
};
const openCalendar = async (page: Page) => {
  await page.evaluate(() => window.dispatchEvent(new Event('open-integrations-modal')));
  const modal = page.getByTestId('integrations-modal');
  await modal.getByRole('button', { name: /^Calendario/ }).click();
  await expect(modal.getByRole('button', { name: 'Descargar el archivo .ics' })).toBeVisible();
  return modal;
};

test.describe('Calendario del iPhone', () => {
  test.use({ userAgent: IPHONE, viewport: { width: 390, height: 844 } });

  test('se suscribe y, desde entonces, un recordatorio con fecha llega a su calendario con sus avisos', async ({ page }) => {
    await openAccount(page);
    const inCalendar = page.getByRole('switch', { name: 'También en mi calendario' });

    // Sin suscribirse no serviría de nada, así que no se ofrece.
    await edit(page);
    await page.getByRole('switch', { name: 'Fecha' }).click();
    await expect(page.getByRole('switch', { name: 'Fecha' })).toBeChecked();
    await expect(inCalendar).toHaveCount(0);
    await page.getByRole('button', { name: 'Cancelar' }).click();
    const discard = page.getByRole('button', { name: /Descartar/ });
    if (await discard.isVisible().catch(() => false)) await discard.click();

    const modal = await openCalendar(page);
    const link = modal.getByRole('link', { name: 'Suscribir el calendario' });
    await expect(link).toHaveAttribute('href', /^webcal:\/\//);
    const path = new URL((await link.getAttribute('href'))!.replace('webcal', 'http')).pathname;
    await link.evaluate((element) => element.addEventListener('click', (event) => event.preventDefault()));
    await link.click();
    await modal.getByRole('button', { name: 'Cerrar' }).click();
    const feed = async () => (await page.request.get(API.replace(/\/api$/, '') + path)).text();
    expect(await feed()).not.toContain('BEGIN:VEVENT');

    await edit(page);
    await page.getByRole('switch', { name: 'Fecha' }).click();
    await inCalendar.click();
    await expect(page.getByText('Avisa 1 mes, 1 semana, 2 días, 1 día y 12 horas antes')).toBeVisible();
    await page.getByRole('button', { name: 'Listo' }).click();
    await expect.poll(feed, { timeout: 15_000 }).toContain('SUMMARY:Llamar al taller');
    expect((await feed()).match(/BEGIN:VALARM/g)).toHaveLength(6);
  });
});

test('fuera de un iPhone o un iPad no se ofrece lo que allí no funciona', async ({ page }) => {
  await openAccount(page);
  const modal = await openCalendar(page);
  await expect(modal.getByRole('link', { name: 'Suscribir el calendario' })).toHaveCount(0);
});
