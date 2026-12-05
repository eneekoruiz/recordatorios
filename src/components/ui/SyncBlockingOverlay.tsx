import { useState, useSyncExternalStore } from 'react';
import { AlertTriangle, RotateCcw, RefreshCw, Download } from 'lucide-react';
import { useAppStore } from '../../store/useAppStore';
import { syncManager, isOfflineToken } from '../../sync/syncManager';
import {
  clearPersistenceRecovery,
  getPersistenceFailure,
  readPersistenceRecoveryBackup,
  restoreQuarantinedRecords,
  subscribePersistenceFailure,
} from '../../utils/idbStorage';
import type { TaskItem } from '../../models/Task';

/**
 * Pantalla bloqueante de seguridad ante fallos críticos de sincronización o lectura local.
 * Impide operar con listas medio perdidas y obliga a recargar/reintentar antes de continuar.
 */
export function SyncBlockingOverlay() {
  const token = useAppStore((s) => s.token);
  const userId = useAppStore((s) => s.userId);
  const syncFatalError = useAppStore((s) => s.syncFatalError);
  const persistenceRecovery = useAppStore((s) => s.persistenceRecovery);
  const persistenceFailure = useSyncExternalStore(
    subscribePersistenceFailure,
    getPersistenceFailure,
    () => null
  );

  const [busy, setBusy] = useState(false);

  const hasReadFailure = persistenceFailure?.operation === 'read';
  const hasQuarantine = Boolean(persistenceRecovery && persistenceRecovery.quarantined > 0);
  const isBlocked = Boolean(syncFatalError || hasReadFailure || hasQuarantine);

  if (!isBlocked) return null;

  const handleRetrySync = async () => {
    setBusy(true);
    try {
      if (hasReadFailure) {
        await useAppStore.persist.rehydrate();
      }
      if (token && !isOfflineToken(token)) {
        try {
          const tokenKey = `sync_token_${userId || token.slice(-16)}`;
          localStorage.removeItem(tokenKey);
        } catch {
          // ignore
        }
        await syncManager.syncNow(true);
      }
    } finally {
      setBusy(false);
    }
  };

  const handleRestoreQuarantine = async () => {
    if (!persistenceRecovery) return;
    setBusy(true);
    try {
      const restoredState = await restoreQuarantinedRecords(persistenceRecovery.backupKey);
      if (restoredState) {
        useAppStore.setState((prev) => ({
          ...prev,
          tasks: {
            ...prev.tasks,
            ...((restoredState.tasks as Record<string, TaskItem>) || {}),
          },
          persistenceRecovery: null,
        }));
      } else {
        clearPersistenceRecovery();
        useAppStore.setState({ persistenceRecovery: null });
      }
    } finally {
      setBusy(false);
    }
  };

  const isSuddenDrop = syncFatalError?.kind === 'sudden_data_drop';

  const handleDownloadLocalSnapshot = () => {
    const s = useAppStore.getState();
    const payload = {
      exportedAt: new Date().toISOString(),
      userId: s.userId,
      lists: s.lists,
      cycles: s.cycles,
      listSections: s.listSections,
      tasks: s.tasks,
      customExercises: s.customExercises,
    };
    const url = URL.createObjectURL(new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' }));
    const link = document.createElement('a');
    link.href = url;
    link.download = `recordatorios-copia-local-${new Date().toISOString().replace(/[:.]/g, '-')}.json`;
    link.click();
    URL.revokeObjectURL(url);
  };

  const handleAcceptServerSnapshot = async () => {
    setBusy(true);
    try {
      await syncManager.acceptServerSnapshot();
    } finally {
      setBusy(false);
    }
  };

  const handleDownloadBackup = async () => {
    if (!persistenceRecovery) return;
    const raw = await readPersistenceRecoveryBackup(persistenceRecovery.backupKey);
    if (!raw) return;
    const url = URL.createObjectURL(new Blob([raw], { type: 'application/json' }));
    const link = document.createElement('a');
    link.href = url;
    link.download = `recordatorios-respaldo-${new Date().toISOString().replace(/[:.]/g, '-')}.json`;
    link.click();
    URL.revokeObjectURL(url);
  };

  const title = hasReadFailure
    ? 'No se pudo leer tu almacenamiento local'
    : hasQuarantine
      ? 'Se detectaron registros dañados en este dispositivo'
      : 'Ha habido un problema al cargar tus recordatorios';

  const description = hasReadFailure
    ? 'La base de datos local no respondió a tiempo. Hemos detenido la carga para no sobrescribir tus listas ni recordatorios.'
    : hasQuarantine
      ? `${persistenceRecovery?.reason || 'Algunos registros no superaron la comprobación de integridad.'} Registros apartados: ${persistenceRecovery?.quarantined ?? 0}.`
      : syncFatalError?.message || 'No se pudieron recuperar todas tus listas y recordatorios desde el servidor. Recarga para volver a intentarlo sin perder información.';

  return (
    <div
      role="alertdialog"
      aria-modal="true"
      aria-labelledby="sync-blocking-title"
      aria-describedby="sync-blocking-desc"
      data-testid="sync-blocking-overlay"
      className="sync-blocking-overlay"
    >
      <div className="sync-blocking-card">
        <div className="apple-sheet-badge-icon apple-sheet-badge-icon--danger apple-sheet-badge-icon--lg" aria-hidden="true">
          <AlertTriangle size={24} />
        </div>

        <h2 id="sync-blocking-title" className="apple-sheet-title" style={{ fontSize: '1.2rem' }}>
          {title}
        </h2>

        <p id="sync-blocking-desc" style={{ margin: 0, fontSize: '0.94rem', lineHeight: 1.5, color: 'var(--text-secondary)' }}>
          {description}
        </p>

        {syncFatalError?.detail && (
          <p className="sync-blocking-detail">
            {syncFatalError.detail}
          </p>
        )}

        <div style={{ display: 'flex', flexDirection: 'column', gap: 10, marginTop: 4 }}>
          {hasQuarantine ? (
            <>
              <button
                type="button"
                data-testid="sync-restore-btn"
                onClick={() => void handleRestoreQuarantine()}
                disabled={busy}
                className="apple-btn apple-btn--primary apple-btn--full"
              >
                <RotateCcw size={17} />
                {busy ? 'Restaurando…' : 'Restaurar registros y continuar'}
              </button>
              <button
                type="button"
                onClick={() => void handleDownloadBackup()}
                className="apple-btn apple-btn--secondary apple-btn--full"
              >
                <Download size={16} />
                Descargar copia original
              </button>
            </>
          ) : (
            <>
              <button
                type="button"
                data-testid="sync-reload-btn"
                onClick={() => void handleRetrySync()}
                disabled={busy}
                className="apple-btn apple-btn--primary apple-btn--full"
              >
                <RefreshCw size={17} />
                {busy ? 'Recargando datos…' : 'Recargar datos ahora'}
              </button>
              {isSuddenDrop && (
                <>
                  <button
                    type="button"
                    data-testid="sync-download-local-btn"
                    onClick={handleDownloadLocalSnapshot}
                    className="apple-btn apple-btn--secondary apple-btn--full"
                  >
                    <Download size={16} />
                    Descargar copia local (JSON)
                  </button>
                  <button
                    type="button"
                    data-testid="sync-accept-server-btn"
                    onClick={() => void handleAcceptServerSnapshot()}
                    disabled={busy}
                    className="apple-btn apple-btn--danger-outline apple-btn--full"
                  >
                    Aceptar versión del servidor
                  </button>
                </>
              )}
              <button
                type="button"
                data-testid="sync-hard-reload-btn"
                onClick={() => window.location.reload()}
                className="apple-btn apple-btn--secondary apple-btn--full"
              >
                Reiniciar aplicación
              </button>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
