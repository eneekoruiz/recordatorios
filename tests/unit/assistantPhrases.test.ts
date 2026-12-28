import { describe, expect, it } from 'vitest';
import type { CustomList, TaskItem } from '../../src/models/Task';
import { AIService } from '../../src/services/AIService';
import { readGrouping } from '../../src/utils/aiIntent';
import { readWorkout } from '../../src/utils/workoutPhrases';

const lists = [
  { id: 'compras', name: 'Compras' }, { id: 'casa', name: 'Casa' }, { id: 'gym', name: 'Gimnasio', listType: 'gym' },
] as unknown as CustomList[];
const tasks = {
  a: { id: 'a', title: 'Llamar al dentista', categoryId: 'casa', status: 'pending', dueDate: new Date().toISOString(), created_at: '' },
} as unknown as Record<string, TaskItem>;
const ask = (text: string, pending?: Parameters<typeof AIService.processPrompt>[4]) => AIService.processPrompt(text, lists, [], tasks, pending, []);

describe('un entreno contado de palabra', () => {
  const sets = (text: string) => readWorkout(text)?.entries.map((e) => [e.exercise, ...e.sets.map((s) => `${s.weightKg ?? '-'}x${s.reps ?? '-'}`)].join(' '));
  it.each([
    ['Hoy he hecho press banca 3 series con 60 kg a 8 reps y curl de bíceps 3x12 con 14', ['press banca 60x8 60x8 60x8', 'curl de bíceps 14x12 14x12 14x12']],
    ['sentadilla 4x10 con 80kg, prensa 3x12 a 120 kg y gemelos 3x15', ['sentadilla 80x10 80x10 80x10 80x10', 'prensa 120x12 120x12 120x12', 'gemelos -x15 -x15 -x15']],
    ['press militar 60, 65 y 70 kg a 6 repeticiones', ['press militar 60x6 65x6 70x6']],
    ['he hecho dominadas, 4 series de 8', ['dominadas -x8 -x8 -x8 -x8']],
    ['remo con barra tres series de 10 con 52,5 kg y luego face pull 3x15', ['remo con barra 52.5x10 52.5x10 52.5x10', 'face pull -x15 -x15 -x15']],
  ])('%s', (text, expected) => expect(sets(text)).toEqual(expected));

  it.each([
    'comprar 2 kg de patatas', 'comprar 3x2 de leche', '¿cuántas series hice ayer?', 'ver la serie The Bear', 'recuérdame hacer 3 series de abdominales',
    'marca press banca como hecho con 60 kg a 8 reps', 'llamar al dentista mañana a las 10', 'beber 8 vasos de agua al día',
  ])('no es un entreno: %s', (text) => expect(readWorkout(text)).toBeNull());

  it('se propone serie a serie, no como un recuerdo suelto', async () => {
    const batch = await ask('Hoy he hecho press banca 3 series con 60 kg a 8 reps y curl de bíceps 3x12 con 14');
    expect(batch.workoutLog?.entries).toHaveLength(2);
    expect(batch.tasks).toHaveLength(0);
  });
});

describe('agrupar', () => {
  it.each([
    ['agrupa en Cena de Nochevieja: comprar el vino, hacer el postre y poner la mesa', 'Cena de Nochevieja', ['comprar el vino', 'hacer el postre', 'poner la mesa']],
    ['junta el pan, la leche y los huevos en Desayuno', 'Desayuno', ['pan', 'leche', 'huevos']],
    ['crea una tarea llamada Mudanza con pedir cajas, avisar al casero y cambiar la luz', 'Mudanza', ['pedir cajas', 'avisar al casero', 'cambiar la luz']],
  ])('%s', (text, parent, items) => expect(readGrouping(text)).toEqual({ parent, items }));
  it('propone el recordatorio con su nombre', async () => {
    const { action, reply } = await ask('agrupa en Cena de Nochevieja: comprar el vino, hacer el postre y poner la mesa');
    expect(action?.parentTitle).toBe('Cena de Nochevieja');
    expect(action?.children.map((c) => c.title)).toEqual(['Comprar el vino', 'Hacer el postre', 'Poner la mesa']);
    expect(reply).toContain('Cena de Nochevieja');
  });
});

describe('con una propuesta delante', () => {
  const pending = [{ id: 'p', title: 'Comprar leche', listId: 'compras', listName: 'Compras', selected: true }];
  it.each(['¿Qué tengo hoy?', '¿por cuál empiezo?', '¿qué tengo mañana?', '¿qué hora es?', 'gracias'])('«%s» se contesta y no la cambia', async (text) => {
    const batch = await ask(text, pending);
    expect(batch.supersedesPending).toBeFalsy();
    expect(batch.reply).not.toMatch(/^Cambiado/);
  });
  it.each(['mejor mañana', '¿y si mejor a las 11?', 'el jueves', 'cada semana', 'en Casa'])('«%s» sí la cambia', async (text) => {
    expect((await ask(text, pending)).supersedesPending).toBe(true);
  });
});

