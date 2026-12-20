import { test, expect, type Page } from '@playwright/test';
import { bootApp } from './support/bootApp';

async function assertAllVisibleCardsHealthy(page: Page, expectedTitles: string[]) {
  await expect(page.locator('[data-spotlight-backdrop]')).toHaveCount(0, { timeout: 2500 });
  const report = await page.evaluate((titles) => {
    const issues: string[] = [];
    const wrappers = Array.from(document.querySelectorAll<HTMLElement>('.task-item-wrapper[data-task-id]'));
    const seenTitles: string[] = [];

    for (const w of wrappers) {
      const id = w.getAttribute('data-task-id') || '?';
      const row = w.querySelector<HTMLElement>('.task-row');
      const titleEl = w.querySelector<HTMLElement>('.task-title');
      if (!row || !titleEl) {
        issues.push(`Missing .task-row or .task-title inside wrapper ${id}`);
        continue;
      }
      const wStyle = getComputedStyle(w);
      const rStyle = getComputedStyle(row);
      const tStyle = getComputedStyle(titleEl);
      const wRect = w.getBoundingClientRect();
      const rRect = row.getBoundingClientRect();
      const tRect = titleEl.getBoundingClientRect();

      if (parseFloat(wStyle.opacity) < 0.9) issues.push(`Wrapper ${id} low opacity: ${wStyle.opacity}`);
      if (parseFloat(rStyle.opacity) < 0.9) issues.push(`Row ${id} low opacity: ${rStyle.opacity}`);
      if (rStyle.visibility !== 'visible') issues.push(`Row ${id} hidden visibility: ${rStyle.visibility}`);
      if (tStyle.color === 'rgb(0, 0, 0)' && document.documentElement.getAttribute('data-theme') === 'dark') {
        issues.push(`Title ${id} has black text in dark mode`);
      }
      if (wRect.width < 100 || wRect.height < 36) issues.push(`Wrapper ${id} collapsed box: ${wRect.width}x${wRect.height}`);
      if (rRect.width < 100 || rRect.height < 36) issues.push(`Row ${id} collapsed box: ${rRect.width}x${rRect.height}`);
      if (tRect.width < 10 || tRect.height < 10) issues.push(`Title ${id} invisible box: ${tRect.width}x${tRect.height}`);
      if (Math.abs(rRect.left - wRect.left) > 20 || rRect.right > window.innerWidth + 2) {
        issues.push(`Row ${id} shifted offscreen: row=${rRect.left}..${rRect.right}, wrapper=${wRect.left}..${wRect.right}`);
      }
      const text = (titleEl.textContent || '').trim();
      if (!text) issues.push(`Title ${id} empty text`);
      seenTitles.push(text);
    }

    for (const expected of titles) {
      if (!seenTitles.some((t) => t.includes(expected))) {
        issues.push(`Expected visible task "${expected}" missing; found: [${seenTitles.join(', ')}]`);
      }
    }

    const ghosts = document.querySelectorAll('.drag-ghost, [data-drag-over-pos], [data-spotlight-backdrop]').length;
    if (ghosts > 0) issues.push(`Lingering drag/backdrop artifacts: ${ghosts}`);

    return { issues, count: wrappers.length };
  }, expectedTitles);

  expect(report.issues, `Card health check failed: ${report.issues.join(' | ')}`).toEqual([]);
  expect(report.count).toBeGreaterThanOrEqual(expectedTitles.length);
}

