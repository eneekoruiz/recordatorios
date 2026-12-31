import { describe, expect, it } from 'vitest';
import type { TaskItem } from '../../src/models/Task';
import { blankForm, clockTimes, formFromTask, taskFromForm, withTitle } from '../../src/utils/taskForm';

const task = (extra: Partial<TaskItem>): TaskItem => ({ id: 't', user_id: 'u', type: 'task', title: 'Pan', status: 'pending', categoryId: 'compras', created_at: '', updated_at: '', version: 1, ...extra });
const type = (...steps: string[]) => steps.reduce(withTitle, blankForm());

describe('hoja de un recordatorio', () => {
  it('«También en mi calendario» se guarda con la fecha y se va con ella', () => {
    const form = { ...blankForm({ focus: 'date' }), title: 'DNI', calendarSync: true };
    const saved = taskFromForm(form);
    expect(saved.calendarSync).toBe(true);
    expect(formFromTask(saved as any).calendarSync).toBe(true);
    expect(taskFromForm({ ...form, dueDate: undefined }).calendarSync).toBeUndefined();
  });

  it('abrir y guardar sin tocar nada conserva todos los datos', () => {
    const full = task({
      description: 'Integral', cycle_id: 'cycle_week', sectionId: 's', priority: 'high', flagged: true, tags: ['casa'], people: ['Ane'], url: 'https://a.eus', blockedBy: ['x'],
      duration: 20, targetCount: 3, currentCount: 2, restDuration: 60, price: 2.5, quantity: 2, brand: 'Eroski', isDetailed: true, timeOfDay: 'morning', alerts: [], autoRollover: undefined,
    });
    const saved = taskFromForm(formFromTask(full), full);
    const { id: _id, user_id: _user, status: _status, created_at: _c, updated_at: _u, version: _v, ...data } = full;
    expect(saved).toMatchObject(data);
  });

  it('mientras se escribe la hora no se acumulan avisos', () => {
    const form = type('Llamar a las 1', 'Llamar a las 18', 'Llamar a las 18:3', 'Llamar a las 18:30');
    expect(clockTimes(form.alerts).map((a) => a.time)).toEqual(['18:30']);
    const saved = taskFromForm(form);
    expect(saved.title).toBe('Llamar');
    expect(new Date(saved.dueDate!).getHours()).toBe(18);
  });

  it('lo que se borra del título se va de su fila, y lo puesto a mano se queda', () => {
    const read = type('Regar las plantas mañana !alta');
    expect(read.dueDate).toBeInstanceOf(Date);
    expect(read.priority).toBe('high');
    const erased = withTitle(read, 'Regar las plantas');
    expect(erased.dueDate).toBeUndefined();
    expect(erased.priority).toBe('none');
    const byHand = withTitle({ ...read, dueDate: new Date(2027, 0, 5, 12) }, 'Regar las plantas');
    expect(byHand.dueDate).toEqual(new Date(2027, 0, 5, 12));
  });

  it('«todos los lunes» también repite', () => {
    expect(taskFromForm(type('Sacar la basura todos los lunes')).cycle_id).toBe('cycle_week');
  });

  it('una fecha con hora y sin aviso pasa a avisar', () => {
    const form = formFromTask(task({ dueDate: new Date(2026, 11, 28, 17, 30).toISOString() }));
    expect(clockTimes(form.alerts).map((a) => a.time)).toEqual(['17:30']);
  });

  it('sin hora, el día se guarda a mediodía', () => {
    const saved = taskFromForm({ ...blankForm({ focus: 'date' }), title: 'pan' });
    expect(new Date(saved.dueDate!).getHours()).toBe(12);
    expect(saved.title).toBe('Pan');
  });
});