describe('lo que se resuelve con lo que hay en la app', () => {
  it.each([
    ['cuánto es 12 por 8', '12 × 8 = **96**'], ['el 20% de 45', '20 % de 45 = **9**'], ['suma 12, 8 y 5,50', '12 + 8 + 5,50 = **25,5**'], ['¿cuánto son 100 entre 3?', '100 ÷ 3 = **33,33**'], ['12,50 x 4', '12,50 × 4 = **50**'],
  ])('%s', async (text, reply) => expect((await ask(text)).reply).toBe(reply));
  it.each(['comprar 2 kg de pan', '3 por favor', 'reunión 12 a 14', 'pagar 20 € a Ana'])('«%s» no es una cuenta', async (text) => expect((await ask(text)).reply).not.toContain('='));

  it('planifica la semana: coloca lo atrasado y lo que no tiene fecha en los días más libres', async () => {
    const day = (n: number) => new Date(Date.now() + n * 86_400_000).toISOString();
    const week = {
      a: { id: 'a', title: 'Pagar el seguro', categoryId: 'casa', status: 'pending', dueDate: day(-3), created_at: '1' }, b: { id: 'b', title: 'Pintar la valla', categoryId: 'casa', status: 'pending', created_at: '2' },
      c: { id: 'c', title: 'Reunión', categoryId: 'casa', status: 'pending', dueDate: day(1), created_at: '3' }, d: { id: 'd', title: 'Leche', categoryId: 'compras', status: 'pending', created_at: '4' },
    } as unknown as Record<string, TaskItem>;
    const { taskUpdates, reply } = await AIService.processPrompt('Planifica mi semana', lists, [], week, undefined, []);
    expect(taskUpdates?.map((u) => u.originalTitle)).toEqual(['Pagar el seguro', 'Pintar la valla']);
    expect(reply).toContain('1 cosa atrasada y 1 sin fecha');
    // Mañana ya hay una reunión: la valla va al día siguiente, que está libre.
    expect(new Date(taskUpdates![1].dueDate!).toDateString()).toBe(new Date(day(2)).toDateString());
  });
  it('la compra de siempre sale de lo que más se ha comprado, con su último precio y sin lo que ya está en la lista', async () => {
    const item = (id: string, title: string, status: string, at: string, price?: number) => [id, { id, title, categoryId: 'compras', status, created_at: at, completed_at: at, price }];
    const shop = Object.fromEntries([
      item('1', 'Leche', 'completed', '2026-01-01', 1.1), item('2', 'Leche', 'completed', '2026-02-01', 1.2), item('3', 'Huevos', 'completed', '2026-01-01', 2.5), item('4', 'Pan', 'completed', '2026-01-05'),
      item('5', 'Café', 'completed', '2026-01-03'), item('6', 'café', 'pending', '2026-02-02'),
    ]) as unknown as Record<string, TaskItem>;
    const { tasks: proposed } = await AIService.processPrompt('Hazme la compra de siempre', lists, [], shop, undefined, []);
    expect(proposed.map((t) => [t.title, t.price, t.listId])).toEqual([['Leche', 1.2, 'compras'], ['Pan', undefined, 'compras'], ['Huevos', 2.5, 'compras']]);
  });
  it('la maleta depende de adónde se va', async () => {
    const { action } = await ask('qué me llevo a un viaje a la playa');
    expect(action?.parentTitle).toBe('Hacer la maleta');
    expect(action?.children.map((c) => c.title)).toEqual(expect.arrayContaining(['Cargador', 'Bañador']));
    expect((await ask('hacer la maleta mañana')).tasks[0].title).toBe('Hacer la maleta');
  });
  it.each(['qué tengo que comprar', '¿qué hay en la compra?', 'dime la lista de la compra', '¿Qué tengo en Compras?'])('«%s» enseña la compra', async (text) => {
    const batch = await AIService.processPrompt(text, lists, [], { p: { id: 'p', title: 'Pan', price: 1.5, categoryId: 'compras', status: 'pending', created_at: '' } } as unknown as Record<string, TaskItem>, undefined, []);
    expect(batch.reply).toBe('En **Compras** te queda 1, unos 1,50\u00a0€:\n\n- Pan, 1,50\u00a0€');
  });
  it('la alarma de las 7 es de la mañana', async () => {
    for (const text of ['ponme la alarma mañana a las 7', 'despertarme mañana a las 7']) expect(new Date((await ask(text)).tasks[0].dueDate!).getHours()).toBe(7);
    expect((await ask('ponme la alarma mañana a las 7')).tasks[0].title).toBe('Alarma');
  });
});

describe('«para mañana», dicho al final', () => {
  it('vale para todo lo que se compra', async () => {
    const { tasks: proposed } = await ask('Comprar aguacates por 2.40€ y leche por 1.20€ para mañana por la tarde');
    expect(proposed.map((t) => [t.title, t.price, t.timeOfDay])).toEqual([['Comprar aguacates', 2.4, 'afternoon'], ['Comprar leche', 1.2, 'afternoon']]);
    const tomorrow = new Date(Date.now() + 86_400_000).toDateString();
    expect(proposed.map((t) => new Date(t.dueDate!).toDateString())).toEqual([tomorrow, tomorrow]);
  });
  it('no se cuela en otra cosa con su propio verbo', async () => {
    const { tasks: proposed } = await ask('comprar pan y llamar al médico mañana a las 10');
    expect(proposed.map((t) => Boolean(t.dueDate))).toEqual([false, true]);
  });
});
