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
      style={{
        position: 'fixed',
        inset: 0,
        zIndex: 2147483500,
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        padding: 20,
        background: 'var(--bg-grouped, #f2f2f7)',
        color: 'var(--text-primary, #1c1c1e)',
        boxSizing: 'border-box',
      }}
    >
      <div
        style={{
          width: '100%',
          maxWidth: 460,
          borderRadius: 24,
          padding: 28,
          background: 'var(--bg-grouped-card, var(--bg-elevated, #ffffff))',
          border: '1px solid var(--border-subtle, rgba(60, 60, 67, 0.16))',
          boxShadow: '0 24px 60px rgba(0, 0, 0, 0.22)',
          display: 'flex',
          flexDirection: 'column',
          gap: 16,
          boxSizing: 'border-box',
        }}
      >
        <div
          style={{
            width: 48,
            height: 48,
            borderRadius: 14,
            background: 'rgba(255, 59, 48, 0.14)',
            color: 'var(--accent-red, #ff3b30)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
          }}
        >
          <AlertTriangle size={26} />
        </div>

        <h2
          id="sync-blocking-title"
          style={{
            margin: 0,
            fontSize: '1.25rem',
            fontWeight: 700,
            lineHeight: 1.25,
            color: 'var(--text-primary, #1c1c1e)',
          }}
        >
          {title}
        </h2>

        <p
          id="sync-blocking-desc"
          style={{
            margin: 0,
            fontSize: '0.95rem',
            lineHeight: 1.5,
            color: 'var(--text-secondary, #5e5e64)',
          }}
        >
          {description}
        </p>

        {syncFatalError?.detail && (
          <p
            style={{
              margin: 0,
              fontSize: '0.82rem',
              lineHeight: 1.4,
              padding: '8px 12px',
              borderRadius: 10,
              background: 'var(--bg-hover, rgba(120, 120, 128, 0.1))',
              color: 'var(--text-tertiary, #6e6e74)',
              wordBreak: 'break-word',
            }}
          >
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
                style={{
                  minHeight: 46,
                  borderRadius: 14,
                  border: 'none',
                  background: 'var(--accent-primary, #007aff)',
                  color: '#ffffff',
                  fontSize: '0.95rem',
                  fontWeight: 600,
                  cursor: busy ? 'wait' : 'pointer',
                  display: 'inline-flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: 8,
                }}
              >
                <RotateCcw size={17} />
                {busy ? 'Restaurando…' : 'Restaurar registros y continuar'}
              </button>
              <button
                type="button"
                onClick={() => void handleDownloadBackup()}
                style={{
                  minHeight: 44,
                  borderRadius: 14,
                  border: '1px solid var(--border-subtle, rgba(60, 60, 67, 0.16))',
                  background: 'transparent',
                  color: 'var(--text-primary, #1c1c1e)',
                  fontSize: '0.9rem',
                  fontWeight: 600,
                  cursor: 'pointer',
                  display: 'inline-flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: 8,
                }}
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
                style={{
                  minHeight: 46,
                  borderRadius: 14,
                  border: 'none',
                  background: 'var(--accent-primary, #007aff)',
                  color: '#ffffff',
                  fontSize: '0.95rem',
                  fontWeight: 600,
                  cursor: busy ? 'wait' : 'pointer',
                  display: 'inline-flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: 8,
                }}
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
                    style={{
                      minHeight: 44,
                      borderRadius: 14,
                      border: '1px solid var(--border-subtle, rgba(60, 60, 67, 0.16))',
                      background: 'transparent',
                      color: 'var(--text-primary, #1c1c1e)',
                      fontSize: '0.9rem',
                      fontWeight: 600,
                      cursor: 'pointer',
                      display: 'inline-flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      gap: 8,
                    }}
                  >
                    <Download size={16} />
                    Descargar copia local (JSON)
                  </button>
                  <button
                    type="button"
                    data-testid="sync-accept-server-btn"
                    onClick={() => void handleAcceptServerSnapshot()}
                    disabled={busy}
                    style={{
                      minHeight: 42,
                      borderRadius: 14,
                      border: '1px solid rgba(255, 59, 48, 0.25)',
                      background: 'transparent',
                      color: 'var(--accent-red, #ff3b30)',
                      fontSize: '0.86rem',
                      fontWeight: 600,
                      cursor: busy ? 'wait' : 'pointer',
                    }}
                  >
                    Aceptar versión del servidor
                  </button>
                </>
              )}
              <button
                type="button"
                data-testid="sync-hard-reload-btn"
                onClick={() => window.location.reload()}
                style={{
                  minHeight: 44,
                  borderRadius: 14,
                  border: '1px solid var(--border-subtle, rgba(60, 60, 67, 0.16))',
                  background: 'transparent',
                  color: 'var(--text-primary, #1c1c1e)',
                  fontSize: '0.9rem',
                  fontWeight: 600,
                  cursor: 'pointer',
                }}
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
