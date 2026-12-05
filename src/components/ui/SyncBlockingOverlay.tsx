import { useState } from 'react';
import { AlertTriangle, RefreshCw, Download } from 'lucide-react';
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

  const title = 'Ha habido un problema al cargar tus recordatorios';
  const description =
    syncFatalError.message ||
    'No se pudieron recuperar todas tus listas y recordatorios desde el servidor. Recarga para volver a intentarlo sin perder información.';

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

        {syncFatalError.detail && (
          <p className="sync-blocking-detail">
            {syncFatalError.detail}
          </p>
        )}

        <div style={{ display: 'flex', flexDirection: 'column', gap: 10, marginTop: 4 }}>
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
        </div>
      </div>
    </div>
  );
}
