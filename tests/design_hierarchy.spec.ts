import { test, expect, type Page } from '@playwright/test';
import { bootApp } from './support/bootApp';

const event = (page: Page, name: string, detail?: unknown) => page.evaluate(
  ([name, detail]) => window.dispatchEvent(new CustomEvent(name as string, { detail })), [name, detail] as const,
);
async function seed(page: Page) {
  await bootApp(page);
  await page.evaluate(() => {
    const state = (window as any).useAppStore.getState();
    state.addList({ id: 'hierarchy', name: 'Casa tranquila', color: '#007aff' });
    state.addListSection({ id: 'hierarchy-section', listId: 'hierarchy', name: 'Cocina', order: 0 });
    state.addTask({ id: 'hierarchy-task', title: 'Revisar la cocina', categoryId: 'hierarchy', sectionId: 'hierarchy-section', status: 'pending', duration: 15, cycle_id: 'cycle_week', timeOfDay: 'morning', price: 12, quantity: 2, dueDate: (() => { const d = new Date(); d.setHours(0, 0, 0, 0); return d.toISOString(); })() });
  });
  await event(page, 'select-view', 'list_hierarchy');
}

test('task metadata is directly actionable without a redundant disclosure', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await seed(page);
  const section = page.locator('.group-header', { hasText: 'Cocina' });
  const expand = section.getByRole('button', { name: /^Desplegar / });
  if (await expand.count()) await expand.click();
  const row = page.locator('[data-task-id="hierarchy-task"]').first();
  await expect(row.locator('details')).toHaveCount(0);
  // Los datos son una línea de texto (sin botones diminutos); la zona táctil es la fila entera.
  await expect(row.locator('.task-meta-line button')).toHaveCount(0);
  const box = await row.locator('.task-row').boundingBox();
  expect(box?.height).toBeGreaterThanOrEqual(44);
  const meta = row.locator('.task-meta-line');
  await expect(meta).toContainText('15 min');
  await expect(meta).toContainText('12,00 €');
  // Cada dato de la línea sigue siendo accionable: el momento del día rota sin completar la tarea…
  await meta.locator('[data-meta-field="time-of-day"]').click();
  expect(await page.evaluate(() => (window as any).useAppStore.getState().tasks['hierarchy-task'].timeOfDay)).toBe('afternoon');
  expect(await page.evaluate(() => (window as any).useAppStore.getState().tasks['hierarchy-task'].status)).toBe('pending');
  // …y la duración abre el editor en su campo.
  await meta.locator('[data-meta-field="duration"]').click();
  await expect(page.getByRole('dialog', { name: 'Detalles', exact: true })).toBeVisible();
  await expect(page.locator('#campo-duration')).toBeVisible();
  await expect(page.locator('#campo-duration')).toHaveAttribute('aria-expanded', 'true');
});

test('management discloses every row command and preserves pinning', async ({ page }) => {
  await seed(page);
  await event(page, 'open-manage-lists-modal');
  const row = page.getByTestId('manage-lists-item-hierarchy');
  await row.getByLabel('Opciones de Casa tranquila', { exact: true }).click();
  const menu = page.getByRole('dialog', { name: 'Opciones de «Casa tranquila»' });
  await expect(menu.getByRole('button', { name: 'Personalizar', exact: true })).toBeVisible();
  await expect(menu.getByRole('button', { name: 'Eliminar', exact: true })).toBeVisible();
  await expect(menu.getByRole('button', { name: /^Mover (arriba|abajo)$/ })).toHaveCount(2);
  await menu.getByRole('button', { name: 'Fijar arriba', exact: true }).click();
  expect(await page.evaluate(() => (window as any).useAppStore.getState().lists.find((l: any) => l.id === 'hierarchy').isPinned)).toBe(true);
  await expect(row).toContainText('fijada');

  const sheet = page.getByRole('dialog', { name: 'Gestionar listas', exact: true });
  await sheet.getByRole('button', { name: 'Seleccionar', exact: true }).click();
  await row.getByRole('checkbox').click();
  await expect(row.getByRole('checkbox')).toBeChecked();
  await expect(sheet.getByRole('button', { name: 'Eliminar 1', exact: true })).toBeEnabled();
});

test('sheets contain keyboard focus and restore the trigger', async ({ page }) => {
  await seed(page);
  const trigger = page.getByTestId('user-profile-trigger').first();
  for (const name of ['open-shortcuts-modal', 'open-command-palette', 'open-ai-assistant', 'open-manage-lists-modal', 'open-new-task-drawer']) {
    await trigger.focus();
    await event(page, name);
    const dialog = page.getByRole('dialog').last();
    await expect(dialog).toBeVisible();
    await expect.poll(() => dialog.evaluate(node => node.contains(document.activeElement))).toBe(true);
    const last = dialog.locator('button:visible:not([disabled]), input:visible:not([disabled]), textarea:visible:not([disabled]), select:visible:not([disabled]), [tabindex="0"]:visible').last();
    await last.focus();
    await page.keyboard.press('Tab');
    expect(await dialog.evaluate(node => node.contains(document.activeElement))).toBe(true);
    await page.keyboard.press('Escape');
    await expect(dialog).not.toBeVisible();
    await expect(trigger).toBeFocused();
  }
});

