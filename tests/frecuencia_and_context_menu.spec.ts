import { expandSection } from './support/sections';
import { test, expect } from '@playwright/test';
import { bootApp } from "./support/bootApp";

async function ensureAppUnlocked(page: any) {
    await bootApp(page);
}

test.describe('Frecuencia Smart Lists, Spacing, and Section Routine Toggles', () => {
  for (const width of [375, 768, 1440]) {
    test(`Mensual alterna la organización y guarda la elección a ${width}px`, async ({ page }) => {
      test.setTimeout(120_000);
      const errors: string[] = [];
      page.on('pageerror', error => errors.push(error.message));
      await page.emulateMedia({ reducedMotion: 'reduce', colorScheme: width === 375 ? 'dark' : 'light' });
      await page.setViewportSize({ width, height: 900 });
      await bootApp(page);
      await page.evaluate(() => {
        const store = (window as any).useAppStore.getState();
        const listId = 'test_monthly_layout';
        store.addTasksBatch([], { createList: { id: listId, name: 'Rutina de prueba', color: '#007aff', icon: 'list' } });
        for (const [index, cycle] of ['month', 'week', 'day'].entries()) {
          store.addTask({
            id: `test_layout_${cycle}`,
            title: `Tarea de prueba ${cycle}`,
            categoryId: listId,
            cycle_id: `cycle_${cycle}`,
            order: index,
            status: 'pending',
            created_at: new Date().toISOString(),
          });
        }
      });
      const monthly = page.locator('.ios-list-item').filter({ hasText: 'Mensual' }).first();
      await monthly.click();
      const completeRoutine = page.getByRole('button', { name: /^Rutina completa/ });
      if (await completeRoutine.getAttribute('aria-pressed') === 'false') await completeRoutine.click();
      // Un solo botón redondo que alterna «Por secciones» ⇄ «Todas seguidas».
      const options = page.getByTestId('cycle-layout-toggle-btn');
      await expect(options).toHaveAttribute('aria-pressed', 'false');
      await expect(options).toHaveText('Por secciones');
      const frequencyHeaders = page.locator('.group-header').getByText(/^(Diarias|Semanales|Mensuales)$/);
      for (const title of ['Diarias', 'Semanales', 'Mensuales']) {
        await expect(frequencyHeaders.filter({ hasText: title }).first()).toBeVisible();
      }
      await options.focus();
      await options.press('Enter');
      await expect(options).toHaveAttribute('aria-pressed', 'true');
      await expect(options).toHaveText('Todas seguidas');
      await expect(frequencyHeaders).toHaveCount(0);
      await expect(page.locator('.task-item-wrapper[data-task-id^="test_layout_"]')).toHaveText([
        /Tarea de prueba month/, /Tarea de prueba week/, /Tarea de prueba day/,
      ]);
      expect(await options.evaluate(el => {
        const rect = el.getBoundingClientRect();
        return rect.left >= 0 && rect.right <= document.documentElement.clientWidth;
      })).toBe(true);

      await page.setViewportSize({ width: 1440, height: 900 });
      await page.reload();
      await expect(monthly).toBeVisible();
      await monthly.click();
      await expect(options).toHaveAttribute('aria-pressed', 'true');
      await options.click();
      await expect(options).toHaveAttribute('aria-pressed', 'false');
      await expect(frequencyHeaders.filter({ hasText: 'Mensuales' }).first()).toBeVisible();
      expect(errors).toEqual([]);
    });
  }

  test('1. Sidebar displays Frecuencia section and weekly aggregated view works', async ({ page }) => {
    await ensureAppUnlocked(page);

    // Check that Frecuencia header exists in sidebar
    const frecuenciaHeader = page.locator('span:has-text("Frecuencia")');
    await expect(frecuenciaHeader.first()).toBeVisible({ timeout: 10000 });

    // Check that Semanal, Diario, Mensual, and Anual are listed in the sidebar
    const semanalItem = page.locator('.ios-list-item:has-text("Semanal")');
    await expect(semanalItem.first()).toBeVisible();

    const diarioItem = page.locator('.ios-list-item:has-text("Diario")');
    await expect(diarioItem.first()).toBeVisible();

    const mensualItem = page.locator('.ios-list-item:has-text("Mensual")');
    await expect(mensualItem.first()).toBeVisible();

    const anualItem = page.locator('.ios-list-item:has-text("Anual")');
    await expect(anualItem.first()).toBeVisible();

    // Add a weekly task to test context menu and weekly view
    await page.evaluate(() => {
      (window as any).useAppStore?.getState()?.addTask({
        id: 'test_weekly_task_1',
        title: 'Comprobar rutina semanal',
        cycle_id: 'cycle_week',
        status: 'pending',
        created_at: new Date().toISOString()
      });
    });
    await page.waitForTimeout(300);

    // Click on Semanal to navigate to unified weekly view
    await semanalItem.first().click();

    // Verify Semanal header is displayed in main content
    const pageTitle = page.locator('h1:has-text("Semanal")');
    await expect(pageTitle).toBeVisible({ timeout: 5000 });

    // Verify task card appears
    const taskCard = page.locator('[data-task-id="test_weekly_task_1"]').first();
    await expect(taskCard).toBeVisible({ timeout: 5000 });

    // Right-click to open context menu
    await taskCard.click({ button: 'right' });

    // Verify context menu is visible
    const contextMenu = page.locator('.ios-dropdown-menu');
    await expect(contextMenu).toBeVisible({ timeout: 3000 });

    // Verify no blue ring on the task card
    const cardBoxShadow = await taskCard.evaluate((el) => {
      return window.getComputedStyle(el).boxShadow;
    });
    expect(cardBoxShadow).not.toContain('rgb(0, 122, 255)');

    // Verify "Editar recordatorio" item exists
    const editOption = contextMenu.locator('text=Editar recordatorio');
    await expect(editOption).toBeVisible();

    // Close context menu by pressing Escape
    await page.keyboard.press('Escape');
  });

  test('2. «+ Diarias» en Semanales: las diarias se mezclan al mismo nivel y el número las cuenta', async ({ page }) => {
    await ensureAppUnlocked(page);

    // Set up a list with a Diarias section and a Semanales section
    await page.evaluate(() => {
      const store = (window as any).useAppStore?.getState();
      if (!store) return;

      const listId = 'test_routine_list';
      store.addTasksBatch([], {
        createList: {
          id: listId,
          name: 'Rutinas Test',
          color: '#af52de',
          icon: 'sparkles'
        }
      });

      store.addListSection({
        id: 'sec_test_diaria',
        listId,
        name: 'Diarias',
        order: 0
      });

      store.addListSection({
        id: 'sec_test_semanal',
        listId,
        name: 'Semanales',
        order: 1
      });

      // Add a daily task
      store.addTask({
        id: 'task_daily_1',
        title: 'Hábito diario',
        categoryId: listId,
        sectionId: 'sec_test_diaria',
        cycle_id: 'cycle_day',
        status: 'pending',
        created_at: new Date().toISOString()
      });

      // Add a weekly task
      store.addTask({
        id: 'task_weekly_1',
        title: 'Hábito semanal',
        categoryId: listId,
        sectionId: 'sec_test_semanal',
        cycle_id: 'cycle_week',
        status: 'pending',
        created_at: new Date().toISOString()
      });
    });

    await page.waitForTimeout(300);

    // Navigate to the list
    const testListItem = page.locator('.ios-list-item:has-text("Rutinas Test")');
    if (await testListItem.count() > 0) {
      await testListItem.first().click();
    } else {
      await page.evaluate(() => {
        (window as any).useAppStore?.getState()?.onSelectView?.('list_test_routine_list');
      });
    }
    await page.waitForTimeout(400);

    // «Diarias» se pliega para comprobar que su tarea solo aparece donde la mete el interruptor
    // (las secciones empiezan desplegadas).
    const diariasHeader = page.locator('.group-header', { hasText: 'Diarias' }).first();
    const collapse = diariasHeader.getByRole('button', { name: /^Plegar / });
    if (await collapse.count()) await collapse.first().click();

    // Con la sección desplegada aparece «Rutina completa» (incluir las diarias)
    const semanalHeader = page.locator('.group-header', { hasText: 'Semanales' });
    await expect(semanalHeader).toBeVisible({ timeout: 5000 });
    await expandSection(semanalHeader);

    const chip = semanalHeader.getByRole('button', { name: /Rutina completa: incluir las diarias/ });
    await expect(chip).toBeVisible({ timeout: 5000 });
    await expect(chip).toHaveAttribute('aria-pressed', 'false');
    await expect(semanalHeader.locator('.section-head-count')).toHaveText('1');
    await expect(page.locator('.task-item-wrapper[data-task-id="task_daily_1"]')).not.toBeVisible();

    // Encendida: la diaria se mezcla con la semanal, al mismo nivel (sin subcabecera aparte),
    // y el número de la cabecera pasa a contar las dos. El desglose (1 propia + 1 incluida) ya
    // no se pinta aparte en la cabecera (ocupaba demasiado sitio): vive en el title/tooltip.
    await chip.click();
    await expect(semanalHeader.locator('.section-head-count')).toHaveText('2');
    await expect(semanalHeader.locator('.section-head-count')).toHaveAttribute('title', /1 semanales.*1 diarias/);
    // Un único nodo (Playwright falla en modo estricto si hubiera dos): no se duplica bajo su
    // sección «Diarias» (que sigue plegada) y, además, mezclada bajo «Semanales».
    await expect(page.locator('.task-item-wrapper[data-task-id="task_daily_1"]')).toBeVisible();
    await expect(page.locator('.task-item-wrapper[data-task-id="task_weekly_1"]')).toBeVisible();

    // Apagada: vuelve a mostrar solo la semanal
    await chip.click();
    await expect(chip).toHaveAttribute('aria-pressed', 'false');
    await expect(semanalHeader.locator('.section-head-count')).toHaveText('1');
    await expect(page.locator('.task-item-wrapper[data-task-id="task_daily_1"]')).not.toBeVisible();

    // Sin divisores redundantes dentro de las cabeceras
    expect(await page.locator('.group-header .ios-section-divider').count()).toBe(0);
  });

  test('3. Frequency view preserves room/subgroup headers within cyclic sections and toggles on first click', async ({ page }) => {
    await ensureAppUnlocked(page);

    await page.evaluate(() => {
      const store = (window as any).useAppStore?.getState();
      if (!store) return;

      const testListId = 'list_limpieza_test';
      store.addList({
        id: testListId,
        name: 'Limpieza Test',
        color: '#34C759',
        icon: 'Sparkles',
        order: 99
      });

      const rootSecId = 'sec_test_diaria_root';
      store.addListSection({
        id: rootSecId,
        listId: testListId,
        name: 'Diarias',
        periodicity: 'daily',
        order: 1
      });

      const roomSecCocina = 'sec_test_diaria_cocina';
      store.addListSection({
        id: roomSecCocina,
        listId: testListId,
        name: 'Cocina',
        parentId: rootSecId,
        order: 1
      });

      const roomSecBano = 'sec_test_diaria_bano';
      store.addListSection({
        id: roomSecBano,
        listId: testListId,
        name: 'Baño',
        parentId: rootSecId,
        order: 2
      });

      store.addTask({
        id: 'task_limp_cocina_1',
        title: 'Barrer cocina',
        categoryId: testListId,
        sectionId: roomSecCocina,
        cycle_id: 'cycle_day',
        status: 'pending',
        created_at: new Date().toISOString()
      });

      store.addTask({
        id: 'task_limp_bano_1',
        title: 'Limpiar lavabo',
        categoryId: testListId,
        sectionId: roomSecBano,
        cycle_id: 'cycle_day',
        status: 'pending',
        created_at: new Date().toISOString()
      });
    });

    await page.waitForTimeout(300);

    // Click on Diario in sidebar
    const diarioItem = page.locator('[data-cycle-id="cycle_day"]').or(page.locator('.ios-list-item:has-text("Diario")'));
    await expect(diarioItem.first()).toBeVisible({ timeout: 5000 });
    await diarioItem.first().click();

    await page.waitForTimeout(500);

    // Verify we are in Diario view
    const pageTitle = page.locator('h1:has-text("Diario")');
    await expect(pageTitle).toBeVisible({ timeout: 5000 });

    // Verify the list header for Limpieza Test is visible
    const listGroupHeader = page.locator('.group-header:has-text("Limpieza Test")');
    await expect(listGroupHeader).toBeVisible({ timeout: 5000 });

    // Verify sub-group headers Cocina and Baño are visible
    const cocinaHeader = page.locator('.group-header:has-text("Cocina")');
    const banoHeader = page.locator('.group-header:has-text("Baño")');
    await expect(cocinaHeader).toBeVisible({ timeout: 5000 });
    await expect(banoHeader).toBeVisible({ timeout: 5000 });

    // Las secciones empiezan desplegadas
    await expandSection(cocinaHeader);
    await page.waitForTimeout(300);

    // Verify task card is visible under expanded sub-section
    const cocinaTask = page.locator('.task-item-wrapper[data-task-id="task_limp_cocina_1"]');
    await expect(cocinaTask).toBeVisible({ timeout: 5000 });

    // Test collapse toggle: otro click repliega la sub-sección Cocina
    await cocinaHeader.getByRole('button', { name: /^Plegar / }).click();
    await page.waitForTimeout(300);
    await expect(cocinaTask).not.toBeVisible();

    // Single click expands Cocina back
    await cocinaHeader.getByRole('button', { name: /^Desplegar / }).click();
    await page.waitForTimeout(300);
    await expect(cocinaTask).toBeVisible();
  });

  test('4. Sequence mode [▶ Empezar], section duration and parallel tasks work seamlessly', async ({ page }) => {
    await ensureAppUnlocked(page);

    // Setup custom list with a section and tasks, including a parallel task (lavadora)
    await page.evaluate(() => {
      const store = (window as any).useAppStore?.getState();
      if (!store) return;

      store.addList({
        id: 'list_hogar_seq',
        name: 'Hogar Secuencia',
        color: '#FF6584',
        icon: 'home',
        listType: 'routines'
      });

      store.addListSection({
        id: 'sec_colada',
        name: 'Colada',
        listId: 'list_hogar_seq',
        order: 0
      });

      store.addTask({
        id: 'task_lavadora_parallel',
        title: 'Poner la lavadora',
        categoryId: 'list_hogar_seq',
        sectionId: 'sec_colada',
        status: 'pending'
      });

      store.addTask({
        id: 'task_tender_ropa',
        title: 'Barrer la cocina',
        categoryId: 'list_hogar_seq',
        sectionId: 'sec_colada',
        status: 'pending'
      });
    });

    await page.waitForTimeout(400);

    // Navigate to Hogar Secuencia list
    const listBtn = page.locator('.ios-list-item:has-text("Hogar Secuencia")');
    await expect(listBtn.first()).toBeVisible({ timeout: 5000 });
    await listBtn.first().click();

    await page.waitForTimeout(500);

    // Verify section header "Colada" displays its estimated duration
    const coladaHeader = page.locator('.group-header:has-text("Colada")');
    await expect(coladaHeader).toBeVisible({ timeout: 5000 });

    const sectionDuration = coladaHeader.locator('.section-duration');
    await expect(sectionDuration).toBeVisible({ timeout: 5000 });

    // The sequence is started from the list header ("▶ Empezar")
    const startBtn = page.getByRole('button', { name: 'Empezar lista' }).first();
    await expect(startBtn).toBeEnabled({ timeout: 5000 });
    await startBtn.click();

    await page.waitForTimeout(500);

    // ListSequenceMode overlay should be open
    const sequenceOverlay = page.locator('text=Poner la lavadora');
    await expect(sequenceOverlay.first()).toBeVisible({ timeout: 5000 });

    // Parallel task badge should be visible
    const parallelBadge = page.locator('text=Tarea en paralelo');
    await expect(parallelBadge.first()).toBeVisible({ timeout: 5000 });

    // "Poner en marcha y seguir" action button should be visible
    const parallelActionBtn = page.locator('button:has-text("Poner en marcha y seguir")');
    await expect(parallelActionBtn).toBeVisible({ timeout: 5000 });

    // Click "Poner en marcha y seguir" -> should advance to next task "Barrer la cocina" and show running parallel pill in top bar
    await parallelActionBtn.click();
    await page.waitForTimeout(500);

    // Next task should now be displayed
    const nextTask = page.locator('text=Barrer la cocina');
    await expect(nextTask.first()).toBeVisible({ timeout: 5000 });

    // Top bar should show background parallel task chip
    const parallelChip = page.locator('text=Poner la lavadora');
    await expect(parallelChip.first()).toBeVisible({ timeout: 5000 });

    // Press Escape to exit sequence mode
    await page.keyboard.press('Escape');
    await page.waitForTimeout(400);

    // Sequence overlay should be closed
    await expect(page.locator('button:has-text("Poner en marcha y seguir")')).not.toBeVisible();
  });

  test('5. Creación de ciclo temporal con presets y eliminación segura sin vista fantasma «Ciclos»', async ({ page }) => {
    await ensureAppUnlocked(page);

    // 1. Abrir modal de nueva frecuencia desde el botón + en la sección Frecuencia
    const addCycleBtn = page.locator('button[title="Nueva Frecuencia"]').first();
    await expect(addCycleBtn).toBeVisible({ timeout: 5000 });
    await addCycleBtn.click();

    // 2. Verificar que el modal se abre centrado con el título correcto
    const modal = page.locator('.cycle-config-modal');
    await expect(modal).toBeVisible({ timeout: 5000 });
    await expect(modal.locator('h3')).toHaveText('Nueva frecuencia');

    // 3. Seleccionar preset Trimestral (90d)
    const presetTrimestral = modal.locator('button:has-text("Trimestral")');
    await expect(presetTrimestral).toBeVisible();
    await presetTrimestral.click();

    // Verificar que el input de nombre se auto-rellena
    const nameInput = modal.locator('input[placeholder*="Trimestral"]');
    await expect(nameInput).toHaveValue('Trimestral');

    // 4. Crear el ciclo
    const submitBtn = modal.getByRole('button', { name: 'Crear', exact: true });
    await expect(submitBtn).toBeEnabled();
    await submitBtn.click();

    await page.waitForTimeout(500);

    // 5. Verificar que se ha cerrado el modal y aparece en el sidebar
    await expect(modal).not.toBeVisible();
    const cycleItem = page.locator('.ios-list-item:has-text("Trimestral")');
    await expect(cycleItem.first()).toBeVisible({ timeout: 5000 });

    // 6. Eliminar el ciclo desde la cabecera
    const deleteBtn = page.locator('button:has-text("Eliminar Frecuencia")');
    await expect(deleteBtn).toBeVisible({ timeout: 5000 });
    await deleteBtn.click();

    // Confirmar en el modal de confirmación
    const confirmDeleteBtn = page.locator('.premium-sheet-actions button.danger, .premium-sheet-actions button:not(.secondary)').first();
    await expect(confirmDeleteBtn).toBeVisible({ timeout: 5000 });
    await confirmDeleteBtn.click();

    await page.waitForTimeout(500);

    // 7. Verificar que NO aparece la vista fantasma "Ciclos" con count 0, sino que redirige a una vista válida
    const mainTitle = page.locator('h1').first();
    await expect(mainTitle).not.toHaveText('Ciclos');
    await expect(page.locator('.ios-list-item:has-text("Trimestral")')).not.toBeVisible();
  });
});



