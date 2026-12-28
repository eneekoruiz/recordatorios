import { useState } from 'react';
import { useAppStore } from '../../store/useAppStore';
import { syncManager, isOfflineToken } from '../../sync/syncManager';

/**
 * Pantalla bloqueante de seguridad ante fallos críticos de sincronización con el servidor.
 * Impide operar con listas medio perdidas y obliga a recargar/reintentar antes de continuar.
 * (Los fallos de lectura local y cuarentena los gestiona PersistenceStatusBanner con role="alert".)
 */
export function SyncBlockingOverlay() {
  const token = useAppStore((s) => s.token);
  const userId = useAppStore((s) => s.userId);
  const syncFatalError = useAppStore((s) => s.syncFatalError);

  const [busy, setBusy] = useState(false);

  if (!syncFatalError) return null;

  const handleRetrySync = async () => {
    setBusy(true);
    try {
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

  const isSuddenDrop = syncFatalError.kind === 'sudden_data_drop';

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

  return (
    <div role="alertdialog" aria-modal="true" aria-labelledby="sync-blocking-title" aria-describedby="sync-blocking-desc" data-testid="sync-blocking-overlay" className="status-screen">
      <h2 id="sync-blocking-title">Ha habido un problema al cargar tus recordatorios</h2>
      <p id="sync-blocking-desc">{syncFatalError.message || 'No se han podido recuperar todas tus listas. Recarga para intentarlo otra vez: no se pierde nada.'}</p>
      {syncFatalError.detail && <p className="status-screen-detail">{syncFatalError.detail}</p>}
      <div className="status-screen-actions">
        <button type="button" className="btn-primary" data-testid="sync-reload-btn" disabled={busy} onClick={() => void handleRetrySync()}>{busy ? 'Recargando…' : 'Recargar mis datos'}</button>
        {isSuddenDrop && (
          <>
            <button type="button" className="btn-quiet" data-testid="sync-download-local-btn" onClick={handleDownloadLocalSnapshot}>Descargar lo que hay en este dispositivo</button>
            <button type="button" className="btn-quiet is-danger" data-testid="sync-accept-server-btn" disabled={busy} onClick={() => void handleAcceptServerSnapshot()}>Quedarme con lo del servidor</button>
          </>
        )}
        <button type="button" className="btn-quiet" data-testid="sync-hard-reload-btn" onClick={() => window.location.reload()}>Reiniciar la aplicación</button>
      </div>
    </div>
  );
}
