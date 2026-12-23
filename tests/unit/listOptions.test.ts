import { beforeEach, describe, expect, it } from 'vitest';
import type { CustomList, TaskItem } from '../../src/models/Task';
import { useAppStore } from '../../src/store/useAppStore';
import { LIST_TEMPLATES, createListFromTemplate, finishAccountSetup, goalYears } from '../../src/data/listTemplates';
import { collectTags, matchesSmartFilter, parseTags, smartViewDefaults, spentThisMonth, trainedDays, withListDefaults, withoutTags } from '../../src/utils/listOptions';
import { duplicateList } from '../../src/utils/listActions';
import { parseNaturalLanguage } from '../../src/utils/nlp';
import { getGroceryCategory, getListType } from '../../src/utils/specialLists';
import { withoutUnusedRoutines } from '../../src/utils/gymExercises';
import { isBrandNewAccount } from '../../src/hooks/useDataHygiene';

const task = (over: Partial<TaskItem>): TaskItem => ({ id: 't', title: 'x', type: 'task', status: 'pending', created_at: '', updated_at: '', ...over } as TaskItem);
const now = new Date(2026, 11, 23, 10);
const store = () => useAppStore.getState();

beforeEach(() => useAppStore.setState({ lists: [], tasks: {}, listSections: [], accountSetup: undefined }));

describe('etiquetas', () => {
  it('se leen del texto y salen del título', () => {
    const r = parseNaturalLanguage('Llamar a Ana #trabajo #Urgente');
    expect(r.tags).toEqual(['trabajo', 'urgente']);
    expect(r.cleanTitle).toBe('Llamar a Ana');
    expect(withoutTags('Llamar a Ana #trabajo')).toBe('Llamar a Ana');
  });
  it('las que nombran una frecuencia siguen siendo frecuencia, y solo ellas', () => {
    expect(parseNaturalLanguage('Regar #semanal')).toMatchObject({ suggestedCycleId: 'cycle_week', tags: undefined });
    expect(parseNaturalLanguage('Leer el tema #estudiar')).toMatchObject({ suggestedCycleId: undefined, tags: ['estudiar'] });
  });
  it('un número con almohadilla no es una etiqueta', () => {
    const r = parseNaturalLanguage('Pagar la factura #345');
    expect(r.tags).toBeUndefined();
    expect(r.cleanTitle).toContain('#345');
  });
  it('se normalizan y se cuentan', () => {
    expect(parseTags('#Casa, casa coche')).toEqual(['casa', 'coche']);
    expect(collectTags({ a: task({ id: 'a', tags: ['casa'] }), b: task({ id: 'b', tags: ['casa', 'coche'] }) }).map((t) => t.tag)).toEqual(['casa', 'coche']);
  });
});

describe('listas inteligentes propias', () => {
  const due = (days: number) => new Date(2026, 11, 23 + days, 12).toISOString();
  it('cumplen todas las condiciones, o basta con una', () => {
    const t = task({ tags: ['casa'], dueDate: due(1) });
    expect(matchesSmartFilter(t, { tags: ['casa'], date: 'today' }, now)).toBe(false);
    expect(matchesSmartFilter(t, { tags: ['casa'], date: 'today', match: 'any' }, now)).toBe(true);
  });
  it('entienden las fechas', () => {
    expect(matchesSmartFilter(task({ dueDate: due(-1) }), { date: 'overdue' }, now)).toBe(true);
    expect(matchesSmartFilter(task({ dueDate: due(0) }), { date: 'today' }, now)).toBe(true);
    expect(matchesSmartFilter(task({ dueDate: due(6) }), { date: 'week' }, now)).toBe(true);
    expect(matchesSmartFilter(task({ dueDate: due(7) }), { date: 'week' }, now)).toBe(false);
    expect(matchesSmartFilter(task({}), { date: 'overdue' }, now)).toBe(false);
    expect(matchesSmartFilter(task({}), { date: 'none' }, now)).toBe(true);
  });
  it('sin condiciones no reúnen nada', () => expect(matchesSmartFilter(task({}), {}, now)).toBe(false));
  it('lo que se escribe en una se queda a la vista en ella', () => {
    const lists = [{ id: 'l', name: 'L', color: '#000', smartFilter: { tags: ['casa'], flagged: true, date: 'week' } }] as CustomList[];
    const t = task(smartViewDefaults('list_l', lists)!);
    expect(matchesSmartFilter(t, lists[0].smartFilter!)).toBe(true);
    expect(smartViewDefaults('smart_tag_casa', [])).toEqual({ tags: ['casa'] });
    expect(smartViewDefaults('smart_today', lists)).toBeNull();
  });
});

