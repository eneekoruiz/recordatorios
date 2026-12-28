import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

const openDBMock = vi.fn();
vi.mock('idb', () => ({ openDB: (...args: unknown[]) => openDBMock(...args) }));

describe('idbStorage: aviso de cambios pendientes', () => {
  beforeEach(() => {
    vi.resetModules();
    openDBMock.mockReset();
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it('una apertura colgada no deja el aviso para siempre: Reintentar reabre y guarda', async () => {
    const put = vi.fn(async () => undefined);
    openDBMock
      .mockImplementationOnce(() => new Promise(() => {})) // apertura colgada
      .mockImplementationOnce(async () => ({ put, delete: vi.fn(async () => undefined) }));

    const { idbStorage, getPersistenceFailure, retryPendingStorageWrites } =
      await import('../../src/utils/idbStorage');

    const writing = idbStorage.setItem('otra-clave', 'valor');
    await vi.advanceTimersByTimeAsync(3500);
    expect(getPersistenceFailure()?.operation).toBe('write');

    // Pasado el plazo de apertura, el drenaje abandona y el aviso sigue (hay pendiente).
    await vi.advanceTimersByTimeAsync(10000);
    await writing;
    expect(getPersistenceFailure()?.pendingWrites).toBe(1);
    expect(put).not.toHaveBeenCalled();

    // Reintentar abre una conexión nueva, guarda lo pendiente y limpia el aviso.
    const retrying = retryPendingStorageWrites();
    await vi.advanceTimersByTimeAsync(0);
    await expect(retrying).resolves.toBe(true);
    expect(openDBMock).toHaveBeenCalledTimes(2);
    expect(put).toHaveBeenCalledWith('keyval', 'valor', 'otra-clave');
    expect(getPersistenceFailure()).toBeNull();
  });

  it('una escritura lenta que termina limpia el aviso sin reintentar', async () => {
    let releasePut: () => void = () => {};
    const put = vi.fn(() => new Promise<void>((resolve) => { releasePut = resolve; }));
    openDBMock.mockImplementation(async () => ({ put, delete: vi.fn(async () => undefined) }));

    const { idbStorage, getPersistenceFailure } = await import('../../src/utils/idbStorage');

    const writing = idbStorage.setItem('otra-clave', 'valor');
    await vi.advanceTimersByTimeAsync(3500);
    expect(getPersistenceFailure()?.operation).toBe('write');

    releasePut();
    await writing;
    expect(getPersistenceFailure()).toBeNull();
  });
});
