import { test, expect } from '@playwright/test';

test('Helen abre la app con un pase: entra, lleva al destino y no enseña nada encima', async ({ page }) => {
  const api = 'http://127.0.0.1:3001/api';
  const account = await page.request.post(`${api}/auth/register`, { data: { email: `helen_${Date.now()}@example.com`, password: 'Password123!' } });
  const { token } = await account.json();
  const headers = { Authorization: `Bearer ${token}` };
  const now = new Date().toISOString();
  const list = { id: 'viaje', name: 'Viaje a Oporto', color: '#007aff', icon: 'list', order: 0, version: 1, updated_at: now };
  const task = { id: 'billetes', title: 'Comprar los billetes', categoryId: 'viaje', status: 'pending', version: 1, created_at: now, updated_at: now };
  expect((await page.request.post(`${api}/sync/push`, { headers, data: { lists: [list], tasks: [task] } })).ok()).toBe(true);
  const weight = { id: 'peso-1', kind: 'body', at: now, data: { id: 'peso-1', date: now.slice(0, 10), weight: 74.3, createdAt: now }, updatedAt: now };
  expect((await page.request.post(`${api}/journal`, { headers, data: { entries: [weight] } })).ok()).toBe(true);
  const open = async (target: string) => {
    const { code } = await (await page.request.post(`${api}/auth/handoff`, { headers })).json();
    await page.goto('about:blank');
    await page.goto(`/?en=helen#pase=${code}&ir=${encodeURIComponent(target)}`);
  };

  await open('lista:viaje');
  await expect(page.getByText('Comprar los billetes').first()).toBeVisible({ timeout: 15_000 });
  expect(new URL(page.url()).hash).toBe('');
  await expect(page.locator('.greeting-sheet, .install-alert')).toHaveCount(0);

  // Con la sesión ya abierta, lo que Helen ha apuntado en el diario se ve en la pantalla de peso.
  await open('peso');
  await expect(page.getByText('74,3').first()).toBeVisible({ timeout: 15_000 });
});

test('un pase caducado deja en la pantalla de entrar', async ({ page }) => {
  await page.goto('/?en=helen#pase=caducado&ir=hoy');
  await expect(page.locator('input[type="email"]')).toBeVisible({ timeout: 15_000 });
  expect(new URL(page.url()).hash).toBe('');
});

test('peso y medidas: apuntar, corregir sin perder nada y borrar', async ({ page }) => {
  await page.goto('/');
  await page.waitForFunction(() => (window as any).useAppStore?.getState().hasHydrated === true);
  await page.evaluate(() => {
    localStorage.setItem('hide_onboarding_guide', 'true');
    (window as any).useAppStore.getState().setToken('local_offline_token', 'local_guest_e2e');
  });
  await page.getByRole('button', { name: 'Empezar en blanco' }).click();
  await expect(page.locator('.app-container')).toBeVisible();
  await page.evaluate(() => window.dispatchEvent(new CustomEvent('select-view', { detail: 'smart_body' })));

  await page.getByRole('button', { name: 'Registrar medición' }).click();
  const sheet = page.getByRole('dialog', { name: 'Nueva medición' });
  await sheet.getByLabel('Peso').fill('75.5');
  await sheet.getByLabel('Cintura').fill('83');
  await sheet.getByRole('button', { name: 'Guardar' }).click();
  await expect(sheet).toHaveCount(0);

  await page.getByRole('button', { name: /^Editar la medición/ }).click();
  const edit = page.getByRole('dialog', { name: 'Editar medición' });
  await expect(edit.getByLabel('Cintura')).toHaveValue('83');
  await edit.getByLabel('Peso').fill('75');
  await edit.getByRole('button', { name: 'Guardar' }).click();
  const row = page.getByRole('button', { name: /^Editar la medición/ });
  await expect(row).toContainText('75 kg');
  await expect(row).toContainText('Cintura 83 cm');

  await page.getByRole('button', { name: /^Eliminar la medición/ }).click();
  await page.getByRole('button', { name: 'Eliminar', exact: true }).click();
  await expect(page.getByText('Todavía no hay mediciones.')).toBeVisible();
});
