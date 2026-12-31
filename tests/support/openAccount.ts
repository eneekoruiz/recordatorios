import { expect, type Page } from '@playwright/test';

export const API = 'http://127.0.0.1:3001/api';

/** Una cuenta de la nube con tres recordatorios, ya guardada en este dispositivo. */
export async function openAccount(page: Page) {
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
