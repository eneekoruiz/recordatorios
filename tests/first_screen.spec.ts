import { expect, test, type Page } from '@playwright/test';

async function visit(page: Page, email = '') {
  await page.addInitScript((stored) => {
    (window as any).__E2E__ = true;
    (window as any).__E2E_NEW_ACCOUNT__ = true;
    localStorage.setItem('pwa_prompt_dismissed', 'true');
    sessionStorage.setItem('daily_greeting_seen_session', 'true');
    if (stored) localStorage.setItem('userEmail', stored);
  }, email);
  await page.goto('/');
}

test('la entrada funciona antes de tener cuenta, y lo apuntado se guarda en su lista', async ({ page }) => {
  await visit(page);
  await expect(page.getByRole('heading', { name: 'Escríbelo como lo dirías.' })).toBeVisible();
  await expect(page.locator('input')).toHaveCount(0);

  const bar = page.getByLabel('Apunta algo para probar');
  await bar.fill('comprar pilas mañana a las 7 de la tarde');
  await bar.press('Enter');
  const row = page.locator('.door-row', { hasText: 'Comprar pilas' });
  await expect(row).toContainText('Mañana, 19:00');
  await bar.fill('regar las plantas');
  await page.getByRole('button', { name: 'Apuntar' }).click();
  await page.getByRole('button', { name: 'Empezar con esto' }).click();

  // La compra ya viene elegida.
  await page.getByRole('button', { name: 'Empezar con 1 lista' }).click();
  await expect(page.locator('main').getByText('Comprar pilas').first()).toBeVisible();
  const saved = await page.evaluate(() => Object.values((window as any).useAppStore.getState().tasks).map((t: any) => [t.title, t.categoryId, t.alerts?.[0]?.time ?? null]));
  expect(saved).toEqual(expect.arrayContaining([['Comprar pilas', 'compras', '19:00'], ['Regar las plantas', 'inbox', null]]));
});

test('se puede iniciar sesión, crear una cuenta o volver', async ({ page }) => {
  await visit(page);
  await page.getByRole('button', { name: 'Iniciar sesión' }).click();
  await expect(page.getByLabel('Correo')).toBeVisible();
  await expect(page.getByLabel('Contraseña', { exact: true })).toBeVisible();
  await page.getByRole('tab', { name: 'Crear cuenta' }).click();
  await expect(page.getByLabel('Otra vez')).toBeVisible();
  await page.getByRole('button', { name: 'Volver' }).click();
  await expect(page.getByRole('button', { name: 'Probar sin cuenta' })).toBeVisible();
});

test('quien ya tiene cuenta va directo a entrar', async ({ page }) => {
  await visit(page, 'ane@example.com');
  await expect(page.getByLabel('Correo')).toHaveValue('ane@example.com');
  await expect(page.getByRole('button', { name: 'Entrar', exact: true })).toBeVisible();
});
