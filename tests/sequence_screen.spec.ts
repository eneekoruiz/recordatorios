import { test, expect } from '@playwright/test';
import { bootApp } from './support/bootApp';

// Cuenta atrás: una sola acción principal; el sonido, en el menú; lo que corre en segundo plano se ve aparte y
// se puede dar por terminado.
test.use({ viewport: { width: 390, height: 844 } });

test('pantalla de cuenta atrás: acciones plegadas y tareas en segundo plano con control', async ({ page }) => {
  await bootApp(page);
  await page.evaluate(() => {
    const st = (window as any).useAppStore.getState();
    st.addList({ id: 'colada', name: 'Colada', color: '#5ac8fa', listType: 'routines' });
    const now = new Date().toISOString();
    st.addTask({ id: 'c1', title: 'Poner la lavadora', categoryId: 'colada', duration: 5, isParallel: true, parallelDuration: 90, status: 'pending', created_at: now });
    st.addTask({ id: 'c2', title: 'Barrer la cocina', categoryId: 'colada', duration: 10, status: 'pending', created_at: now });
    window.dispatchEvent(new CustomEvent('select-view', { detail: 'list_colada' }));
  });
  await page.getByRole('button', { name: 'Empezar lista' }).first().click();

  // Tarea en paralelo: la acción principal es ponerla en marcha; el sonido, guardado en el menú.
  await expect(page.getByRole('heading', { name: 'Poner la lavadora' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'En marcha, sigo con otra cosa' })).toBeVisible();
  await expect(page.getByRole('radio', { name: 'Lluvia' })).toHaveCount(0);
  await page.getByRole('button', { name: 'Más opciones' }).click();
  await page.getByRole('button', { name: /Sonido ambiente/ }).click();
  await page.getByRole('radio', { name: 'Lluvia' }).click();
  await expect(page.getByRole('radio', { name: 'Lluvia' })).toHaveCount(0);

  // La lavadora sigue en segundo plano con su propio control.
  await page.getByRole('button', { name: 'En marcha, sigo con otra cosa' }).click();
  await expect(page.getByRole('heading', { name: 'Barrer la cocina' })).toBeVisible();
  const background = page.getByLabel('En segundo plano');
  await expect(background).toContainText('Poner la lavadora');
  await background.getByRole('button', { name: /Dar por terminada/ }).click();
  await expect(background).toHaveCount(0);

  // Alargar es solo de hoy: no toca la duración guardada de la tarea.
  await page.getByRole('button', { name: 'Añadir 5 minutos' }).click();
  await expect(page.getByRole('button', { name: /^Pausar/ })).toContainText(/^(15:00|14:\d\d)/);
  expect(await page.evaluate(() => (window as any).useAppStore.getState().tasks['c2'].duration)).toBe(10);

  // Y la pantalla cabe sin desbordar.
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
  expect(overflow).toBeLessThanOrEqual(0);
});

test('lo que sigue en segundo plano sobrevive a cerrar la pantalla y recargar la app', async ({ page }) => {
  await bootApp(page);
  await page.evaluate(() => {
    const st = (window as any).useAppStore.getState();
    st.addList({ id: 'colada2', name: 'Colada', color: '#5ac8fa', listType: 'routines' });
    st.addTask({ id: 'l1', title: 'Poner la lavadora', categoryId: 'colada2', duration: 5, isParallel: true, parallelDuration: 90, status: 'pending', created_at: new Date().toISOString() });
    st.addTask({ id: 'l2', title: 'Barrer', categoryId: 'colada2', duration: 5, status: 'pending', created_at: new Date().toISOString() });
    window.dispatchEvent(new CustomEvent('select-view', { detail: 'list_colada2' }));
  });
  await page.getByRole('button', { name: 'Empezar lista' }).first().click();
  await page.getByRole('button', { name: 'En marcha, sigo con otra cosa' }).click();
  await page.getByRole('button', { name: 'Salir', exact: true }).click();
  // Fuera del modo secuencia sigue a la vista, con lo que queda.
  const bar = page.locator('.background-timers:not(.is-inline)');
  await expect(bar).toContainText('Poner la lavadora');
  await expect(bar).toContainText('quedan');
  // Y tras recargar la app, también (se guarda su hora de fin).
  await page.reload();
  await expect(page.locator('.background-timers')).toContainText('Poner la lavadora');
  await page.locator('.background-timers').getByRole('button', { name: /Dar por terminada/ }).click();
  await expect(page.locator('.background-timers')).toHaveCount(0);
});
