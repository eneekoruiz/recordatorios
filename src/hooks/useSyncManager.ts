import { useEffect } from 'react';
import { startJournalSync } from '../sync/journalSync';
import { syncManager } from '../sync/syncManager';

export function useSyncManager(token: string | null) {
  // ── Sync Manager lifecycle and listeners ──────────────────────────
  useEffect(() => {
    if (token) {
      syncManager.start();
      const stopJournalSync = startJournalSync();
      return () => {
        syncManager.stop();
        stopJournalSync();
      };
    }
  }, [token]);
}
