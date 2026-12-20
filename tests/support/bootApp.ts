import { expect, type Page } from '@playwright/test';

/**
 * Set test preferences before React boots, then wait for actual hydration.
 * `sectionsOpen`: las secciones empiezan plegadas por defecto; la mayoría de pruebas miran filas
 * dentro de secciones y arrancan con ellas abiertas (preferencia local `recordatorios_sections_open`).
 */
export async function bootApp(page: Page, { sectionsOpen = true }: { sectionsOpen?: boolean } = {}) {
  await page.addInitScript((open) => {
    if (open) localStorage.setItem('recordatorios_sections_open', 'true');
    else localStorage.removeItem('recordatorios_sections_open');
    (window as any).__E2E__ = true;
    // The monthly emergency notice depends on the day of the month (it opens
    // from the 10th with old monthly tasks), so tests pinned to "today" would
    // pass in the first days of a month and fail later. Pin its clock to the
    // 3rd of the current month; tests about the notice set their own date.
    if (!(window as any).__E2E_NOW__) {
      const now = new Date();
      (window as any).__E2E_NOW__ = new Date(now.getFullYear(), now.getMonth(), 3, 12).toISOString();
    }
    sessionStorage.setItem('__E2E__', 'true');
    sessionStorage.setItem('daily_greeting_seen_session', 'true');
    localStorage.setItem('daily_greeting_dismissed_day', new Date().toDateString());
    localStorage.setItem('hide_onboarding_guide', 'true');
    localStorage.setItem('pwa_prompt_dismissed', 'true');
  }, sectionsOpen);
  await page.goto('/');
  await page.waitForFunction(() => (window as any).useAppStore?.getState().hasHydrated === true);
  await page.evaluate(() => (window as any).useAppStore.getState().setToken('local_offline_token', 'local_guest_e2e'));
  await expect(page.locator('[data-testid="user-profile-trigger"]').first()).toBeVisible();
}
