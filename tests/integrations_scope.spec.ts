import { test, expect, type Page } from '@playwright/test';
import { bootApp } from './support/bootApp';

/** Dos listas: la de la compra y otra que no debería salir nunca con ella. */
async function twoLists(page: Page) {
  await bootApp(page);
  await page.evaluate(() => {
    const store = (window as any).useAppStore;
    const now = new Date().toISOString();
    const base = { user_id: 'account-a', type: 'task', status: 'pending', created_at: now, updated_at: now };
    store.setState((state: any) => ({
      userId: 'account-a',
      lists: [...state.lists, { id: 'list_compra', name: 'Compra', color: 'blue', icon: 'cart' }, { id: 'list_salud', name: 'Salud', color: 'red', icon: 'heart' }],
      tasks: {
        leche: { ...base, id: 'leche', title: 'Leche', categoryId: 'list_compra', priority: 'high' },
        pan: { ...base, id: 'pan', title: 'Pan', categoryId: 'list_compra' },
        medico: { ...base, id: 'medico', title: 'Pedir cita con el médico', categoryId: 'list_salud' },
      },
    }));
  });
}
async function openIntegrations(page: Page, view: string) {
  await page.evaluate((detail) => {
    window.dispatchEvent(new CustomEvent('select-view', { detail }));
    window.dispatchEvent(new Event('open-integrations-modal'));
  }, view);
  const modal = page.getByTestId('integrations-modal');
  await expect(modal).toBeVisible();
  return modal;
}
const status = (page: Page, id: string) => page.evaluate((task) => (window as any).useAppStore.getState().tasks[task].status, id);

test('Notion: se conecta, envía solo la lista abierta y trae lo marcado allí', async ({ page }) => {
  const sent: any[] = [];
  let connected: any;
  let rows: any[] = [];
  await page.route('**/api/notion/**', async (route) => {
    const body = route.request().postDataJSON();
    const path = new URL(route.request().url()).pathname.split('/').pop();
    if (path === 'connect') {
      connected = body;
      return route.fulfill({ json: { source: '1'.repeat(32), name: 'Recordatorios', url: 'https://www.notion.so/tabla' } });
    }
    if (path === 'rows') return route.fulfill({ json: { rows } });
    sent.push(...body.put);
    return route.fulfill({ json: { ok: true } });
  });
  await twoLists(page);
  const modal = await openIntegrations(page, 'list_compra');
  await expect(modal.getByText('Llévate «Compra»')).toBeVisible();
  await modal.getByRole('button', { name: /^Notion/ }).click();
  await modal.getByRole('button', { name: /^Cuenta de Notion/ }).click();
  await modal.getByRole('button', { name: 'Comprobar y guardar' }).click();
  await expect(modal.getByRole('alert')).toContainText('Pega la clave y el enlace');
  await modal.getByLabel('Clave', { exact: true }).fill(' ntn_prueba ');
  await modal.getByLabel('Página').fill('https://www.notion.so/Mi-pagina');
  await modal.getByRole('button', { name: 'Comprobar y guardar' }).click();
  await expect(modal.getByRole('button', { name: /^Cuenta de Notion/ })).toContainText('Conectada');
  expect(connected).toEqual({ key: 'ntn_prueba', link: 'https://www.notion.so/Mi-pagina' });

  await modal.getByRole('button', { name: 'Enviar «Compra»' }).click();
  await expect(page.getByText('Notion está al día.')).toBeVisible();
  expect(sent.map((row) => row.title).sort()).toEqual(['Leche', 'Pan']);

  // En Notion han marcado la leche.
  rows = sent.map((row, i) => ({ ...row, page: String(i).repeat(32), done: row.title === 'Leche', byHand: row.title === 'Leche', editedAt: new Date().toISOString() }));
  await modal.getByRole('button', { name: 'Enviar «Compra»' }).click();
  await expect.poll(() => status(page, 'leche')).toBe('completed');
  expect(await status(page, 'pan')).toBe('pending');
});

test('GitHub: la incidencia lleva solo la lista abierta', async ({ page }) => {
  let issue: any;
  await page.addInitScript(() => localStorage.setItem('recordatorios:account-settings:v1:account-a:github', JSON.stringify({ token: 'ghp_prueba', repo: 'yo/casa', username: 'yo' })));
  await page.route('https://api.github.com/**', (route) => { issue = route.request().postDataJSON(); return route.fulfill({ json: { number: 7 } }); });
  await twoLists(page);
  const modal = await openIntegrations(page, 'list_compra');
  await modal.getByRole('button', { name: /^GitHub/ }).click();
  await modal.getByRole('button', { name: 'Crear una incidencia con «Compra»' }).click();
  await expect(page.getByText('Incidencia #7 creada en yo/casa')).toBeVisible();
  expect(issue.title).toBe('Compra');
  expect(issue.body).toContain('Leche');
  expect(issue.body).not.toContain('médico');
});

test('desde Hoy se dice que van todos', async ({ page }) => {
  await twoLists(page);
  const modal = await openIntegrations(page, 'smart_today');
  await expect(modal.getByText('Llévate todos tus recordatorios')).toBeVisible();
});

test('un enlace a un recordatorio lo abre, y uno que ya no existe no hace nada', async ({ page }) => {
  await twoLists(page);
  const follow = (link: string) => page.goto(link);
  await expect.poll(() => page.evaluate(() => (window as any).useAppStore.getState().tasks.leche?.title)).toBe('Leche');
  await page.waitForTimeout(800);
  await follow('/?task=leche');
  await expect(page.getByRole('dialog').locator('input, textarea').first()).toHaveValue('Leche');
  expect(new URL(page.url()).search).toBe('');
  await follow('/?task=no-existe');
  await expect(page.getByTestId('user-profile-trigger').first()).toBeAttached();
  await expect(page.getByRole('dialog')).toHaveCount(0);
});

test.describe('en un iPhone', () => {
  test.use({ userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 19_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/19.0 Mobile/15E148 Safari/604.1', viewport: { width: 390, height: 844 } });

  test('Calendario: se suscribe y, desde entonces, cada recordatorio con fecha puede ir también ahí', async ({ page }) => {
    await page.route('**/api/calendar/feed-url', (route) => route.fulfill({ json: { path: '/api/calendar/llave.ics' } }));
    await twoLists(page);
    await page.evaluate(() => (window as any).useAppStore.setState({ token: 'prueba' }));
    const edit = () => page.evaluate(() => window.dispatchEvent(new CustomEvent('open-task-detail', { detail: { taskId: 'medico' } })));
    const modal = await openIntegrations(page, 'list_salud');
    await modal.getByRole('button', { name: /^Calendario/ }).click();
    const link = modal.getByRole('link', { name: 'Suscribir el calendario' });
    await expect(link).toHaveAttribute('href', /^webcal:\/\/[^/]+\/api\/calendar\/llave\.ics$/);
    await link.evaluate((element) => element.addEventListener('click', (event) => event.preventDefault()));
    await link.click();
    await modal.getByRole('button', { name: 'Cerrar' }).click();
    await edit();
  });
});
