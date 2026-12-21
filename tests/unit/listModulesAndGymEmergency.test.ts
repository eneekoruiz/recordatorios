import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../../server/app.js';
import { createMemoryPrisma } from '../support/memoryPrisma.js';
import {
  ListDomainRegistry,
  genericModule,
  gimnasioModule,
  limpiezaModule,
  comprasModule,
  listDomainRegistry,
  classifyGymDisplaySection,
  classifyGymMuscleGroup,
  getExercisesForMuscleGroup,
} from '../../src/domain/listModules';
import { useAppStore } from '../../src/store/useAppStore';
import { calculateGymExecutionStats } from '../../src/utils/gymStats';
import {
  evaluateEmergencyMotivation,
  getEssentialTasksForList,
  getMonthKey,
} from '../../src/utils/emergencyPlan';
import type { TaskItem } from '../../src/models/Task';

let server: any;
let base: string;
let prisma: any;

beforeAll(async () => {
  process.env.JWT_SECRET = 'test-secret-with-enough-length';
  process.env.BCRYPT_COST = '4';
  delete process.env.VERCEL;
  process.env.NODE_ENV = 'test';
  prisma = createMemoryPrisma();
  await new Promise<void>((resolve) => {
    server = createApp({ prisma }).listen(0, () => resolve());
  });
  base = `http://127.0.0.1:${server.address().port}`;
});

afterAll(() => server?.close());

describe('ListDomainRegistry & Strategy pattern', () => {
  it('resolves Limpieza, Gimnasio, Compras, and custom registered list plugins cleanly', () => {
    expect(listDomainRegistry.resolve('gimnasio').id).toBe('gimnasio');
    expect(listDomainRegistry.resolve('limpieza').id).toBe('limpieza');
    expect(listDomainRegistry.resolve('compras').id).toBe('compras');
    expect(listDomainRegistry.resolve('mi_lista_custom').id).toBe('generic');

    const customRegistry = new ListDomainRegistry(genericModule, [gimnasioModule, limpiezaModule, comprasModule]);
    customRegistry.register({
      id: 'viajes' as any,
      label: 'Viajes',
      accentColor: '#5856d6',
      defaultSortMode: 'manual',
      viewModes: [{ id: 'sections', label: 'Por maleta' }],
      capabilities: {
        customSections: true,
        exerciseQuickSwap: false,
        emergencyPlan: false,
        groceryAutoClassify: false,
        supportsDuration: false,
        supportsSequenceMode: false,
      },
      matches: (id, list) => id === 'viajes' || list?.name?.toLowerCase().includes('viaje') || false,
    });
    expect(customRegistry.resolve('viajes').label).toBe('Viajes');
  });

  it('groups Gym tasks into Multiarticulares, Espalda, Tríceps and filters swap options by exact muscle group', () => {
    const sampleTasks: TaskItem[] = [
      { id: '1', user_id: 'u', type: 'task', title: 'Press de banca', status: 'pending', created_at: '', updated_at: '', version: 1 },
      { id: '2', user_id: 'u', type: 'task', title: 'Remo en polea', status: 'pending', created_at: '', updated_at: '', version: 1 },
      { id: '3', user_id: 'u', type: 'task', title: 'Extensión de tríceps en polea', status: 'pending', created_at: '', updated_at: '', version: 1 },
      { id: '4', user_id: 'u', type: 'task', title: 'Descanso', isRest: true, status: 'pending', created_at: '', updated_at: '', version: 1 },
    ];

    expect(classifyGymDisplaySection(sampleTasks[0])).toBe('multiarticular');
    expect(classifyGymDisplaySection(sampleTasks[1])).toBe('espalda');
    expect(classifyGymDisplaySection(sampleTasks[2])).toBe('triceps');
    expect(classifyGymMuscleGroup('Remo en polea')).toBe('espalda');

    const grouped = gimnasioModule.groupTasksForSpecialMode!(sampleTasks, { customExercises: [] });
    expect(grouped.map((g) => g.spec.key)).toEqual(['multiarticular', 'espalda', 'triceps']);

    const espaldaOptions = getExercisesForMuscleGroup('espalda', [], 'Remo en polea');
    expect(espaldaOptions.length).toBeGreaterThan(0);
    expect(espaldaOptions.every((o) => o.muscleGroup === 'espalda')).toBe(true);
    expect(espaldaOptions.some((o) => /tr[ií]ceps|press de banca|sentadilla/i.test(o.name))).toBe(false);
  });
});