test('mobile section options remain directly accessible', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await seed(page);
  const section = page.locator('.group-header', { hasText: 'Cocina' });
  const options = section.getByRole('button', { name: /^Opciones de / });
  await expect(options).toBeVisible();
  for (const target of [options]) {
    const bounds = await target.boundingBox();
    expect(bounds?.height).toBeGreaterThanOrEqual(44);
    expect(bounds?.width).toBeGreaterThanOrEqual(44);
  }
  await options.click();
  await expect(page.getByRole('button', { name: 'Cambiar nombre', exact: true })).toBeVisible();
});

 test('empty tasks have no extra metadata row and use the existing editor', async ({ page }) => {
  await seed(page);
  await page.evaluate(() => (window as any).useAppStore.getState().addTask({id:'empty-meta',title:'Sin datos secundarios',categoryId:'hierarchy',status:'pending'}));
  const row=page.locator('[data-task-id="empty-meta"]').first();
  await expect(row.locator('.task-context')).toHaveCount(0);
  await row.getByRole('button',{name:'Detalles de «Sin datos secundarios»',exact:true}).click();
  await expect(page.getByRole('dialog',{name:'Detalles',exact:true})).toBeVisible();
  expect(await page.evaluate(()=>(window as any).useAppStore.getState().tasks['empty-meta'].status)).toBe('pending');
});

test('management and configuration reflow at narrow widths and enlarged text', async ({page}) => {
  await seed(page);
  for(const [width,font] of [[320,16],[390,32],[320,32]]) {
    await page.setViewportSize({width,height:844});
    await page.evaluate(font => document.documentElement.style.fontSize=font+'px',font);
    await event(page,'open-manage-lists-modal');
    const sheet=page.getByRole('dialog',{name:'Gestionar listas',exact:true});
    await expect(sheet).toBeVisible();
    await expect.poll(() => sheet.evaluate(el=>el.scrollWidth<=el.clientWidth+1), { message: `Management overflow at ${width}px and ${font}px text` }).toBe(true);
    const row=page.getByTestId('manage-lists-item-hierarchy');
    await row.getByRole('button',{name:'Personalizar Casa tranquila',exact:true}).click();
    const config=page.getByRole('dialog',{name:'Editar lista',exact:true});
    await expect(config).toBeVisible();
    await expect.poll(() => config.evaluate(el => {
      const cancel = el.querySelector<HTMLElement>('.sheet-navbar-btn:not(.is-primary)')!.getBoundingClientRect();
      const save = el.querySelector<HTMLElement>('.sheet-navbar-btn.is-primary')!.getBoundingClientRect();
      const title = el.querySelector<HTMLElement>('.sheet-navbar-title')!.getBoundingClientRect();
      const apart = (a: DOMRect, b: DOMRect) => a.right <= b.left + 1 || b.right <= a.left + 1 || a.bottom <= b.top + 1 || b.bottom <= a.top + 1;
      return { actions: apart(cancel, save), titleCancel: apart(title, cancel), titleSave: apart(title, save), titleReadable: title.width > 40 };
    }), { message: `Configuration actions overlap at ${width}px and ${font}px text` }).toEqual({ actions: true, titleCancel: true, titleSave: true, titleReadable: true });
    expect(await config.evaluate(el=>el.scrollWidth<=el.clientWidth+1)).toBe(true);
    await config.getByRole('button',{name:'Cancelar',exact:true}).click();
    const management=page.getByRole('dialog',{name:'Gestionar listas',exact:true});
    if(await management.count()) await management.getByRole('button',{name:'Listo',exact:true}).click();
  }
});

test('batch sheets trap focus and Escape preserves selection and tasks', async ({page}) => {
  await seed(page);
  const section=page.locator('.group-header',{hasText:'Cocina'});
  const expand=section.getByRole('button',{name:/^Desplegar /});
  if(await expand.count()) await expand.click();
  await event(page,'enter-selection-mode');
  await page.locator('[data-task-id="hierarchy-task"] .task-row').first().click();
  for(const [label,name] of [['Mover todos a otra sección','Mover selección a una sección'],['Meter todos dentro de otro recordatorio','Meter la selección dentro de un recordatorio']]) {
    const trigger=page.getByRole('button',{name:label,exact:true});
    await trigger.click();
    const dialog=page.getByRole('dialog',{name,exact:true});
    await expect(dialog).toBeVisible();
    await expect.poll(()=>dialog.evaluate(node=>node.contains(document.activeElement))).toBe(true);
    for(let i=0;i<6;i++) await page.keyboard.press('Tab');
    expect(await dialog.evaluate(node=>node.contains(document.activeElement))).toBe(true);
    await page.keyboard.press('Escape');
    await expect(dialog).not.toBeVisible();
    await expect(trigger).toBeFocused();
    expect(await page.evaluate(()=>(window as any).useAppStore.getState().tasks['hierarchy-task'].status)).toBe('pending');
    expect(await page.evaluate(()=>(window as any).useAppStore.getState().tasks['hierarchy-task'].deleted_at)).toBeFalsy();
  }
});

