import { test, expect } from '@playwright/test';
import { bootApp } from './support/bootApp';

const VIEWPORTS = [
  { name: 'mobile', width: 375, height: 812 },
  { name: 'tablet', width: 768, height: 1024 },
  { name: 'desktop', width: 1440, height: 900 },
];

test.describe('Modular Lists, Gym Substitution/CustomDB & Emergency Mode E2E', () => {
  test('Gym: muscle-group sections + quick-swap Espalda + save custom exercise to DB + real stats + reload', async ({ page }) => {
    test.setTimeout(90_000);
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(e.message));

    await page.setViewportSize({ width: 1440, height: 900 });
    const email = `e2e_gym_${Date.now()}@example.com`;
    const regRes = await page.request.post('http://127.0.0.1:3001/api/auth/register', {
      data: { email, password: 'TestPassword123!', name: 'Atleta E2E' },
    });
    expect(regRes.ok()).toBe(true);
    const { token, user } = await regRes.json();

    const now = new Date().toISOString();
    const seedLists = [
      { id: 'gimnasio', name: 'Gimnasio', color: '#ff3b30', icon: 'dumbbell', listType: 'routines', order: 0, updated_at: now, version: 1 },
    ];
    const seedSections = [
      { id: 'sec_gym_tp_d1', listId: 'gimnasio', name: 'Día 1: Torso', order: 0, updated_at: now },
    ];
    const seedTasks = [
      {
        id: 'ex_press_banca',
        user_id: user.id,
        type: 'task',
        title: 'Press de banca',
        categoryId: 'gimnasio',
        sectionId: 'sec_gym_tp_d1',
        cycle_id: 'cycle_week',
        targetCount: 4,
        status: 'pending',
        order: 0,
        created_at: now,
        updated_at: now,
        version: 1,
      },
      {
        id: 'ex_remo_polea',
        user_id: user.id,
        type: 'task',
        title: 'Remo en polea',
        categoryId: 'gimnasio',
        sectionId: 'sec_gym_tp_d1',
        cycle_id: 'cycle_week',
        targetCount: 4,
        status: 'pending',
        order: 1,
        created_at: now,
        updated_at: now,
        version: 1,
      },
      {
        id: 'ex_triceps_polea',
        user_id: user.id,
        type: 'task',
        title: 'Extensión de tríceps en polea',
        categoryId: 'gimnasio',
        sectionId: 'sec_gym_tp_d1',
        cycle_id: 'cycle_week',
        targetCount: 3,
        status: 'pending',
        order: 2,
        created_at: now,
        updated_at: now,
        version: 1,
      },
      {
        id: 'ex_jalon_pecho',
        user_id: user.id,
        type: 'task',
        title: 'Jalón al pecho',
        categoryId: 'gimnasio',
        sectionId: 'sec_gym_tp_d1',
        cycle_id: 'cycle_week',
        targetCount: 4,
        status: 'pending',
        order: 3,
        created_at: now,
        updated_at: now,
        version: 1,
      },
    ];
    const pushRes = await page.request.post('http://127.0.0.1:3001/api/sync/push', {
      headers: { Authorization: `Bearer ${token}` },
      data: { lists: seedLists, listSections: seedSections, tasks: seedTasks, cycles: [] },
    });
    expect(pushRes.ok()).toBe(true);

    await page.addInitScript(() => {
      sessionStorage.setItem('daily_greeting_seen_session', 'true');
      localStorage.setItem('daily_greeting_dismissed_day', new Date().toDateString());
      localStorage.setItem('hide_onboarding_guide', 'true');
      localStorage.setItem('pwa_prompt_dismissed', 'true');
      localStorage.setItem('recordatorios_sections_open', 'true');
    });

    await page.goto('/');
    await page.waitForFunction(() => (window as any).useAppStore?.getState().hasHydrated === true);
    await page.evaluate(({ tok, uid }) => {
      (window as any).useAppStore.getState().setToken(tok, uid);
    }, { tok: token, uid: user.id });

    await expect(page.locator('.ios-list-item[data-list-id="gimnasio"]')).toBeVisible({ timeout: 15_000 });
    await page.locator('.ios-list-item[data-list-id="gimnasio"]').click();

    // 1. Switch Gym view to "Por grupo muscular" and verify Multiarticulares / Espalda / Tríceps sections
    await expect(page.getByTestId('gym-view-mode-control')).toBeVisible();
    await page.getByTestId('gym-view-mode-control').getByRole('radio', { name: 'Por grupo muscular' }).click();

    await expect(page.locator('.group-header', { hasText: 'Multiarticulares' })).toBeVisible();
    await expect(page.locator('.group-header', { hasText: 'Espalda' })).toBeVisible();
    await expect(page.locator('.group-header', { hasText: 'Tríceps' })).toBeVisible();

    // 2. Click Quick Swap button on "Remo en polea" -> verify strict Espalda filtering
    const remoRow = page.locator('.task-item-wrapper[data-task-id="ex_remo_polea"]');
    await expect(remoRow).toBeVisible();
    await remoRow.getByTestId('gym-quick-swap-btn').click();

    const swapModal = page.getByTestId('exercise-swap-modal');
    await expect(swapModal).toBeVisible();
    await expect(swapModal.getByTestId('swap-muscle-group-badge')).toContainText('Espalda');

    const muscleAttrs = await swapModal.getByTestId('swap-option-btn').evaluateAll((els) =>
      els.map((el) => el.getAttribute('data-muscle-group'))
    );
    expect(muscleAttrs.length).toBeGreaterThan(0);
    expect(muscleAttrs.every((g) => g === 'espalda')).toBe(true);

    // 3. Create custom exercise associated with user profile & apply it
    await swapModal.getByTestId('custom-exercise-toggle-btn').click();
    await swapModal.getByTestId('custom-exercise-name-input').fill('Remo Seal en banco E2E');
    await swapModal.getByRole('button', { name: 'Guardar' }).click();
    await expect(swapModal).toBeHidden();

    await expect(remoRow).toContainText('Remo Seal en banco E2E');
    await expect(remoRow.getByTestId('gym-substituted-badge')).toContainText('Sustituye a: Remo en polea');

    // Wait for custom exercise sync push to memory-server
    await expect.poll(async () => {
      const res = await page.request.get('http://127.0.0.1:3001/api/exercises/custom?muscleGroup=espalda', {
        headers: { Authorization: `Bearer ${token}` },
      });
      const body = await res.json();
      return body.exercises.some((ex: any) => ex.name === 'Remo Seal en banco E2E');
    }, { timeout: 10_000 }).toBe(true);

    // 4. Complete the substituted exercise (targetCount=4 -> click Completar x4, apuntando el peso si lo pide)
    for (let i = 0; i < 4; i++) {
      await remoRow.getByRole('button', { name: 'Completar tarea' }).click();
      const weightDialog = page.getByRole('dialog');
      if (await weightDialog.isVisible({ timeout: 600 }).catch(() => false)) {
        await expect(weightDialog.getByRole('heading')).toContainText('Remo Seal en banco E2E');
        await weightDialog.getByRole('textbox', { name: 'Kilos' }).fill('50');
        await weightDialog.getByRole('button', { name: 'Guardar', exact: true }).click();
        await expect(weightDialog).toBeHidden();
      }
    }

    // 5. Open AnalyticsView and verify real stats credit "Remo Seal en banco E2E" and NOT "Remo en polea"
    await page.evaluate(() => window.dispatchEvent(new CustomEvent('select-view', { detail: 'ANALYTICS' })));
    const statsSection = page.getByTestId('gym-real-stats-section');
    await expect(statsSection).toBeVisible({ timeout: 10_000 });
    await expect(statsSection).toContainText('Remo Seal en banco E2E');
    await expect(statsSection).toContainText('en lugar de Remo en polea');

    // 6. Full page reload -> custom exercise persists inside swap modal catalog from server/IDB
    await page.reload();
    await page.waitForFunction(() => (window as any).useAppStore?.getState().hasHydrated === true);
    await page.locator('.ios-list-item[data-list-id="gimnasio"]').click();
    await expect(page.locator('.task-item-wrapper[data-task-id="ex_jalon_pecho"]')).toBeVisible({ timeout: 10_000 });
    await page.locator('.task-item-wrapper[data-task-id="ex_jalon_pecho"]').getByTestId('gym-quick-swap-btn').click();
    const modalAfterReload = page.getByTestId('exercise-swap-modal');
    await expect(modalAfterReload).toBeVisible();
    await expect(modalAfterReload).toContainText('Remo Seal en banco E2E');
    await modalAfterReload.getByRole('button', { name: 'Cancelar' }).click();

    // Check overflow at all 3 responsive viewports (including reducedMotion emulated)
    await page.emulateMedia({ reducedMotion: 'reduce' });
    for (const vp of VIEWPORTS) {
      await page.setViewportSize({ width: vp.width, height: vp.height });
      await page.waitForTimeout(100);
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1);
      expect(overflow, `Horizontal overflow at ${vp.name} (${vp.width}px)`).toBe(false);
    }

    expect(errors).toEqual([]);
  });

  test('Limpieza Emergency Mode: 1-day-left progressive pop-up -> 4 essential filter -> ¡Mes salvado! -> restore all', async ({ page }) => {
    test.setTimeout(90_000);
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(e.message));

    // Mock 1 day left before month end (Dec 30) BEFORE booting app
    await page.addInitScript(() => {
      (window as any).__E2E_NOW__ = '2026-12-30T11:00:00.000Z';
      localStorage.removeItem('emergency_prompt_state_limpieza');
    });

    await bootApp(page, { sectionsOpen: true });

    await page.evaluate(() => {
      const store = (window as any).useAppStore.getState();
      // Replace cleaning tasks with 8 crisp monthly tasks
      Object.values(store.tasks).forEach((t: any) => {
        if (t.categoryId === 'limpieza') store.deleteTaskWithOptions(t.id, { permanent: true });
      });
      const baseDate = '2026-12-01T09:00:00.000Z';
      const monthlyItems = [
        { id: 'em_1', title: 'Poner la lavadora con edredones', isEssential: true },
        { id: 'em_2', title: 'Cambiar las sábanas', isEssential: true },
        { id: 'em_3', title: 'Desinfectar el baño básico', isEssential: true },
        { id: 'em_4', title: 'Repasar encimera de cocina', isEssential: true },
        { id: 'em_5', title: 'Limpiar altillos de los armarios', isEssential: false },
        { id: 'em_6', title: 'Limpiar cristales exteriores', isEssential: false },
        { id: 'em_7', title: 'Aspirar detrás del sofá', isEssential: false },
        { id: 'em_8', title: 'Descalcificar electrodomésticos', isEssential: false },
      ];
      monthlyItems.forEach((item, idx) => {
        store.addTask({
          id: item.id,
          title: item.title,
          categoryId: 'limpieza',
          sectionId: 'sec_limp_mensual_general',
          cycle_id: 'cycle_month',
          isEssential: item.isEssential,
          status: 'pending',
          order: idx,
          created_at: baseDate,
        });
      });
    });

    await page.locator('.ios-list-item[data-list-id="limpieza"]').click();

    // Progressive Stage 3 pop-up must appear automatically with empathetic copy
    const modal = page.getByTestId('emergency-motivation-modal');
    await expect(modal).toBeVisible({ timeout: 10_000 });
    await expect(modal).toContainText(/No te apetece/i);
    await expect(modal).toContainText(/queda un d[ií]a/i);

    // Activate Emergency Plan
    await modal.getByTestId('activate-emergency-plan-btn').click();
    await expect(modal).toBeHidden();

    const banner = page.getByTestId('emergency-mode-banner');
    await expect(banner).toBeVisible();
    await expect(banner).toHaveAttribute('data-month-saved', 'false');

    // Only the 4 essential tasks should remain visible; non-essentials hidden without deletion
    await expect(page.locator('.task-item-wrapper')).toHaveCount(4);
    await expect(page.locator('.task-item-wrapper[data-task-id="em_1"]')).toBeVisible();
    await expect(page.locator('.task-item-wrapper[data-task-id="em_2"]')).toBeVisible();
    await expect(page.locator('.task-item-wrapper[data-task-id="em_5"]')).toHaveCount(0);

    // Responsive overflow check while Emergency Banner is active
    for (const vp of VIEWPORTS) {
      await page.setViewportSize({ width: vp.width, height: vp.height });
      await page.waitForTimeout(100);
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1);
      expect(overflow, `Overflow in Emergency Mode at ${vp.name}`).toBe(false);
    }

    // Complete the 4 essential tasks -> banner switches to "¡Mes salvado!"
    for (const id of ['em_1', 'em_2', 'em_3', 'em_4']) {
      await page.evaluate((tid) => (window as any).useAppStore.getState().toggleTask(tid, false, new Date('2026-12-30T11:00:00.000Z').getTime(), true), id);
    }
    await expect(banner).toHaveAttribute('data-month-saved', 'true');
    await expect(banner).toContainText(/Mes salvado/i);

    // Exit Emergency Plan -> non-essential tasks remain safe and reappear
    await banner.getByTestId('exit-emergency-plan-btn').click();
    await expect(banner).toBeHidden();
    await expect(page.locator('.task-item-wrapper[data-task-id="em_5"]')).toBeVisible();

    expect(errors).toEqual([]);
  });
});
