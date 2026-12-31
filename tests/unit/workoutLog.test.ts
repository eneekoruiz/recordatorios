import { describe, it, expect, beforeEach } from 'vitest';
import { useAppStore } from '../../src/store/useAppStore';
import { applyWorkoutToStore } from '../../src/utils/applyWorkoutToStore';
import { exerciseMatchScore, findGymTask, describeSets, DONE_LIST_ID } from '../../src/utils/workoutLog';
import { readWorkout } from '../../src/utils/workoutPhrases';
import type { TaskItem } from '../../src/models/Task';

const now = new Date().toISOString();
const ex = (id: string, title: string, sectionId: string, targetCount = 3): TaskItem => ({
  id, user_id: 'u', type: 'task', title, categoryId: 'gimnasio', sectionId, cycle_id: 'cycle_week',
  targetCount, status: 'pending', order: 0, created_at: now, updated_at: now, version: 1,
} as TaskItem);

describe('workout log from natural language', () => {
  beforeEach(() => {
    useAppStore.setState({
      lists: [{ id: 'gimnasio', name: 'Gimnasio', listType: 'routines', updated_at: now } as any],
      listSections: [
        { id: 'd1', listId: 'gimnasio', name: 'Día 1 · Pierna', order: 0 },
        { id: 'd2', listId: 'gimnasio', name: 'Día 2 · Empuje', order: 1 },
      ],
      cycles: [],
      tasks: {
        sq: ex('sq', 'Sentadilla en multipower', 'd1', 4),
        bp: ex('bp', 'Press horizontal en máquina', 'd2', 3),
        jal: ex('jal', 'Jalón tras nuca', 'd2', 3),
      },
    });
  });

  it('matches what was said to routine exercises across days', () => {
    const { tasks, lists } = useAppStore.getState();
    expect(findGymTask({ exercise: 'press horizontal' }, tasks, lists)?.id).toBe('bp');
    expect(findGymTask({ exercise: 'sentadilla multipower' }, tasks, lists)?.id).toBe('sq');
    expect(findGymTask({ exercise: 'hip thrust' }, tasks, lists)).toBeUndefined();
    expect(exerciseMatchScore('Press horizontal', 'press horizontal')).toBe(1);
  });

  it('logs a mixed session: every set with its weight, partial sets stay partial', () => {
    const res = applyWorkoutToStore({
      entries: [
        { exercise: 'sentadilla en multipower', taskId: 'sq', sets: [{ weightKg: 40 }, { weightKg: 60 }, { weightKg: 65 }] },
        { exercise: 'press horizontal', sets: [{ weightKg: 40 }, { weightKg: 45 }, { weightKg: 50 }] },
      ],
    });
    expect(res.map(r => r.taskId)).toEqual(['sq', 'bp']);
    const { tasks } = useAppStore.getState();
    expect(tasks.sq.weightLogs?.map(l => [l.set, l.weightKg])).toEqual([[1, 40], [2, 60], [3, 65]]);
    expect(tasks.sq.currentCount).toBe(3); // 3 of 4 sets
    expect(tasks.bp.weightLogs?.map(l => l.weightKg)).toEqual([40, 45, 50]);
    expect(tasks.bp.completionHistory?.length).toBe(1); // 3 of 3: done this week
  });

  it('an exercise outside every routine goes to «Qué he hecho» with its sets, not into the routine', () => {
    const before = Object.keys(useAppStore.getState().tasks).length;
    const res = applyWorkoutToStore({ entries: [{ exercise: 'hip thrust en máquina', sets: [{ weightKg: 40, reps: 12 }], notes: 'Molestia, solo una serie' }] });
    expect(res[0].created).toBe(true);
    const st = useAppStore.getState();
    const t = st.tasks[res[0].taskId];
    expect(Object.keys(st.tasks).length).toBe(before + 1);
    expect(t.categoryId).toBe(DONE_LIST_ID);
    expect(t.status).toBe('completed');
    expect(t.title).toBe('Gimnasio · Hip thrust en máquina');
    expect(t.weightLogs?.[0]).toMatchObject({ set: 1, weightKg: 40, reps: 12 });
    expect(t.description).toContain('Molestia');
  });

  it('an exercise done without remembered weights is still marked, without inventing kilos', () => {
    applyWorkoutToStore({ entries: [{ exercise: 'jalón tras nuca', sets: [{}, {}, {}] }] });
    const t = useAppStore.getState().tasks.jal;
    expect(t.weightLogs || []).toEqual([]);
    expect(t.completionHistory?.length).toBe(1);
  });

  it('describes sets for the confirmation card', () => {
    expect(describeSets([{ weightKg: 40 }, { weightKg: 45 }, { weightKg: 50 }])).toBe('3 series: 40 · 45 · 50 kg');
    expect(describeSets([{ weightKg: 40, reps: 12 }])).toBe('1 serie: 40 kg × 12 reps');
    expect(describeSets([{ weightKg: 52.5, reps: 10 }, { weightKg: 52.5, reps: 10 }])).toBe('2 × 10 con 52,5 kg');
    expect(describeSets([{ reps: 15 }, { reps: 15 }, { reps: 15 }])).toBe('3 × 15');
  });
});