describe('CustomExercise DB API, User Isolation & Real Execution Statistics', () => {
  beforeEach(() => {
    useAppStore.getState().logout();
  });

  it('persists custom exercises scoped strictly per user via REST API and /sync/pull', async () => {
    const regA = await fetch(`${base}/api/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: `gym_a_${Date.now()}@example.com`, password: 'Password123!' }),
    });
    const regB = await fetch(`${base}/api/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: `gym_b_${Date.now()}@example.com`, password: 'Password123!' }),
    });
    const userA = await regA.json();
    const userB = await regB.json();

    const saveRes = await fetch(`${base}/api/exercises/custom`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${userA.token}` },
      body: JSON.stringify({
        name: 'Remo Seal en banco inclinado',
        muscleGroup: 'espalda',
        equipment: 'Mancuernas + banco',
        notes: 'Codos atrás sin balanceo lumbar',
      }),
    });
    expect(saveRes.status).toBe(201);
    const savedBody = await saveRes.json();
    expect(savedBody.exercise.name).toBe('Remo Seal en banco inclinado');
    expect(savedBody.exercise.muscleGroup).toBe('espalda');

    const pullA = await fetch(`${base}/api/sync/pull?lastToken=0`, {
      headers: { Authorization: `Bearer ${userA.token}` },
    });
    const pullABody = await pullA.json();
    expect(pullABody.customExercises.some((e: any) => e.name === 'Remo Seal en banco inclinado')).toBe(true);

    // User B must NOT see User A's custom exercise
    const listB = await fetch(`${base}/api/exercises/custom?muscleGroup=espalda`, {
      headers: { Authorization: `Bearer ${userB.token}` },
    });
    const listBBody = await listB.json();
    expect(listBBody.exercises).toEqual([]);
  });

  it('records real substituted exercise execution into analytics instead of initial planned exercise', () => {
    const store = useAppStore.getState();
    store.addList({ id: 'gimnasio', name: 'Gimnasio', color: '#ff3b30', listType: 'routines' });
    store.addTask({
      id: 'gym_remo_polea',
      title: 'Remo en polea',
      categoryId: 'gimnasio',
      sectionId: 'sec_gym_d2',
      targetCount: 4,
      weightLogs: [{ set: 1, weightKg: 60, reps: 10, date: new Date().toISOString() }],
      status: 'pending',
    });

    const customEx = store.addCustomExercise({
      name: 'Remo T con pecho apoyado',
      muscleGroup: 'espalda',
      equipment: 'Máquina T',
    });
    store.substituteGymExercise('gym_remo_polea', {
      newTitle: customEx.name,
      exerciseId: customEx.id,
      muscleGroup: 'espalda',
    });

    const afterSwap = useAppStore.getState().tasks['gym_remo_polea'];
    expect(afterSwap.title).toBe('Remo en polea');
    expect(afterSwap.activeSubstitution?.substitutedTitle).toBe('Remo T con pecho apoyado');

    // Complete all 4 sets (targetCount = 4)
    for (let i = 0; i < 4; i++) {
      useAppStore.getState().toggleTask('gym_remo_polea', false, Date.now(), true);
    }

    const stateAfterComplete = useAppStore.getState();
    const stats = calculateGymExecutionStats(
      Object.values(stateAfterComplete.tasks),
      stateAfterComplete.lists,
      stateAfterComplete.customExercises
    );

    expect(stats.totalExecutions).toBe(1);
    expect(stats.totalSubstitutions).toBe(1);
    expect(stats.byExercise.find((e) => e.exerciseName === 'Remo T con pecho apoyado')?.executions).toBe(1);
    expect(stats.byExercise.find((e) => e.exerciseName === 'Remo en polea')).toBeUndefined();
    expect(stats.recentSubstitutions[0]).toMatchObject({
      plannedExercise: 'Remo en polea',
      performedExercise: 'Remo T con pecho apoyado',
      muscleGroup: 'espalda',
    });
  });
});

describe('Emergency Mode & Progressive Motivation Engine', () => {
  const mkMonthlyTask = (id: string, title: string, extra: Partial<TaskItem> = {}): TaskItem => ({
    id,
    user_id: 'u1',
    type: 'task',
    title,
    categoryId: 'limpieza',
    cycle_id: 'cycle_month',
    status: 'pending',
    order: 0,
    created_at: '2026-12-01T09:00:00.000Z',
    updated_at: '2026-12-01T09:00:00.000Z',
    version: 1,
    ...extra,
  });

  const sampleMonthly: TaskItem[] = [
    mkMonthlyTask('m1', 'Poner la lavadora de edredones', { order: 0 }),
    mkMonthlyTask('m2', 'Cambiar las sábanas de todas las camas', { order: 1 }),
    mkMonthlyTask('m3', 'Desinfectar baño a fondo', { order: 2 }),
    mkMonthlyTask('m4', 'Limpiar nevera y repasar cocina', { order: 3 }),
    mkMonthlyTask('m5', 'Vaciar y limpiar filtros del extractor', { order: 4 }),
    mkMonthlyTask('m6', 'Limpiar cristales del balcón', { order: 5 }),
    mkMonthlyTask('m7', 'Ordenar altillos de armarios', { order: 6 }),
    mkMonthlyTask('m8', 'Limpiar rodapiés y puertas', { order: 7 }),
  ];

  it('triggers stage 3 pop-up with empathetic copy when 1 day remains in the month and filters to 4 essentials', () => {
    const dec30 = new Date(2026, 11, 30, 11, 0, 0);
    const evalRes = evaluateEmergencyMotivation({
      listId: 'limpieza',
      listName: 'Limpieza',
      tasks: sampleMonthly,
      now: dec30,
      promptState: { monthKey: getMonthKey(dec30), dismissedStage: 0 },
      emergencyActive: false,
    });

    expect(evalRes.daysLeftInMonth).toBe(1);
    expect(evalRes.stage).toBe(3);
    expect(evalRes.shouldShowPopup).toBe(true);
    expect(evalRes.message).toMatch(/No te apetece/i);
    expect(evalRes.message).toMatch(/queda un d[ií]a/i);
    expect(evalRes.essentialTasks).toHaveLength(4);
    expect(evalRes.essentialTasks.some((t) => /lavadora/i.test(t.title))).toBe(true);
    expect(evalRes.essentialTasks.some((t) => /s[aá]banas/i.test(t.title))).toBe(true);
  });

  it('moves to stage 5 ("¡Mes salvado!") once all essential tasks are completed and respects custom isEssential marks', () => {
    const dec30 = new Date(2026, 11, 30, 11, 0, 0);
    const customMarked = sampleMonthly.map((t) => ({
      ...t,
      isEssential: t.id === 'm1' || t.id === 'm2',
      completionHistory: t.id === 'm1' || t.id === 'm2' ? [dec30.getTime()] : [],
    }));

    expect(getEssentialTasksForList(customMarked).map((t) => t.id)).toEqual(['m1', 'm2']);

    const evalSaved = evaluateEmergencyMotivation({
      listId: 'limpieza',
      listName: 'Limpieza',
      tasks: customMarked,
      now: dec30,
      emergencyActive: true,
    });
    expect(evalSaved.stage).toBe(5);
    expect(evalSaved.title).toMatch(/Mes salvado/i);
  });

  it('«Lo hice, pero no lo apunté» calla el aviso ese mes y no cuenta los días anteriores', () => {
    const dec30 = new Date(2026, 11, 30, 10, 0, 0);
    const monthly = [
      { id: 'm1', title: 'Poner la lavadora', categoryId: 'limpieza', cycle_id: 'cycle_month', status: 'pending', created_at: '2026-09-01T00:00:00.000Z', completionHistory: [new Date(2026, 9, 1).getTime()] },
    ] as unknown as TaskItem[];
    const lists = [{ id: 'limpieza', name: 'Limpieza', color: '#0a84ff', untrackedUntil: new Date(2026, 11, 20).getTime() }];
    const skipped = evaluateEmergencyMotivation({ listId: 'limpieza', listName: 'Limpieza', tasks: monthly, lists, now: dec30, emergencyActive: false });
    expect(skipped.stage).toBe(0);
    expect(skipped.shouldShowPopup).toBe(false);
    expect(skipped.daysSinceLastActivity).toBe(10);

    // Al mes siguiente vuelve a avisar con normalidad si sigue sin hacerse.
    const jan30 = new Date(2027, 0, 30, 10, 0, 0);
    const next = evaluateEmergencyMotivation({ listId: 'limpieza', listName: 'Limpieza', tasks: monthly, lists, now: jan30, emergencyActive: false });
    expect(next.stage).toBeGreaterThan(0);
  });
});