describe('opciones de cada lista', () => {
  const lists = [
    { id: 'c', name: 'Citas', color: '#000', listType: 'events', defaultAlertDays: 3 },
    { id: 'g', name: 'Fuerza', color: '#000', listType: 'gym', defaultRestSeconds: 120 },
  ] as CustomList[];
  it('ponen el aviso y el descanso sin pisar lo escrito', () => {
    expect(withListDefaults({ categoryId: 'c', dueDate: now.toISOString() }, lists).alerts).toMatchObject([{ type: 'before', offsetMinutes: 4320 }]);
    expect(withListDefaults({ categoryId: 'c' }, lists).alerts).toBeUndefined();
    expect(withListDefaults({ categoryId: 'g' }, lists).restDuration).toBe(120);
    expect(withListDefaults({ categoryId: 'g', restDuration: 60 }, lists).restDuration).toBe(60);
  });
  it('suman lo gastado este mes, no lo anterior', () => {
    const at = (m: number) => new Date(2026, m, 5).getTime();
    expect(spentThisMonth([task({ price: 2.5, quantity: 2, completionHistory: [at(11), at(10)] }), task({ price: 9 })], now)).toBe(5);
  });
  it('cuentan los días entrenados de lunes a domingo', () => {
    const days = trainedDays([task({ completionHistory: [new Date(2026, 11, 21, 9).getTime(), new Date(2026, 11, 20, 9).getTime()] })], now);
    expect(days).toEqual([true, false, false, false, false, false, false]);
  });
});

describe('pasillos', () => {
  it.each([
    ['Detergente', 'Limpieza y Hogar'], ['Pizza congelada', 'Congelados'], ['Guisantes congelados', 'Congelados'], ['Pan', 'Panadería y Desayuno'],
    ['Pantalla', null], ['Zumo de naranja', 'Bebidas'], ['Té verde', 'Bebidas'], ['Tomates', 'Frutas y Verduras'], ['Tomate frito', 'Despensa'],
    ['Patatas fritas', 'Despensa'], ['Pasta de dientes', 'Cuidado Personal'], ['Pasta', 'Despensa'], ['Sal', 'Despensa'], ['Salmón', 'Carnes y Pescados'],
    ['2 kg de peras', 'Frutas y Verduras'], ['Papel higiénico', 'Limpieza y Hogar'], ['Leche', 'Lácteos y Huevos'], ['Destornillador', null],
  ])('%s → %s', (name, aisle) => expect(getGroceryCategory(name)).toBe(aisle));
});

describe('cuenta nueva', () => {
  it('empieza solo con lo elegido', () => {
    expect(isBrandNewAccount(store())).toBe(true);
    finishAccountSetup(['compras', 'limpieza']);
    expect(store().lists.map((l) => l.id).sort()).toEqual(['compras', 'limpieza']);
    expect(Object.values(store().tasks).every((t) => t.categoryId === 'limpieza')).toBe(true);
    expect(store().accountSetup).toBe('chosen');
    expect(isBrandNewAccount(store())).toBe(false);
  });
  it('en blanco no trae nada', () => {
    finishAccountSetup([]);
    expect(store().lists).toEqual([]);
    expect(isBrandNewAccount(store())).toBe(false);
  });
  it('cada plantilla crea una lista de su tipo', () => {
    for (const template of LIST_TEMPLATES) {
      const id = createListFromTemplate(template);
      const list = store().lists.find((l) => l.id === id)!;
      expect(getListType(list, id), template.id).toBe(template.type);
    }
  });
  it('repetir una plantilla no pisa la que hay', () => {
    const viaje = LIST_TEMPLATES.find((t) => t.id === 'viaje')!;
    const first = createListFromTemplate(viaje);
    const second = createListFromTemplate(viaje);
    expect(second).not.toBe(first);
    expect(store().lists.map((l) => l.name)).toEqual(['Viaje', 'Viaje 2']);
  });
  it('las rutinas de gimnasio sin usar no cuentan como pendientes', () => {
    finishAccountSetup(['gimnasio']);
    const all = Object.values(store().tasks);
    const shown = withoutUnusedRoutines(all, store().lists, store().listSections);
    expect(shown.length).toBeGreaterThan(0);
    expect(shown.length).toBeLessThan(all.length / 2);
  });
  it('a finales de año ya se piensa en el siguiente', () => {
    expect(goalYears(now)).toEqual(['2027', '2026']);
    expect(goalYears(new Date(2027, 2, 1))).toEqual(['2027']);
  });
});

describe('duplicar una lista', () => {
  it('copia secciones y recordatorios, todo por hacer', () => {
    createListFromTemplate(LIST_TEMPLATES.find((t) => t.id === 'viaje')!);
    const original = Object.values(store().tasks);
    useAppStore.setState({ tasks: { ...store().tasks, [original[0].id]: { ...original[0], status: 'completed', completionHistory: [1] } } });
    const id = duplicateList('viaje')!;
    const copies = Object.values(store().tasks).filter((t) => t.categoryId === id);
    const sections = new Set(store().listSections.filter((s) => s.listId === id).map((s) => s.id));
    expect(copies).toHaveLength(original.length);
    expect(copies.every((t) => t.status === 'pending' && !t.completionHistory?.length && sections.has(t.sectionId!))).toBe(true);
    expect(store().lists.find((l) => l.id === id)?.name).toBe('Viaje (copia)');
  });
});