describe('AI reply → workout log', () => {
  it('sanitizes what the model returns: no negative kilos, strings parsed, empty names dropped', async () => {
    const { sanitizeWorkoutLog } = await import('../../src/services/AIService');
    const log = sanitizeWorkoutLog({ entries: [
      { exercise: ' Press horizontal ', taskId: 'bp', sets: [{ weightKg: '42,5', reps: 10 }, { weightKg: -5 }] },
      { exercise: '', sets: [] },
    ] });
    expect(log?.entries).toHaveLength(1);
    expect(log?.entries[0]).toMatchObject({ exercise: 'Press horizontal', taskId: 'bp', sets: [{ weightKg: 42.5, reps: 10 }, {}] });
    expect(sanitizeWorkoutLog({})).toBeUndefined();
  });

  it('Gemini: the gym routine reaches the prompt and a workoutLog comes back in the batch', async () => {
    const { AIService } = await import('../../src/services/AIService');
    const st = useAppStore.getState();
    useAppStore.setState({ userId: 'u', aiConfig: { provider: 'gemini', apiKey: 'test-key' } } as any);
    const calls: any[] = [];
    const orig = globalThis.fetch;
    globalThis.fetch = (async (_url: string, init: any) => {
      calls.push(JSON.parse(init.body));
      const text = JSON.stringify({ reply: 'Apunto tu entreno.', tasks: [], workoutLog: { entries: [{ exercise: 'Press horizontal', taskId: 'bp', sets: [{ weightKg: 40 }, { weightKg: 45 }, { weightKg: 50 }] }] } });
      return new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text }] } }] }), { status: 200 });
    }) as any;
    try {
      const batch = await AIService.processPrompt('Hoy he hecho press horizontal con 40, 45 y 50', st.lists, [], st.tasks, undefined, st.listSections);
      expect(batch.workoutLog?.entries[0].sets.map(s => s.weightKg)).toEqual([40, 45, 50]);
      const sys = calls[0].systemInstruction.parts[0].text as string;
      expect(sys).toContain('Press horizontal en máquina');
      expect(sys).toContain('PREGUNTA ANTES DE APUNTAR');
    } finally {
      globalThis.fetch = orig;
    }
  });

  it('a very long number does not hang the reader, and several weights are still one per set', () => {
    const start = performance.now();
    readWorkout(`3 series de remo ${'1'.repeat(60)}`);
    readWorkout(`3 series de remo ${'1,'.repeat(200)}`);
    expect(performance.now() - start).toBeLessThan(1000);
    expect(readWorkout('Press banca 3x8 con 60, 65 y 70,5 kg')?.entries[0].sets.map((set) => set.weightKg)).toEqual([60, 65, 70.5]);
  });
});