async function html5Drag(page: Page, fromSelector: string, toSelector: string, position: 'top' | 'bottom' | 'center' = 'top') {
  await page.evaluate(async ({ fromSel, toSel, pos }) => {
    const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
    const fromEl = document.querySelector(fromSel) as HTMLElement | null;
    const toEl = document.querySelector(toSel) as HTMLElement | null;
    if (!fromEl || !toEl) throw new Error(`Missing drag elements: ${fromSel} -> ${toSel}`);

    const dt = new DataTransfer();
    const fr = fromEl.getBoundingClientRect();
    fromEl.dispatchEvent(new DragEvent('dragstart', { bubbles: true, cancelable: true, dataTransfer: dt, clientX: fr.left + 8, clientY: fr.top + 8 }));
    await sleep(40);

    const tr = toEl.getBoundingClientRect();
    const clientY = pos === 'top' ? tr.top + 4 : pos === 'bottom' ? tr.bottom - 4 : tr.top + tr.height / 2;
    const clientX = tr.left + Math.min(80, tr.width / 2);

    for (let i = 0; i < 3; i++) {
      toEl.dispatchEvent(new DragEvent('dragover', { bubbles: true, cancelable: true, dataTransfer: dt, clientX, clientY }));
      await sleep(30);
    }
    toEl.dispatchEvent(new DragEvent('drop', { bubbles: true, cancelable: true, dataTransfer: dt, clientX, clientY }));
    fromEl.dispatchEvent(new DragEvent('dragend', { bubbles: true, cancelable: true, dataTransfer: dt }));
    await sleep(80);
  }, { fromSel: fromSelector, toSel: toSelector, pos: position });
}

