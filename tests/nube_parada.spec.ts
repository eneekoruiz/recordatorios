import { expect, test, type Page } from '@playwright/test';

const API = 'http://127.0.0.1:3001/api';

/** Una cuenta de la nube con tres recordatorios, ya guardada en este dispositivo. */
async function openAccount(page: Page) {
  await page.goto('/');
  const registered = await page.request.post(`${API}/auth/register`, {
    data: { email: `nube_parada_${Date.now()}_${Math.random().toString(36).slice(2)}@example.com`, password: 'TestPassword123!' },
  });
  const { token, user } = await registered.json();
  const now = new Date().toISOString();
  const pushed = await page.request.post(`${API}/sync/push`, {
    headers: { Authorization: `Bearer ${token}` },
    data: {
      lists: [{ id: 'recados', name: 'Recados', color: '#007aff', order: 0, version: 1, updated_at: now }],
      tasks: ['Comprar pan', 'Llamar al taller', 'Devolver el libro'].map((title, order) => ({
        id: `recado_${order}`, user_id: user.id, type: 'task', title, categoryId: 'recados', status: 'pending', order, version: 1, created_at: now, updated_at: now,
      })),
      preferences: { accountSetup: 'chosen', updated_at: now },
    },
  });
  expect(pushed.ok()).toBe(true);
  await page.waitForFunction(() => (window as any).useAppStore?.getState().hasHydrated === true);
  await page.evaluate(({ token, id }) => {
    sessionStorage.setItem('__E2E__', 'true');
    sessionStorage.setItem('daily_greeting_seen_session', 'true');
    localStorage.setItem('daily_greeting_dismissed_day', new Date().toDateString());
    localStorage.setItem('hide_onboarding_guide', 'true');
    (window as any).useAppStore.getState().setToken(token, id);
  }, { token, id: user.id });
  await expect.poll(() => page.evaluate(() => Object.keys((window as any).useAppStore.getState().tasks).length)).toBe(3);
  await page.waitForTimeout(1000); // se guarda en IndexedDB con un pequeño retardo
  return { token };
}

const serverTasks = async (page: Page, token: string): Promise<any[]> =>
  (await (await page.request.get(`${API}/sync/pull?lastToken=0`, { headers: { Authorization: `Bearer ${token}` } })).json()).tasks;

test.describe('Con la nube parada', () => {
  test('la app se abre con lo que hay en el dispositivo, deja trabajar y lo sube todo cuando la nube vuelve', async ({ page }) => {
    const { token } = await openAccount(page);
    let down = true;
    await page.route('**/api/**', (route) => (down
      ? route.fulfill({ status: 503, contentType: 'application/json', body: JSON.stringify({ error: 'La base de datos no responde.', code: 'db_down' }) })
      : route.fallback()));

    await page.reload();
    await expect(page.locator('.app-container')).toBeVisible({ timeout: 10_000 });
    await expect(page.getByRole('alertdialog')).toHaveCount(0);
    await page.evaluate(() => window.dispatchEvent(new CustomEvent('select-view', { detail: 'list_recados' })));
    await expect(page.getByRole('button', { name: 'Nube en pausa' })).toBeVisible();

    await page.evaluate(() => {
      const store = (window as any).useAppStore.getState();
      store.addTask({ id: 'recado_nuevo', title: 'Apuntado sin nube', categoryId: 'recados', status: 'pending', type: 'task' });
      store.updateTask('recado_0', { status: 'completed' });
    });
    await page.waitForTimeout(1500);
    await page.reload();
    await expect(page.locator('.app-container')).toBeVisible({ timeout: 10_000 });
    expect(await page.evaluate(() => (window as any).useAppStore.getState().tasks.recado_nuevo?.title)).toBe('Apuntado sin nube');

    down = false;
    await page.evaluate(() => window.dispatchEvent(new Event('online')));
    await expect.poll(async () => (await serverTasks(page, token)).map((task) => `${task.id} ${task.status}`).sort(), { timeout: 10_000 })
      .toEqual(['recado_0 completed', 'recado_1 pending', 'recado_2 pending', 'recado_nuevo pending']);
  });

  test('en «Datos» se ve lo que lleva gastado la nube este mes', async ({ page }) => {
    await openAccount(page);
    await page.evaluate(() => window.dispatchEvent(new CustomEvent('select-view', { detail: 'DATA' })));
    const card = page.getByTestId('cloud-usage-card');
    await expect(card.getByText('Uso de la nube este mes')).toBeVisible();
    await expect(card.getByText(/^[\d,.]+ MB de 5 GB$/)).toBeVisible();
    await expect(card.getByText(/^[\d,.]+ h de 400 h$/)).toBeVisible();
  });

  test('sin conexión también se abre', async ({ page, context }) => {
    await openAccount(page);
    await page.evaluate(async () => { await navigator.serviceWorker.ready; });
    await page.reload();
    await expect(page.locator('.app-container')).toBeVisible({ timeout: 10_000 });
    await context.setOffline(true);
    await page.reload();
    await expect(page.locator('.app-container')).toBeVisible({ timeout: 10_000 });
    expect(await page.evaluate(() => Object.keys((window as any).useAppStore.getState().tasks).length)).toBe(3);
  });
});
