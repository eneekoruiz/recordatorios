import { describe, it, expect, beforeEach } from 'vitest';
import { useAppStore } from '../../src/store/useAppStore';

describe('addTask: duplicados nunca en silencio', () => {
  beforeEach(() => {
    useAppStore.setState({ tasks: {}, lists: [] } as never);
  });

  it('la primera entra y devuelve true', () => {
    const added = useAppStore.getState().addTask({ id: 't1', title: 'Portfolio Nayla', categoryId: 'que_he_hecho' });
    expect(added).toBe(true);
    expect(Object.keys(useAppStore.getState().tasks)).toHaveLength(1);
  });

  it('duplicada sin permiso: no entra y devuelve false para poder avisar', () => {
    useAppStore.getState().addTask({ id: 't1', title: 'Portfolio Nayla', categoryId: 'que_he_hecho' });
    const added = useAppStore.getState().addTask({ id: 't2', title: 'Portfolio Nayla', categoryId: 'que_he_hecho' });
    expect(added).toBe(false);
    expect(Object.keys(useAppStore.getState().tasks)).toHaveLength(1);
  });

  it('creación manual explícita (allowDuplicate): entra aunque se repita el título', () => {
    useAppStore.getState().addTask(
      { id: 't1', title: 'Pasar el vídeo a texto que merece la pena', categoryId: 'saber', description: 'https://ejemplo.test/1' },
      { allowDuplicate: true },
    );
    const added = useAppStore.getState().addTask(
      { id: 't2', title: 'Pasar el vídeo a texto que merece la pena', categoryId: 'saber', description: 'https://ejemplo.test/2' },
      { allowDuplicate: true },
    );
    expect(added).toBe(true);
    expect(Object.keys(useAppStore.getState().tasks)).toHaveLength(2);
  });

  it('addList normaliza espacios de no separación en el nombre', () => {
    useAppStore.getState().addList({ id: 'suenos', name: 'Lista\u00a0de\u00a0Sueños' } as never);
    const list = useAppStore.getState().lists.find((l) => l.id === 'suenos');
    expect(list?.name).toBe('Lista de Sueños');
  });
});
