import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { calculateWeeklyActivityDays } from '../../src/utils/routineWeeklyCompletions';
import type { TaskItem } from '../../src/models/Task';

describe('calculateWeeklyActivityDays', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    // Jueves 15 de Octubre 2026 a las 12:00 (Lunes de esa semana fue 12 de Octubre)
    vi.setSystemTime(new Date(2026, 9, 15, 12));
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('devuelve 0 días si no hay tareas o no tienen historial', () => {
    const summary = calculateWeeklyActivityDays([]);
    expect(summary.daysActiveThisWeek).toBe(0);
    expect(summary.totalCompletionsThisWeek).toBe(0);
    expect(summary.badgeLabel).toBe('');
  });

  it('cuenta correctamente días distintos completados dentro de la semana actual', () => {
    // Lunes 12 Octubre
    const monday = new Date(2026, 9, 12, 10).getTime();
    // Miércoles 14 Octubre (dos completados distintos el mismo día)
    const wednesday1 = new Date(2026, 9, 14, 9).getTime();
    const wednesday2 = new Date(2026, 9, 14, 18).getTime();
    // Jueves 15 Octubre
    const thursday = new Date(2026, 9, 15, 8).getTime();
    // Semana pasada (Domingo 11 Octubre) - no debe contar
    const lastSunday = new Date(2026, 9, 11, 20).getTime();

    const tasks: TaskItem[] = [
      {
        id: 't1',
        title: 'Barrer cocina',
        cycle_id: 'cycle_day',
        status: 'pending',
        created_at: new Date(2026, 8, 1).toISOString(),
        updated_at: new Date(2026, 8, 1).toISOString(),
        completionHistory: [monday, wednesday1, lastSunday],
      },
      {
        id: 't2',
        title: 'Fregar baño',
        cycle_id: 'cycle_day',
        status: 'completed',
        completed_at: thursday,
        created_at: new Date(2026, 8, 1).toISOString(),
        updated_at: new Date(2026, 8, 1).toISOString(),
        completionHistory: [wednesday2],
      },
    ];

    const summary = calculateWeeklyActivityDays(tasks, new Date(2026, 9, 15, 12));
    // Días activos: lunes, miércoles, jueves = 3 días
    expect(summary.daysActiveThisWeek).toBe(3);
    // Total completados esta semana: monday, wednesday1, wednesday2, thursday = 4
    expect(summary.totalCompletionsThisWeek).toBe(4);
    expect(summary.badgeLabel).toBe('3/7d');
  });

  it('ignora tareas eliminadas (deleted_at)', () => {
    const monday = new Date(2026, 9, 12, 10).getTime();
    const tasks: TaskItem[] = [
      {
        id: 't-deleted',
        title: 'Tarea borrada',
        cycle_id: 'cycle_day',
        status: 'completed',
        completed_at: monday,
        deleted_at: new Date().toISOString(),
        created_at: new Date(2026, 8, 1).toISOString(),
        updated_at: new Date(2026, 8, 1).toISOString(),
      },
    ];

    const summary = calculateWeeklyActivityDays(tasks, new Date(2026, 9, 15, 12));
    expect(summary.daysActiveThisWeek).toBe(0);
    expect(summary.badgeLabel).toBe('');
  });

  it('calcula estado de limpieza ("Limpio hoy", "Limpio ayer", "Limpio hace X d") cuando se indica kind: "cleaning"', () => {
    // Jueves 15 de Octubre 2026 a las 12:00
    const today = new Date(2026, 9, 15, 12);
    const todayMorning = new Date(2026, 9, 15, 8).getTime();
    const yesterday = new Date(2026, 9, 14, 18).getTime();
    const threeDaysAgo = new Date(2026, 9, 12, 10).getTime();

    const tasksToday: TaskItem[] = [
      {
        id: 't-clean-today',
        title: 'Fregar suelo cocina',
        status: 'completed',
        completed_at: todayMorning,
        created_at: new Date(2026, 8, 1).toISOString(),
        updated_at: new Date(2026, 8, 1).toISOString(),
      },
    ];

    const summaryToday = calculateWeeklyActivityDays(tasksToday, { referenceDate: today, kind: 'cleaning' });
    expect(summaryToday.daysActiveThisWeek).toBe(1);
    expect(summaryToday.daysSinceLastCompletion).toBe(0);
    expect(summaryToday.cleanlinessLabel).toBe('Limpio hoy');
    expect(summaryToday.badgeLabel).toBe('1/7d · Limpio hoy');

    const tasksYesterday: TaskItem[] = [
      {
        id: 't-clean-yesterday',
        title: 'Desinfectar baño',
        status: 'completed',
        completed_at: yesterday,
        created_at: new Date(2026, 8, 1).toISOString(),
        updated_at: new Date(2026, 8, 1).toISOString(),
      },
    ];

    const summaryYesterday = calculateWeeklyActivityDays(tasksYesterday, { referenceDate: today, kind: 'cleaning' });
    expect(summaryYesterday.daysActiveThisWeek).toBe(1);
    expect(summaryYesterday.daysSinceLastCompletion).toBe(1);
    expect(summaryYesterday.cleanlinessLabel).toBe('Limpio ayer');
    expect(summaryYesterday.badgeLabel).toBe('1/7d · Limpio ayer');

    // Tarea hecha hace 3 días en una semana donde aún no se ha hecho nada
    const tasksThreeDays: TaskItem[] = [
      {
        id: 't-clean-old',
        title: 'Limpiar cristales',
        status: 'completed',
        completed_at: threeDaysAgo,
        created_at: new Date(2026, 8, 1).toISOString(),
        updated_at: new Date(2026, 8, 1).toISOString(),
      },
    ];

    // Simulamos que hoy es domingo 18 (6 días después del lunes 12)
    const sunday = new Date(2026, 9, 18, 12);
    const summaryThreeDays = calculateWeeklyActivityDays(tasksThreeDays, { referenceDate: sunday, kind: 'cleaning' });
    expect(summaryThreeDays.daysSinceLastCompletion).toBe(6);
    expect(summaryThreeDays.cleanlinessLabel).toBe('Limpio hace 6 d');
    expect(summaryThreeDays.badgeLabel).toBe('1/7d · Limpio hace 6 d');
  });

  it('no dice «Limpio hace N d» si lo último apuntado es de antes de «no lo apunté»', () => {
    const ref = new Date(2026, 11, 21, 12);
    const task = { id: 'x', title: 'Fregar', status: 'pending', created_at: '2026-01-01', completionHistory: [new Date(2026, 9, 1).getTime()] } as any;
    expect(calculateWeeklyActivityDays(task, { referenceDate: ref, kind: 'cleaning' }).cleanlinessLabel).toMatch(/hace \d+ d/);
    const skipped = calculateWeeklyActivityDays(task, { referenceDate: ref, kind: 'cleaning', untrackedUntil: new Date(2026, 11, 20).getTime() });
    expect(skipped.cleanlinessLabel).toBeUndefined();
    expect(skipped.badgeLabel).toBe('');
  });
});
