import type { TaskItem, CustomCycle } from '../models/Task';
import { TaskRepository } from '../repositories/TaskRepository';
import { parseNaturalLanguage } from './nlp';

export interface ParseResult {
  tasks: TaskItem[];
  cycles: CustomCycle[];
  lists: any[];
  listSections?: any[];
}

export function detectFormatAndParse(input: string, currentStoreData: { cycles: CustomCycle[] }): ParseResult {
  const result: ParseResult = { tasks: [], cycles: [], lists: [] };
  const trimmed = input.trim();

  // 1. JSON (Backup)
  if (trimmed.startsWith('{') && trimmed.endsWith('}')) {
    try {
      const parsed = JSON.parse(trimmed);
      if (parsed.tasks && typeof parsed.tasks === 'object') {
        result.tasks = Array.isArray(parsed.tasks) ? parsed.tasks : Object.values(parsed.tasks);
      }
      if (parsed.cycles) result.cycles = parsed.cycles;
      if (parsed.lists) result.lists = parsed.lists;
      if (parsed.listSections) result.listSections = parsed.listSections;
      return result;
    } catch (e) {
      console.warn('Fallo al parsear JSON:', e);
      throw new Error('El texto parece JSON pero es inválido o está incompleto.');
    }
  }

  // 2. CSV (básico)
  if (trimmed.includes(',') && trimmed.split('\n')[0].toLowerCase().includes('title')) {
    const lines = trimmed.split('\n');
    const headers = lines[0].toLowerCase().split(',');
    const titleIdx = headers.findIndex((h) => h.includes('title'));
    if (titleIdx !== -1) {
      for (let i = 1; i < lines.length; i++) {
        if (!lines[i].trim()) continue;
        const columns = lines[i].split(',');
        const title = columns[titleIdx]?.trim();
        if (title) {
          result.tasks.push(
            TaskRepository.create({
              title,
              type: 'task',
              categoryId: 'inbox',
              cycle_id: undefined,
              alerts: [],
              blockedBy: [],
            })
          );
        }
      }
      return result;
    }
  }

  // 3. Texto Plano (Brain Dump)
  const lines = trimmed.split('\n');
  lines.forEach((line) => {
    const rawLine = line.trim();
    if (!rawLine || rawLine.startsWith('//')) return;

    const parsed = parseNaturalLanguage(rawLine);
    let cycle_id = parsed.suggestedCycleId;

    // Si hay #Ciclo personalizado que no está en los 4 ciclos base, resolver o crear
    const cycleTagMatch = rawLine.match(/#([a-zA-Z0-9_áéíóúñÁÉÍÓÚÑ-]+)/);
    if (cycleTagMatch && !cycle_id) {
      const rawCycle = cycleTagMatch[1];
      const existing = [...currentStoreData.cycles, ...result.cycles].find(
        (c) => !c.deleted_at && c.name.toLowerCase() === rawCycle.toLowerCase()
      );
      if (existing) {
        cycle_id = existing.id;
      } else {
        const newCycleId = `cycle_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
        result.cycles.push({
          id: newCycleId,
          name: rawCycle,
          daysValue: 14,
          isPinned: true,
          icon: 'sparkles',
        });
        cycle_id = newCycleId;
      }
    }

    const alerts = parsed.times.map((t, idx) => ({
      id: `alert_${Date.now()}_${idx}_${t}`,
      type: 'at_time' as const,
      time: t,
    }));

    const title = parsed.cleanTitle || rawLine;
    if (title) {
      result.tasks.push(
        TaskRepository.create({
          title,
          type: 'task',
          categoryId: parsed.suggestedCategory || 'inbox',
          cycle_id,
          dueDate: parsed.suggestedDueDate?.toISOString(),
          priority: parsed.suggestedPriority || 'none',
          alerts,
          blockedBy: [],
        })
      );
    }
  });

  return result;
}