test.describe('Critical E2E Journeys', () => {
  test('1. Sync failure & partial server payload trigger mandatory blocking reload without losing lists', async ({ page }) => {
    test.setTimeout(90_000);
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(e.message));

    const email = `e2e_sync_${Date.now()}@example.com`;
    const password = 'TestPassword123!';

    // Register real user on memory-server
    await page.goto('/');
    const regRes = await page.request.post('http://127.0.0.1:3001/api/auth/register', {
      data: { email, password, name: 'Usuario E2E' },
    });
    expect(regRes.ok()).toBe(true);
    const regJson = await regRes.json();
    const token = regJson.token as string;
    const userId = regJson.user.id as string;
    const now = new Date().toISOString();

    const listDefs = [
      { id: 'compras', name: 'Compras', color: '#ff9500', icon: 'shopping-cart', order: 0, updated_at: now },
      { id: 'quehaceres', name: 'Quehaceres', color: '#ff9500', icon: 'check-square', order: 1, updated_at: now },
      { id: 'trabajo', name: 'Trabajo', color: '#0a84ff', icon: 'briefcase', order: 2, updated_at: now },
      { id: 'proyecto_alfa', name: 'Proyecto Alfa', color: '#34c759', icon: 'folder', order: 3, updated_at: now },
      { id: 'viajes', name: 'Viajes', color: '#5856d6', icon: 'plane', order: 4, updated_at: now },
      { id: 'salud', name: 'Salud', color: '#ff2d55', icon: 'heart', order: 5, updated_at: now },
    ];
    const taskDefs = listDefs.map((l, idx) => ({
      id: `task_${l.id}`,
      user_id: userId,
      type: 'task',
      title: `Recordatorio de ${l.name}`,
      categoryId: l.id,
      status: 'pending',
      order: idx,
      version: 1,
      created_at: now,
      updated_at: now,
    }));

    const pushRes = await page.request.post('http://127.0.0.1:3001/api/sync/push', {
      headers: { Authorization: `Bearer ${token}` },
      data: { lists: listDefs, tasks: taskDefs, cycles: [], listSections: [] },
    });
    expect(pushRes.ok()).toBe(true);

    // Phase A: Simulate initial pull returning HTTP 500
    let failPull = true;
    let corruptPull = false;
    await page.route('**/api/sync/pull*', async (route) => {
      if (failPull) {
        await route.fulfill({ status: 500, contentType: 'application/json', body: JSON.stringify({ error: 'DB unavailable' }) });
        return;
      }
      if (corruptPull) {
        await route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({
            tasks: [],
            lists: [],
            listSections: [],
            cycles: [],
            activeTaskIds: ['task_compras'],
            activeListIds: ['compras', 'quehaceres'],
            activeSectionIds: [],
            serverTime: Date.now(),
            snapshot: { isFull: true, counts: { tasks: 6, lists: 6, listSections: 0 } },
          }),
        });
        return;
      }
      await route.continue();
    });

    await page.addInitScript(({ tok, uid }) => {
      sessionStorage.setItem('daily_greeting_seen_session', 'true');
      localStorage.setItem('daily_greeting_dismissed_day', new Date().toDateString());
      localStorage.setItem('hide_onboarding_guide', 'true');
      localStorage.setItem('pwa_prompt_dismissed', 'true');
      localStorage.setItem('recordatorios_sections_open', 'true');
      (window as any).__E2E_AUTH_SEED__ = { tok, uid };
    }, { tok: token, uid: userId });

    await page.goto('/');
    await page.waitForFunction(() => (window as any).useAppStore?.getState().hasHydrated === true);
    await page.evaluate(({ tok, uid }) => {
      (window as any).useAppStore.getState().setToken(tok, uid);
    }, { tok: token, uid: userId });

    // Must block and show reload overlay — NOT default partial lists
    const blockingOverlay = page.locator('[data-testid="sync-blocking-overlay"]');
    await expect(blockingOverlay).toBeVisible({ timeout: 15_000 });
    await expect(blockingOverlay).toContainText(/problema al cargar tus recordatorios|recuperar/i);
    await expect(blockingOverlay.locator('[aria-label="Cerrar aviso"]')).toHaveCount(0);

    // Restore server and click reload button
    failPull = false;
    await page.locator('[data-testid="sync-reload-btn"]').click();
    await expect(blockingOverlay).toBeHidden({ timeout: 15_000 });

    // All 6 lists must be visible
    for (const l of listDefs) {
      await expect(page.locator(`.ios-list-item[data-list-id="${l.id}"]`)).toBeVisible({ timeout: 10_000 });
    }

    // Phase B: Trigger a corrupted/partial pull payload -> must block & preserve all 6 lists
    corruptPull = true;
    await page.evaluate(() => (window as any).syncManager?.syncNow?.(true) ?? (window as any).useAppStore.getState().setInitialSyncState('loading'));
    // Force sync via reload trigger or direct window reload with corrupt pull
    await page.reload();
    await expect(blockingOverlay).toBeVisible({ timeout: 15_000 });
    const storedIds = await page.evaluate(() => (window as any).useAppStore.getState().lists.map((l: any) => l.id));
    for (const l of listDefs) {
      expect(storedIds).toContain(l.id);
    }

    // Recover cleanly
    corruptPull = false;
    await page.locator('[data-testid="sync-reload-btn"]').click();
    await expect(blockingOverlay).toBeHidden({ timeout: 15_000 });
    for (const l of listDefs) {
      await expect(page.locator(`.ios-list-item[data-list-id="${l.id}"]`)).toBeVisible();
    }

    expect(errors).toEqual([]);
  });

  test('2. Dark mode card stability stress: 10+ DnD, Move Up/Down, and section collapse/expand cycles never produce black cards', async ({ page }) => {
    test.setTimeout(90_000);
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(e.message));

    await bootApp(page, { sectionsOpen: true });
    await page.evaluate(() => {
      const store = (window as any).useAppStore.getState();
      store.setTheme('dark');
      store.addList({ id: 'dark_stress', name: 'Modo Oscuro Stress', color: '#0a84ff', listType: 'routines' });
      store.addListSection({ id: 'ds_sec_1', listId: 'dark_stress', name: 'Bloque Uno', order: 0 });
      store.addListSection({ id: 'ds_sec_2', listId: 'dark_stress', name: 'Bloque Dos', order: 1 });
      const now = new Date().toISOString();
      ['Alfa', 'Beta', 'Gamma', 'Delta', 'Epsilon'].forEach((name, idx) => {
        store.addTask({
          id: `ds_t${idx + 1}`,
          title: `Tarjeta ${name}`,
          categoryId: 'dark_stress',
          sectionId: idx < 4 ? 'ds_sec_1' : 'ds_sec_2',
          status: 'pending',
          order: idx,
          created_at: now,
        });
      });
      window.dispatchEvent(new CustomEvent('select-view', { detail: 'list_dark_stress' }));
    });

    const allTitles = ['Tarjeta Alfa', 'Tarjeta Beta', 'Tarjeta Gamma', 'Tarjeta Delta', 'Tarjeta Epsilon'];
    await expect(page.locator('.task-item-wrapper[data-task-id="ds_t1"]')).toBeVisible();
    await assertAllVisibleCardsHealthy(page, allTitles);

    // 1. Drag 4th card above 1st card
    await html5Drag(page, '.task-item-wrapper[data-task-id="ds_t4"] .task-drag-handle', '.task-item-wrapper[data-task-id="ds_t1"]', 'top');
    await assertAllVisibleCardsHealthy(page, allTitles);

    // 2. Context menu -> Move Down twice on ds_t4
    for (let i = 0; i < 2; i++) {
      await page.locator('.task-item-wrapper[data-task-id="ds_t4"]').click({ button: 'right' });
      await expect(page.locator('.ios-dropdown-menu')).toBeVisible();
      await page.locator('.ios-dropdown-menu').getByText('Más opciones...').click();
      await page.locator('.ios-dropdown-menu').getByRole('button', { name: 'Mover abajo' }).click();
      await page.waitForTimeout(180);
      await assertAllVisibleCardsHealthy(page, allTitles);
    }

    // 3. Context menu -> Move Up once on ds_t4
    await page.locator('.task-item-wrapper[data-task-id="ds_t4"]').click({ button: 'right' });
    await page.locator('.ios-dropdown-menu').getByText('Más opciones...').click();
    await page.locator('.ios-dropdown-menu').getByRole('button', { name: 'Mover arriba' }).click();
    await page.waitForTimeout(180);
    await assertAllVisibleCardsHealthy(page, allTitles);

    // 4. Drag ds_t2 below ds_t3
    await html5Drag(page, '.task-item-wrapper[data-task-id="ds_t2"] .task-drag-handle', '.task-item-wrapper[data-task-id="ds_t3"]', 'bottom');
    await assertAllVisibleCardsHealthy(page, allTitles);

    // 5. Collapse Bloque Uno and reopen it
    const header1 = page.locator('.group-header[data-section-drag-key="ds_sec_1"]');
    await header1.click();
    await expect(page.locator('.task-item-wrapper[data-task-id="ds_t1"]')).toHaveCount(0);
    await header1.click();
    await expect(page.locator('.task-item-wrapper[data-task-id="ds_t1"]')).toBeVisible();
    await assertAllVisibleCardsHealthy(page, allTitles);

    // 6. Drag ds_t1 into Bloque Dos header, then back to Bloque Uno header
    await html5Drag(page, '.task-item-wrapper[data-task-id="ds_t1"] .task-drag-handle', '.group-header[data-section-drag-key="ds_sec_2"]', 'center');
    await assertAllVisibleCardsHealthy(page, allTitles);

    await html5Drag(page, '.task-item-wrapper[data-task-id="ds_t1"] .task-drag-handle', '.group-header[data-section-drag-key="ds_sec_1"]', 'center');
    await assertAllVisibleCardsHealthy(page, allTitles);

    // 7. One more Move Down on ds_t1
    await page.locator('.task-item-wrapper[data-task-id="ds_t1"]').click({ button: 'right' });
    await page.locator('.ios-dropdown-menu').getByText('Más opciones...').click();
    await page.locator('.ios-dropdown-menu').getByRole('button', { name: 'Mover abajo' }).click();
    await page.waitForTimeout(180);
    await assertAllVisibleCardsHealthy(page, allTitles);

    expect(errors).toEqual([]);
  });

  test('3. Long user journey: create -> cross-frequency DnD -> sidebar drop -> cross-list menu -> Limpieza room+freq DnD -> Drawer -> reload', async ({ page }) => {
    test.setTimeout(120_000);
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(e.message));

    await bootApp(page, { sectionsOpen: true });
    await page.evaluate(() => {
      const store = (window as any).useAppStore.getState();
      const now = new Date().toISOString();
      store.addList({ id: 'rutina_libre', name: 'Rutina Libre', color: '#af52de', listType: 'routines' });
      store.addList({ id: 'hogar_extra', name: 'Hogar Extra', color: '#34c759' });
      store.addListSection({ id: 'rl_diarias', listId: 'rutina_libre', name: 'Diarias', order: 0 });
      store.addListSection({ id: 'rl_semanales', listId: 'rutina_libre', name: 'Semanales', order: 1 });
      store.addListSection({ id: 'rl_mensuales', listId: 'rutina_libre', name: 'Mensuales', order: 2 });
      store.addListSection({ id: 'he_urgente', listId: 'hogar_extra', name: 'Urgente', order: 0 });

      store.addTask({ id: 'rl_anchor_s', title: 'Ancla Semanal', categoryId: 'rutina_libre', sectionId: 'rl_semanales', cycle_id: 'cycle_week', status: 'pending', order: 0, created_at: now });
      store.addTask({ id: 'rl_anchor_m', title: 'Ancla Mensual', categoryId: 'rutina_libre', sectionId: 'rl_mensuales', cycle_id: 'cycle_month', status: 'pending', order: 0, created_at: now });
      store.addTask({ id: 'he_anchor', title: 'Ancla Hogar', categoryId: 'hogar_extra', sectionId: 'he_urgente', status: 'pending', order: 0, created_at: now });

      // Seed Limpieza rooms across Diario and Mensual
      store.addTask({ id: 'limp_anchor_d', title: 'Limpiar encimera', categoryId: 'limpieza', sectionId: 'sec_limp_diaria_cocina', cycle_id: 'cycle_day', status: 'pending', order: 0, created_at: now });
      store.addTask({ id: 'limp_anchor_m', title: 'Desinfectar ducha a fondo', categoryId: 'limpieza', sectionId: 'sec_limp_mensual_bano', cycle_id: 'cycle_month', status: 'pending', order: 0, created_at: now });
    });

    // Navigate to Rutina Libre and create a new reminder via UI quick-add
    await page.locator('.ios-list-item[data-list-id="rutina_libre"]').click();
    const quickInput = page.getByPlaceholder('Nuevo recordatorio');
    await expect(quickInput).toBeVisible();
    await quickInput.fill('Viajero Maestro');
    await quickInput.press('Enter');

    const travelerRow = page.locator('.task-item-wrapper', { hasText: 'Viajero Maestro' }).first();
    await expect(travelerRow).toBeVisible();
    const travelerId = await travelerRow.getAttribute('data-task-id');
    expect(travelerId).toBeTruthy();

    // Step A: Drag onto Semanales header -> auto-updates sectionId & cycle_id = 'cycle_week'
    await html5Drag(page, `.task-item-wrapper[data-task-id="${travelerId}"] .task-drag-handle`, '.group-header[data-section-drag-key="rl_semanales"]', 'center');
    await expect.poll(() => page.evaluate((id) => {
      const t = (window as any).useAppStore.getState().tasks[id!];
      return { sec: t.sectionId, cyc: t.cycle_id };
    }, travelerId)).toEqual({ sec: 'rl_semanales', cyc: 'cycle_week' });

    // Step B: Drag onto Ancla Mensual task -> moves to Mensuales & auto-updates cycle_id = 'cycle_month'
    await html5Drag(page, `.task-item-wrapper[data-task-id="${travelerId}"] .task-drag-handle`, '.task-item-wrapper[data-task-id="rl_anchor_m"]', 'bottom');
    await expect.poll(() => page.evaluate((id) => {
      const t = (window as any).useAppStore.getState().tasks[id!];
      return { sec: t.sectionId, cyc: t.cycle_id };
    }, travelerId)).toEqual({ sec: 'rl_mensuales', cyc: 'cycle_month' });
    await assertAllVisibleCardsHealthy(page, ['Viajero Maestro', 'Ancla Mensual']);

    // Step C: Drag onto another list in Sidebar ("Hogar Extra")
    await html5Drag(page, `.task-item-wrapper[data-task-id="${travelerId}"] .task-drag-handle`, '.ios-list-item[data-list-id="hogar_extra"]', 'center');
    await expect.poll(() => page.evaluate((id) => {
      const t = (window as any).useAppStore.getState().tasks[id!];
      return { cat: t.categoryId, sec: t.sectionId ?? null };
    }, travelerId)).toEqual({ cat: 'hogar_extra', sec: null });

    await page.locator('.ios-list-item[data-list-id="hogar_extra"]').click();
    await expect(page.locator(`.task-item-wrapper[data-task-id="${travelerId}"]`)).toBeVisible();
    await assertAllVisibleCardsHealthy(page, ['Viajero Maestro', 'Ancla Hogar']);

    // Step D: Use "Trasladar a sección..." menu to jump directly to another list's section (Rutina Libre > Diarias)
    await page.locator(`.task-item-wrapper[data-task-id="${travelerId}"]`).click({ button: 'right' });
    await page.locator('.ios-dropdown-menu').getByText('Más opciones...').click();
    await page.locator('.ios-dropdown-menu').getByText('Trasladar a sección...').click();
    await page.locator('.ios-dropdown-menu [style*="overflow-y"] > div').filter({ hasText: 'Rutina Libre' }).getByRole('button', { name: 'Diarias' }).click();
    await expect.poll(() => page.evaluate((id) => {
      const t = (window as any).useAppStore.getState().tasks[id!];
      return { cat: t.categoryId, sec: t.sectionId, cyc: t.cycle_id };
    }, travelerId)).toEqual({ cat: 'rutina_libre', sec: 'rl_diarias', cyc: 'cycle_day' });

    // Step E: Use "Trasladar a lista..." -> Bandeja de entrada
    await page.locator('.ios-list-item[data-list-id="rutina_libre"]').click();
    await page.locator(`.task-item-wrapper[data-task-id="${travelerId}"]`).click({ button: 'right' });
    await page.locator('.ios-dropdown-menu').getByText('Más opciones...').click();
    await page.locator('.ios-dropdown-menu').getByText('Trasladar a lista...').click();
    await page.locator('.ios-dropdown-menu').getByRole('button', { name: 'Bandeja de entrada' }).click();
    await expect.poll(() => page.evaluate((id) => {
      const t = (window as any).useAppStore.getState().tasks[id!];
      return { cat: t.categoryId, sec: t.sectionId ?? null, cyc: t.cycle_id ?? null };
    }, travelerId)).toEqual({ cat: 'inbox', sec: null, cyc: null });

    // Step F: Open Bandeja de entrada, drag task onto Sidebar Cycle ("Anual")
    await page.locator('[data-task-drop-type="list"][data-task-drop-id="inbox"]').click();
    await expect(page.locator(`.task-item-wrapper[data-task-id="${travelerId}"]`)).toBeVisible();
    await html5Drag(page, `.task-item-wrapper[data-task-id="${travelerId}"] .task-drag-handle`, '[data-testid="cycle-item-cycle_year"]', 'center');
    await expect.poll(() => page.evaluate((id) => (window as any).useAppStore.getState().tasks[id!].cycle_id, travelerId)).toBe('cycle_year');

    // Step G: Move to Limpieza > Cocina Diaria and drag onto Baño Mensual (room + frequency change!)
    await page.locator(`.task-item-wrapper[data-task-id="${travelerId}"]`).click({ button: 'right' });
    await page.locator('.ios-dropdown-menu').getByText('Más opciones...').click();
    await page.locator('.ios-dropdown-menu').getByText('Trasladar a lista...').click();
    await page.locator('.ios-dropdown-menu').getByRole('button', { name: 'Limpieza' }).click();

    await page.locator('.ios-list-item[data-list-id="limpieza"]').click();
    await expect(page.locator('.task-item-wrapper[data-task-id="limp_anchor_m"]')).toBeVisible();
    await html5Drag(page, `.task-item-wrapper[data-task-id="${travelerId}"] .task-drag-handle`, '.task-item-wrapper[data-task-id="limp_anchor_m"]', 'bottom');
    await expect.poll(() => page.evaluate((id) => {
      const t = (window as any).useAppStore.getState().tasks[id!];
      return { cat: t.categoryId, sec: t.sectionId, cyc: t.cycle_id };
    }, travelerId)).toEqual({ cat: 'limpieza', sec: 'sec_limp_mensual_bano', cyc: 'cycle_month' });
    await assertAllVisibleCardsHealthy(page, ['Viajero Maestro', 'Desinfectar ducha a fondo']);

    // Step H: Open TaskDrawer and change list to Compras, verify persistence across full page.reload()
    await page.locator(`.task-item-wrapper[data-task-id="${travelerId}"] .task-info-btn`).click({ force: true });
    await expect(page.locator('.drawer-header')).toBeVisible();
    await page.locator('.drawer-content .detail-row', { hasText: 'Lista' }).first().locator('.custom-select-trigger').click();
    await page.getByRole('listbox').getByRole('option', { name: 'Compras' }).click();
    await page.locator('.drawer-header .save-btn').click();
    await expect(page.locator('.drawer-header')).toBeHidden();

    await page.reload();
    await page.waitForFunction(() => (window as any).useAppStore?.getState().hasHydrated === true);
    await page.locator('.ios-list-item[data-list-id="compras"]').click();
    await expect(page.locator(`.task-item-wrapper[data-task-id="${travelerId}"]`)).toBeVisible();
    await assertAllVisibleCardsHealthy(page, ['Viajero Maestro']);

    expect(errors).toEqual([]);
  });

  test('4. Batch selection and Section "Mover tareas a..." move across lists and auto-update frequencies', async ({ page }) => {
    test.setTimeout(90_000);
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(e.message));

    await bootApp(page, { sectionsOpen: true });
    await page.evaluate(() => {
      const store = (window as any).useAppStore.getState();
      const now = new Date().toISOString();
      store.addList({ id: 'batch_src', name: 'Origen Batch', color: '#0a84ff', listType: 'routines' });
      store.addList({ id: 'batch_dst', name: 'Destino Batch', color: '#ff9500', listType: 'routines' });
      store.addListSection({ id: 'bs_d', listId: 'batch_src', name: 'Diarias', order: 0 });
      store.addListSection({ id: 'bd_m', listId: 'batch_dst', name: 'Mensuales', order: 0 });
      store.addTask({ id: 'bt1', title: 'Batch Uno', categoryId: 'batch_src', sectionId: 'bs_d', cycle_id: 'cycle_day', status: 'pending', order: 0, created_at: now });
      store.addTask({ id: 'bt2', title: 'Batch Dos', categoryId: 'batch_src', sectionId: 'bs_d', cycle_id: 'cycle_day', status: 'pending', order: 1, created_at: now });
    });

    await page.locator('.ios-list-item[data-list-id="batch_src"]').click();
    await expect(page.locator('.task-item-wrapper[data-task-id="bt1"]')).toBeVisible();

    // Ctrl+click to select both tasks and move them via BatchTaskActionsBar -> Sección -> Destino Batch > Mensuales
    await page.locator('.task-item-wrapper[data-task-id="bt1"]').click({ modifiers: ['Control'] });
    await page.locator('.task-item-wrapper[data-task-id="bt2"]').click({ modifiers: ['Control'] });
    await page.getByRole('button', { name: 'Mover todos a otra sección' }).click();
    await page.getByRole('dialog', { name: 'Mover selección a una sección' }).locator('[style*="overflow-y"] > div').filter({ hasText: 'Destino Batch' }).getByRole('button', { name: 'Mensuales' }).click();

    await expect.poll(() => page.evaluate(() => {
      const st = (window as any).useAppStore.getState();
      return [st.tasks.bt1, st.tasks.bt2].map((t) => ({ cat: t.categoryId, sec: t.sectionId, cyc: t.cycle_id }));
    })).toEqual([
      { cat: 'batch_dst', sec: 'bd_m', cyc: 'cycle_month' },
      { cat: 'batch_dst', sec: 'bd_m', cyc: 'cycle_month' },
    ]);

    await page.locator('.ios-list-item[data-list-id="batch_dst"]').click();
    await assertAllVisibleCardsHealthy(page, ['Batch Uno', 'Batch Dos']);

    // Use SectionContextMenu "Mover tareas a..." back to Origen Batch > Diarias
    await page.locator('.group-header[data-section-drag-key="bd_m"] .section-more-btn').click();
    await page.locator('.ios-dropdown-menu').getByText('Mover tareas a...').click();
    await page.locator('.ios-dropdown-menu [style*="overflow-y"] > div').filter({ hasText: 'Origen Batch' }).getByRole('button', { name: 'Diarias' }).click();

    await expect.poll(() => page.evaluate(() => {
      const st = (window as any).useAppStore.getState();
      return [st.tasks.bt1, st.tasks.bt2].map((t) => ({ cat: t.categoryId, sec: t.sectionId, cyc: t.cycle_id }));
    })).toEqual([
      { cat: 'batch_src', sec: 'bs_d', cyc: 'cycle_day' },
      { cat: 'batch_src', sec: 'bs_d', cyc: 'cycle_day' },
    ]);

    expect(errors).toEqual([]);
  });
});
