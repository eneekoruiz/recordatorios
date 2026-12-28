// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { 
  setRestCountdownTitle, 
  notifyRestFinished, 
  restoreDocumentTitle 
} from '../../src/utils/timerTitleNotification';
import { SoundService } from '../../src/services/SoundService';

vi.mock('../../src/services/SoundService', () => ({
  SoundService: {
    playRestEnd: vi.fn(),
  }
}));

vi.mock('../../src/services/NotificationService', () => ({
  NotificationService: {
    getInstance: () => ({
      show: vi.fn(),
    })
  }
}));

describe('timerTitleNotification', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    restoreDocumentTitle();
  });

  afterEach(() => {
    restoreDocumentTitle();
  });

  it('updates document title with countdown formatted properly', () => {
    setRestCountdownTitle(90);
    expect(document.title).toBe('1:30 · Descanso');

    setRestCountdownTitle(3725);
    expect(document.title).toBe('1:02:05 · Descanso');
  });

  it('triggers sound and updates title when rest finishes', () => {
    notifyRestFinished('Press banca');
    expect(SoundService.playRestEnd).toHaveBeenCalledTimes(1);
    expect(document.title).toBe('Ahora: Press banca');
  });

  it('restores document title', () => {
    setRestCountdownTitle(30);
    expect(document.title).toContain('0:30');
    restoreDocumentTitle();
    expect(document.title).toBe('Recordatorios');
  });
});
