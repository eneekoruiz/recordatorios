import { test, expect } from '@playwright/test';
import { bootApp } from './support/bootApp';

// Menú de un recordatorio en el móvil: ni la hoja ni su página «Más opciones» pueden pasar de la pantalla
// visible ni tapar la fila de arriba, y se llega hasta la última opción.
test.use({ viewport: { width: 390, height: 844 }, hasTouch: true });

async function seed(page: any) {
  await bootApp(page);
  await page.evaluate(() => {
    const st = (window as any).useAppStore.getState();
    st.addList({ id: 'menu', name: 'Una lista con un nombre bastante largo', color: '#ff9500', listType: 'routines' });
    for (let i = 0; i < 14; i++) st.addTask({ id: `m${i}`, title: `Tarea ${i}`, categoryId: 'menu', status: 'pending', cycle_id: 'cycle_day', duration: 5, created_at: new Date().toISOString() });
  });
  await page.evaluate(() => window.dispatchEvent(new CustomEvent('select-view', { detail: 'list_menu' })));
  await expect(page.locator('.task-item-wrapper[data-task-id="m3"]')).toBeVisible();
}

test('la hoja con «Más opciones» cabe en la pantalla, se desplaza y deja ver la tarea', async ({ page }) => {
  await seed(page);
  await page.locator('.task-item-wrapper[data-task-id="m3"]').click({ button: 'right' });
  const sheet = page.getByRole('dialog', { name: /^Opciones de «/ });
  await expect(sheet).toBeVisible();
  await expect(sheet.getByRole('button', { name: 'Eliminar', exact: true })).toBeInViewport();
  await sheet.getByRole('button', { name: 'Más opciones' }).click();
  const box = await sheet.evaluate((el) => { const r = el.getBoundingClientRect(); return { top: r.top, bottom: r.bottom, vh: innerHeight }; });
  expect(box.top, 'deja sitio arriba para ver la tarea').toBeGreaterThanOrEqual(110);
  expect(box.bottom).toBeLessThanOrEqual(box.vh + 1);
  const last = sheet.getByRole('button').last();
  await last.scrollIntoViewIfNeeded();
  await expect(last, 'se llega hasta la última opción').toBeInViewport();
});

