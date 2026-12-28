import { describe, it, expect } from 'vitest';
import { buildBatchImport, parseBatchLines, sanitizeProposedBatch } from '../../src/utils/aiBatchImport';
import { buildTasksFromBatch } from '../../src/utils/aiQuickAdd';
import type { CustomList, TaskItem } from '../../src/models/Task';
import type { ProposedBatch } from '../../src/services/AIService';

const lists: CustomList[] = [
  { id: 'inbox', name: 'Bandeja de entrada', color: '#007aff' },
  { id: 'compra', name: 'Compra', color: '#ff9500', listType: 'shopping' },
];

describe('buildBatchImport', () => {
  it('documento adjunto: cada línea es una tarea en la lista destino nueva con su tipo', () => {
    const doc = Array.from({ length: 38 }, (_, i) => `Recuerdo ${i + 1}`).join('\n');
    const batch = buildBatchImport(
      `Importa estas tareas a la lista "Qué he hecho" tipo Bitácora\n\n[Documento adjunto: que-he-hecho.txt]\n${doc}`,
      lists, [],
    );
    expect(batch).not.toBeNull();
    expect(batch!.tasks).toHaveLength(38);
    expect(batch!.importReport).toMatchObject({ sourceLines: 38, proposed: 38, targetListName: 'Qué he hecho', targetListIsNew: true });
    expect(batch!.suggestedList).toMatchObject({ name: 'Qué he hecho', listType: 'que_he_hecho' });
    expect(batch!.reply).toContain('38');
    const { tasks, createList } = buildTasksFromBatch(batch!, lists, { newListId: () => 'list_qhh' });
    expect(createList).toMatchObject({ id: 'list_qhh', listType: 'que_he_hecho' });
    expect(tasks.every(t => t.categoryId === 'list_qhh')).toBe(true);
  });

  it('lista existente: duplicados contra la lista y dentro del lote no se proponen', () => {
    const existing = [{ id: 't1', title: 'Leche', categoryId: 'compra', status: 'pending' } as TaskItem];
    const batch = buildBatchImport(
      'Añade a la lista Compra estas tareas\n\n[Documento adjunto: compra.txt]\nLeche\nPan\nPan\nHuevos — docena',
      lists, existing,
    );
    expect(batch!.tasks.map(t => t.title)).toEqual(['Pan', 'Huevos']);
    expect(batch!.tasks[1].description).toBe('docena');
    expect(batch!.importReport!.duplicates).toEqual(['Leche', 'Pan']);
    expect(batch!.suggestedList).toBeUndefined();
  });

  it('fecha y anualidad en la línea se conservan', () => {
    const parsed = parseBatchLines('Hacer parapente (fecha: 2027-04-01)\nAniversario (cada año el 24 de abril)\n- Con viñeta');
    expect(parsed[0]).toMatchObject({ title: 'Hacer parapente', dueDate: '2027-04-01T12:00:00.000Z' });
    expect(parsed[1].cycle).toBe('cycle_year');
    expect(parsed[1].dueDate).toContain('-04-24');
    expect(parsed[2].title).toBe('Con viñeta');
  });

  it('documento vacío: error visible, ninguna tarea', () => {
    const batch = buildBatchImport('Importa esto a la lista Compra\n\n[Documento adjunto: vacio.txt]\n\n', lists, []);
    expect(batch!.tasks).toHaveLength(0);
    expect(batch!.reply).toContain('no encuentro nada que apuntar');
  });

  it('un mensaje normal no es importación en lote', () => {
    expect(buildBatchImport('Comprar pan mañana', lists, [])).toBeNull();
    expect(buildBatchImport('Resume este documento\n\n[Documento adjunto: x.txt]\nLínea uno\nLínea dos', lists, [])).toBeNull();
  });
});

describe('sanitizeProposedBatch', () => {
  it('éxito fingido del LLM sin tareas se marca como no guardado', () => {
    const batch = sanitizeProposedBatch({ reply: '¡Listo! He importado las 38 tareas.', tasks: [] } as ProposedBatch, lists);
    expect(batch.reply).toMatch(/^No se ha guardado nada/);
    expect(batch.reply).not.toContain('He importado');
  });

  it('fuera vacías, duplicadas y listas inventadas, con aviso', () => {
    const batch = sanitizeProposedBatch({
      reply: 'Propongo esto',
      tasks: [
        { id: '1', title: 'Pan', listId: 'compra', selected: true },
        { id: '2', title: 'Pan', listId: 'compra', selected: true },
        { id: '3', title: '  ', selected: true },
        { id: '4', title: 'Vino', listId: 'lista_inventada', selected: true },
      ],
    } as ProposedBatch, lists);
    expect(batch.tasks.map(t => t.title)).toEqual(['Pan', 'Vino']);
    expect(batch.tasks[1].listId).toBeUndefined();
    expect(batch.reply).toContain('«Pan» venía repetido');
    expect(batch.reply).toContain('«Vino» iba a una lista que no tienes');
  });
});
