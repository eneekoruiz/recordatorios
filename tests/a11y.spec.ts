import { test, expect, type Page } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { bootApp } from "./support/bootApp";

async function boot(page: Page) {
    await bootApp(page);
    await page.evaluate(() => {
        const st = (window as any).useAppStore.getState();
        st.addList({ id: 'casa', name: 'Casa', color: '#ff9500' });
        const T = (id: string, title: string, o: any) => st.addTask({ id, title, status: 'pending', ...o });
        T('a', 'Limpiar cocina', { categoryId: 'casa', duration: 30, cycle_id: 'cycle_week' });
        T('d1', 'Regar plantas', { categoryId: 'casa', duration: 15, cycle_id: 'cycle_day' });
        T('c1', 'Leche', { categoryId: 'casa', price: 1.5, quantity: 2 });
        T('h1', 'Llamar al médico', { categoryId: 'casa', dueDate: new Date().toISOString(), priority: 'high' });
      });
}

const event = (page: Page, name: string, detail?: unknown) =>
  page.evaluate(([n, d]) => window.dispatchEvent(new CustomEvent(n as string, { detail: d })), [name, detail] as const);

const scan = async (page: Page, where: string) => {
  const measure = async () => {
    await page.waitForTimeout(1200); // que acaben las animaciones de entrada: axe mediría un fundido a medias
    const result = await new AxeBuilder({ page })
      .withTags(['wcag2a', 'wcag2aa', 'wcag21aa'])
      .analyze();
    return result.violations
      .filter((v) => v.impact === 'serious' || v.impact === 'critical')
      .map((v) => `${where}: ${v.id} → ${v.nodes.slice(0, 2).map((n) => n.target.join(' ')).join(' | ')}`);
  };
  // Con la máquina cargada una animación puede tardar más: solo falla si el problema persiste en una segunda medición.
  let found = await measure();
  if (found.length > 0) found = await measure();
  expect(found, where).toEqual([]);
};

for (const scheme of ['light', 'dark'] as const) {
  test.describe(`Accesibilidad (axe) — ${scheme}`, () => {
    test.use({ colorScheme: scheme });

    test('las vistas principales no tienen fallos graves', async ({ page }) => {
      test.setTimeout(60000);
      await boot(page);
      await scan(page, 'barra lateral');
      for (const view of ['smart_today', 'smart_all', 'smart_calendar', 'list_casa', 'ANALYTICS', 'DATA', 'TRASH']) {
        await event(page, 'select-view', view);
        await scan(page, view);
      }
    });

    test('las hojas y diálogos no tienen fallos graves', async ({ page }) => {
      test.setTimeout(60000);
      await boot(page);
      await event(page, 'select-view', 'list_casa');
      await page.evaluate(() => window.dispatchEvent(new Event('open-new-task-drawer')));
      await scan(page, 'editor');
      await page.keyboard.press('Escape');
      await page.evaluate(() => window.dispatchEvent(new Event('open-command-palette')));
      await scan(page, 'buscador');
      await page.keyboard.press('Escape');
      await event(page, 'open-ai-assistant');
      await scan(page, 'asistente');
      await page.keyboard.press('Escape');
      await event(page, 'open-shortcuts-modal');
      await scan(page, 'atajos');
      await page.keyboard.press('Escape');

      // Nuevos flujos: Gimnasio (ExerciseSwapModal) y Limpieza (EmergencyModeBanner)
      await page.evaluate(() => {
        const st = (window as any).useAppStore.getState();
        st.addList({ id: 'gimnasio', name: 'Gimnasio', color: '#ff3b30', listType: 'routines' });
        st.addTask({ id: 'g1', title: 'Remo en polea baja', categoryId: 'gimnasio', status: 'pending', targetCount: 4, muscleGroup: 'espalda' });
        st.addList({ id: 'limpieza', name: 'Limpieza', color: '#32ade6', listType: 'routines' });
        st.addTask({ id: 'lm1', title: 'Poner la lavadora', categoryId: 'limpieza', status: 'pending', cycle_id: 'cycle_month', isEssential: true });
        st.setListEmergencyMode('limpieza', true);
      });
      await event(page, 'select-view', 'list_gimnasio');
      const swapBtn = page.locator('[data-testid="gym-swap-exercise-btn"]').first();
      if (await swapBtn.isVisible()) {
        await swapBtn.click();
        await scan(page, 'sustituir ejercicio');
        await page.keyboard.press('Escape');
      }
      await event(page, 'select-view', 'list_limpieza');
      await scan(page, 'plan de emergencia');
    });
  });
}
