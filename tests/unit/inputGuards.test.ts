import { describe, it, expect } from 'vitest';
import {
  normalizeDisplayName,
  parseDateInputValue,
  validDateOrNull,
  dateInputValue,
  shouldIgnoreGlobalShortcut,
} from '../../src/utils/inputGuards';
import { deduplicateTaskList } from '../../src/utils/taskDeduplication';
import type { TaskItem } from '../../src/models/Task';

describe('normalizeDisplayName (espacios de no separación en listas)', () => {
  it('convierte NBSP en espacio normal', () => {
    expect(normalizeDisplayName('Lista\u00a0de\u00a0Sueños')).toBe('Lista de Sueños');
    expect(normalizeDisplayName('Qué\u00a0he\u00a0hecho')).toBe('Qué he hecho');
  });

  it('colapsa espacios repetidos y recorta extremos', () => {
    expect(normalizeDisplayName('  Contador\u2003 de\u202fdías  ')).toBe('Contador de días');
  });

  it('maneja nulos y vacíos', () => {
    expect(normalizeDisplayName(null)).toBe('');
    expect(normalizeDisplayName(undefined)).toBe('');
    expect(normalizeDisplayName('\u00a0')).toBe('');
  });
});

describe('parseDateInputValue (teclear el mes «04» no tumba la app)', () => {
  it('valor vacío o parcial al teclear devuelve null, nunca Invalid Date', () => {
    expect(parseDateInputValue('')).toBeNull();
    expect(parseDateInputValue(null)).toBeNull();
    expect(parseDateInputValue('2027-0')).toBeNull();
    expect(parseDateInputValue('2027-04')).toBeNull();
  });

  it('fecha completa válida se parsea en local', () => {
    const d = parseDateInputValue('2027-04-01');
    expect(d).not.toBeNull();
    expect(d!.getFullYear()).toBe(2027);
    expect(d!.getMonth()).toBe(3);
    expect(d!.getDate()).toBe(1);
  });

  it('rechaza desbordes que JS corregiría en silencio', () => {
    expect(parseDateInputValue('2027-02-31')).toBeNull();
    expect(parseDateInputValue('2027-13-01')).toBeNull();
  });

  it('validDateOrNull y dateInputValue nunca explotan con Invalid Date', () => {
    expect(validDateOrNull(new Date(''))).toBeNull();
    expect(dateInputValue(new Date(''))).toBe('');
    expect(dateInputValue(new Date(2027, 3, 24))).toBe('2027-04-24');
  });
});

describe('shouldIgnoreGlobalShortcut (atajos no se comen las notas)', () => {
  const body = { tagName: 'BODY', getAttribute: () => null, closest: () => null };
  const noDialog = { activeElement: body, querySelector: () => null };

  it('escribiendo en un textarea, «/» y «:» son texto', () => {
    const textarea = { tagName: 'TEXTAREA', getAttribute: () => null, closest: () => null };
    expect(shouldIgnoreGlobalShortcut({ target: textarea }, noDialog)).toBe(true);
  });

  it('contenteditable sin valor «true» también cuenta como editable', () => {
    const div = { tagName: 'DIV', isContentEditable: true, getAttribute: () => '', closest: () => null };
    expect(shouldIgnoreGlobalShortcut({ target: div }, noDialog)).toBe(true);
  });

  it('con un diálogo abierto (editor de tarea) no hay atajos de una tecla', () => {
    const withDialog = { activeElement: body, querySelector: () => ({}) };
    expect(shouldIgnoreGlobalShortcut({ target: body }, withDialog)).toBe(true);
  });

  it('composición IME se respeta', () => {
    expect(shouldIgnoreGlobalShortcut({ target: body, isComposing: true }, noDialog)).toBe(true);
  });

  it('fuera de campos y sin diálogos, el atajo sigue funcionando', () => {
    expect(shouldIgnoreGlobalShortcut({ target: body }, noDialog)).toBe(false);
  });
});

describe('deduplicateTaskList (duplicadas visibles, clones ocultos)', () => {
  const base = { categoryId: 'saber', status: 'pending' } as Partial<TaskItem>;

  it('mismo título con notas distintas: se ven las dos', () => {
    const tasks = [
      { ...base, id: 'a', title: 'Pasar el vídeo a texto que merece la pena', description: 'https://www.instagram.com/reel/DZIhhXaMDSD/' },
      { ...base, id: 'b', title: 'Pasar el vídeo a texto que merece la pena', description: 'https://www.instagram.com/reels/audio/821351329678144' },
    ] as TaskItem[];
    expect(deduplicateTaskList(tasks)).toHaveLength(2);
  });

  it('clones exactos siguen deduplicándose', () => {
    const tasks = [
      { ...base, id: 'a', title: 'Portfolio Nayla', version: 1 },
      { ...base, id: 'b', title: 'Portfolio Nayla', version: 2 },
    ] as TaskItem[];
    const result = deduplicateTaskList(tasks);
    expect(result).toHaveLength(1);
    expect(result[0].id).toBe('b');
  });
});
