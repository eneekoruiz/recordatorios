import { test, expect } from '@playwright/test';

test.describe('Cloud Automatic Backups & 1-Click Restore E2E', () => {
  test('manual backup, automatic pre_mass_delete shield, and additive UI restore recover deleted tasks', async ({ page }) => {
    test.setTimeout(60_000);
    const email = `e2e_backups_${Date.now()}@example.com`;
    const password = 'TestPassword123!';

    // Register cloud account on memory-server
    await page.goto('/');
    const regRes = await page.request.post('http://127.0.0.1:3001/api/auth/register', {
      data: { email, password, name: 'Backup User' },
    });
    expect(regRes.ok()).toBe(true);
    const { token, user } = await regRes.json();
    const now = new Date().toISOString();

    const listDef = {
      id: 'prop_sitos_anuales',
      name: 'Propósitos Anuales',
      color: '#007aff',
      icon: 'target',
      order: 0,
      updated_at: now,
    };
    const taskDefs = Array.from({ length: 6 }, (_, i) => ({
      id: `prop_t_${i + 1}`,
      user_id: user.id,
      type: 'task',
      title: `Propósito clave ${i + 1}`,
      categoryId: 'prop_sitos_anuales',
      status: 'pending',
      order: i,
      version: 1,
      created_at: now,
      updated_at: now,
    }));

    const push1 = await page.request.post('http://127.0.0.1:3001/api/sync/push', {
      headers: { Authorization: `Bearer ${token}` },
      data: { lists: [listDef], tasks: taskDefs },
    });
    expect(push1.ok()).toBe(true);

    // Boot app authenticated as this user
    await page.waitForFunction(() => (window as any).useAppStore?.getState().hasHydrated === true);
    await page.evaluate(
      ({ t, uid }) => {
        sessionStorage.setItem('__E2E__', 'true');
        sessionStorage.setItem('daily_greeting_seen_session', 'true');
        localStorage.setItem('daily_greeting_dismissed_day', new Date().toDateString());
        localStorage.setItem('hide_onboarding_guide', 'true');
        (window as any).useAppStore.getState().setToken(t, uid);
      },
      { t: token, uid: user.id }
    );
    await page.waitForTimeout(1000); // la sesión se guarda en IndexedDB con un pequeño retardo
    await page.reload();
    await expect(page.locator('.app-container')).toBeVisible({ timeout: 10_000 });

    // Open DATA view & create a manual cloud backup
    await page.evaluate(() => window.dispatchEvent(new CustomEvent('select-view', { detail: 'DATA' })));
    const backupsCard = page.locator('[data-testid="cloud-backups-card"]');
    await expect(backupsCard).toBeVisible();
    await page.locator('[data-testid="cloud-backup-create-btn"]').click();
    await expect(page.locator('[data-testid="cloud-backup-item"]').first()).toContainText('Manual', { timeout: 8_000 });
    await expect(page.locator('[data-testid="cloud-backup-item"]').first()).toContainText(/\d+ recordatorios/);

    // Simulate mass delete of 5 tasks pushed to server -> triggers automatic pre_mass_delete shield
    const delTime = new Date(Date.now() + 5_000).toISOString();
    const deleteBatch = taskDefs.slice(0, 5).map((t) => ({
      ...t,
      deleted_at: delTime,
      updated_at: delTime,
      version: 2,
    }));
    const push2 = await page.request.post('http://127.0.0.1:3001/api/sync/push', {
      headers: { Authorization: `Bearer ${token}` },
      data: { tasks: deleteBatch },
    });
    expect(push2.ok()).toBe(true);

    // Reload -> client anti-data-loss guard detects sudden 6 -> 1 drop and blocks overwriting
    await page.reload();
    const blockDialog = page.getByRole('alertdialog', { name: /Ha habido un problema al cargar tus recordatorios/i });
    await expect(blockDialog).toBeVisible({ timeout: 10_000 });
    await expect(blockDialog).toContainText('bajaría de 6 a 1 recordatorios');

    // Accept server version (simulating fresh device with the post-delete server state: only 1 task left)
    await blockDialog.getByRole('button', { name: 'Aceptar versión del servidor' }).click();
    await expect(blockDialog).toBeHidden({ timeout: 10_000 });
    await expect
      .poll(async () =>
        page.evaluate(
          () =>
            Object.values((window as any).useAppStore.getState().tasks).filter(
              (t: any) => !t.deleted_at && t.categoryId === 'prop_sitos_anuales'
            ).length
        )
      )
      .toBe(1);

    // Open DATA view -> pre_mass_delete shield snapshot appears
    await page.evaluate(() => window.dispatchEvent(new CustomEvent('select-view', { detail: 'DATA' })));
    const shieldItem = page.locator('[data-testid="cloud-backup-item"]', { hasText: 'Escudo pre-borrado' }).first();
    await expect(shieldItem).toBeVisible({ timeout: 8_000 });
    await expect(shieldItem).toContainText(/\d+ recordatorios/);

    // Click 1-click additive restore and confirm dialog
    await shieldItem.locator('[data-testid="cloud-backup-restore-btn"]').click();
    await page.getByRole('alertdialog').getByRole('button', { name: 'Restaurar faltantes' }).click();

    // Verify all 6 tasks are back in store and survive reload
    await expect
      .poll(async () =>
        page.evaluate(
          () =>
            Object.values((window as any).useAppStore.getState().tasks).filter(
              (t: any) => !t.deleted_at && t.categoryId === 'prop_sitos_anuales'
            ).length
        )
      )
      .toBe(6);

    await page.reload();
    await expect(page.locator('.app-container')).toBeVisible({ timeout: 10_000 });
    await expect
      .poll(async () =>
        page.evaluate(
          () =>
            Object.values((window as any).useAppStore.getState().tasks).filter(
              (t: any) => !t.deleted_at && t.categoryId === 'prop_sitos_anuales'
            ).length
        )
      )
      .toBe(6);
  });
});
