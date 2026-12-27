import { expect, test, type Page } from '@playwright/test';

/** Una cuenta sin estrenar: la app pregunta con qué listas empezar y no añade nada por su cuenta. */
async function firstVisit(page: Page) {
  await page.addInitScript(() => {
    (window as any).__E2E__ = true;
    (window as any).__E2E_NEW_ACCOUNT__ = true;
    localStorage.setItem('recordatorios_sections_open', 'true');
    localStorage.setItem('pwa_prompt_dismissed', 'true');
    sessionStorage.setItem('daily_greeting_seen_session', 'true');
  });
  await page.goto('/');
  await page.waitForFunction(() => (window as any).useAppStore?.getState().hasHydrated === true);
  await page.evaluate(() => (window as any).useAppStore.getState().setToken('local_offline_token', 'local_guest_new'));
  await expect(page.getByTestId('welcome-setup')).toBeVisible();
}

async function start(page: Page, ...templates: string[]) {
  await firstVisit(page);
  for (const id of templates) await page.getByTestId(`template-${id}`).click();
  await page.getByRole('button', { name: /^Empezar con/ }).click();
  await expect(page.getByTestId('welcome-setup')).toHaveCount(0);
}

const openList = (page: Page, name: string) => page.locator('[data-list-id]').filter({ hasText: name }).first().click();
const quickAdd = async (page: Page, text: string) => {
  const input = page.locator('textarea[aria-label^="Nuevo recordatorio"]:visible');
  await input.fill(text);
  await input.press('Enter');
  await expect(input).toHaveValue('');
};
const listNames = (page: Page) => page.evaluate(() => (window as any).useAppStore.getState().lists.map((l: any) => l.name).sort());

test('quien llega por primera vez tiene solo las listas que elige, también al volver', async ({ page }) => {
  await start(page, 'compras', 'trabajo');
  expect(await listNames(page)).toEqual(['Compra', 'Trabajo']);
  await page.waitForTimeout(1200); // lo que tarda en guardarse
  await page.reload();
  await expect(page.locator('[data-list-id]').filter({ hasText: 'Trabajo' }).first()).toBeVisible();
  expect(await listNames(page)).toEqual(['Compra', 'Trabajo']);
});

test('se puede empezar en blanco', async ({ page }) => {
  await firstVisit(page);
  await page.getByRole('button', { name: 'Empezar en blanco' }).click();
  await expect(page.getByRole('heading', { name: 'Hoy' }).first()).toBeVisible();
  expect(await listNames(page)).toEqual([]);
});

test('la compra se ordena por pasillos y lleva la cuenta del mes', async ({ page }) => {
  await start(page, 'compras');
  await quickAdd(page, 'Manzanas 2,50€');
  await quickAdd(page, 'Detergente 6€');
  const main = page.locator('main');
  await expect(main.getByText('Fruta y verdura')).toBeVisible();
  await expect(main.getByText('Limpieza e higiene')).toBeVisible();

  await page.getByRole('button', { name: 'Opciones de lista' }).first().click();
  await page.getByRole('menuitem', { name: /Personalizar lista/ }).click();
  const sheet = page.getByRole('dialog', { name: 'Editar lista' });
  await sheet.getByLabel('Presupuesto al mes').fill('100');
  await sheet.getByRole('button', { name: 'Guardar' }).click();
  await expect(page.getByTestId('shopping-budget')).toContainText('Quedan 100,00');

  await page.evaluate(() => {
    const s = (window as any).useAppStore.getState();
    s.toggleTask((Object.values(s.tasks) as any[]).find((t) => t.title === 'Detergente').id);
  });
  await expect(page.getByTestId('shopping-budget')).toContainText('Quedan 94,00');
});

test('una lista en columnas: añadir en una y mover a otra', async ({ page }) => {
  await start(page, 'trabajo');
  const todo = page.getByRole('region', { name: 'Por hacer' });
  const doing = page.getByRole('region', { name: 'En marcha' });
  await todo.getByLabel('Añadir en Por hacer').fill('Preparar la reunión #oficina');
  await page.keyboard.press('Enter');
  await expect(todo.getByText('Preparar la reunión')).toBeVisible();
  await expect(todo.getByText('#oficina')).toBeVisible();
  await todo.getByLabel('Mover «Preparar la reunión» a').selectOption({ label: 'En marcha' });
  await expect(doing.getByText('Preparar la reunión')).toBeVisible();
  await expect(todo.getByText('Preparar la reunión')).toHaveCount(0);

  await doing.locator('.board-card').dragTo(page.getByRole('region', { name: 'Esperando respuesta' }));
  await expect(page.getByRole('region', { name: 'Esperando respuesta' }).getByText('Preparar la reunión')).toBeVisible();
});

test('etiquetas y una lista inteligente que las reúne', async ({ page }) => {
  await start(page, 'compras', 'trabajo');
  await openList(page, 'Compra');
  await quickAdd(page, 'Bombillas #casa');
  await page.getByRole('button', { name: '#casa', exact: true }).click();
  await expect(page.locator('main').getByText('Bombillas', { exact: true }).first()).toBeVisible();

  await page.getByRole('button', { name: 'Añadir lista' }).first().click();
  const sheet = page.getByRole('dialog', { name: 'Nueva lista' });
  await sheet.getByText('Inteligente', { exact: true }).click();
  await sheet.getByLabel('Nombre de la lista').fill('Cosas de casa');
  await expect(sheet.getByRole('button', { name: 'Crear' })).toBeDisabled();
  await sheet.getByRole('button', { name: '#casa', exact: true }).click();
  await expect(sheet.getByRole('status')).toHaveText('Ahora mismo reúne 1 recordatorio.');
  await sheet.getByRole('button', { name: 'Crear' }).click();

  await expect(page.getByRole('heading', { name: 'Cosas de casa' }).first()).toBeVisible();
  await quickAdd(page, 'Regar las plantas');
  await expect(page.locator('main').getByText('Regar las plantas', { exact: true }).first()).toBeVisible();
  const saved = await page.evaluate(() => (Object.values((window as any).useAppStore.getState().tasks) as any[]).find((t) => t.title === 'Regar las plantas'));
  expect(saved).toMatchObject({ categoryId: 'inbox', tags: ['casa'] });
});

test('una plantilla desde «Añadir lista», y duplicarla entera', async ({ page }) => {
  await start(page, 'compras');
  await page.getByRole('button', { name: 'Añadir lista' }).first().click();
  await page.getByRole('dialog').getByText('Plantillas', { exact: true }).click();
  await page.getByRole('dialog').getByTestId('template-viaje').click();
  await expect(page.locator('main').getByText('Neceser')).toBeVisible();
  await page.getByRole('button', { name: 'Opciones de lista' }).first().click();
  await page.getByRole('menuitem', { name: 'Duplicar lista' }).click();
  await expect(page.getByRole('heading', { name: 'Viaje (copia)' }).first()).toBeVisible();
  await expect(page.locator('main').getByText('Neceser')).toBeVisible();
});
