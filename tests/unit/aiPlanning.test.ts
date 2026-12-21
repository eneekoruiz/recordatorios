import { describe, it, expect } from 'vitest';
import { AIService } from '../../src/services/AIService';
import { asksWhereToStart, asksForToday, isPlainQuestion, collectToday, answerToday, pickStarters } from '../../src/services/aiPlanning';
import type { CustomList, TaskItem } from '../../src/models/Task';
import { isConversationalRequest } from '../../src/utils/aiQuickAdd';

// Conversación real: «¿Por cuál empiezo?» → «¿Apunto “por cuál empiezo” en la bandeja?», y
// «¿qué tengo hoy?» → 88 viñetas seguidas sin separar por listas.
const lists = [
  { id: 'limpieza', name: 'Limpieza', color: '#34c759' },
  { id: 'trabajo', name: 'Trabajo', color: '#0a84ff' },
] as CustomList[];
const yesterday = new Date(Date.now() - 2 * 86_400_000).toISOString();
const today = new Date().toISOString();
const tasks = [
  { id: 'a', title: 'Fregar los platos', categoryId: 'limpieza', cycle_id: 'cycle_day', duration: 10, status: 'pending', created_at: '2026-01-01' },
  { id: 'b', title: 'Barrer la cocina', categoryId: 'limpieza', cycle_id: 'cycle_day', duration: 5, status: 'pending', created_at: '2026-01-01' },
  { id: 'c', title: 'Enviar factura', categoryId: 'trabajo', dueDate: yesterday, duration: 15, status: 'pending', created_at: '2026-01-01' },
  { id: 'd', title: 'Preparar la reunión', categoryId: 'trabajo', dueDate: today, priority: 'high', duration: 45, status: 'pending', created_at: '2026-01-01' },
  { id: 'e', title: 'Algo sin fecha', categoryId: 'trabajo', status: 'pending', created_at: '2026-01-01' },
] as TaskItem[];

describe('asistente: preguntas sobre qué hacer', () => {
  it('reconoce las preguntas', () => {
    for (const q of ['¿Por cuál empiezo?', 'por donde empiezo', '¿Qué hago ahora?', '¿qué me toca?', '¿Qué priorizo?']) expect(asksWhereToStart(q)).toBe(true);
    for (const q of ['¿Qué tengo hoy?', 'qué me queda para hoy', '¿cuántas tareas tengo pendientes?']) expect(asksForToday(q)).toBe(true);
    expect(asksWhereToStart('Recuérdame empezar el informe')).toBe(false);
    expect(isPlainQuestion('¿Cuándo abre el ayuntamiento?')).toBe(true);
    expect(isPlainQuestion('Apunta comprar pan')).toBe(false);
    // Dictado sin signos: la barra de inicio lo manda al chat, no lo apunta.
    expect(isConversationalRequest('por cuál empiezo')).toBe(true);
    expect(isConversationalRequest('comprar pan')).toBe(false);
  });

  it('lo de hoy: lo diario, lo que vence hoy o antes; nada sin fecha', () => {
    const items = collectToday(tasks, lists, [], []);
    expect(items.map(i => i.task.id).sort()).toEqual(['a', 'b', 'c', 'd']);
    expect(items.find(i => i.task.id === 'c')?.overdue).toBe(true);
  });

  it('«¿por cuál empiezo?» recomienda, no apunta', async () => {
    const batch = await AIService.processPrompt('¿Por cuál empiezo?', lists, [], tasks);
    expect(batch.tasks).toEqual([]);
    expect(batch.reply).toMatch(/^Yo empezaría así/);
    expect(batch.reply).toMatch(/Enviar factura.*lleva días esperando/);
    expect(batch.reply).toMatch(/Preparar la reunión.*urgente/);
    const starters = pickStarters(collectToday(tasks, lists, [], []));
    expect(starters).toHaveLength(3);
  });

  it('«¿qué tengo hoy?» agrupa por lista', async () => {
    const batch = await AIService.processPrompt('¿Qué tengo hoy?', lists, [], tasks);
    expect(batch.tasks).toEqual([]);
    expect(batch.reply).toMatch(/Hoy te quedan \*\*4\*\*/);
    expect(batch.reply).toMatch(/\*\*Limpieza\*\* · 2/);
    expect(batch.reply).toMatch(/\*\*Trabajo\*\* · 2/);
    expect(answerToday([]).reply).toMatch(/todo hecho/);
  });

  it('una pregunta que no sabe contestar no acaba apuntada', async () => {
    const batch = await AIService.processPrompt('¿Cuándo abre el ayuntamiento?', lists, [], tasks);
    expect(batch.tasks).toEqual([]);
  });
});
