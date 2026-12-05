import { useCallback, useEffect, useState } from 'react';
import { Cloud, Download, History, Loader2, RotateCcw, ShieldCheck } from 'lucide-react';
import { useAppStore } from '../../store/useAppStore';
import { apiUrl, isOfflineToken, syncManager } from '../../sync/syncManager';
import { confirmDialog, notify } from '../ui/confirmDialog';

interface CloudBackupItem {
  id: string;
  reason: string;
  summary: string | null;
  taskCount: number;
  listCount: number;
  sectionCount: number;
  createdAt: string;
}

const REASON_LABELS: Record<string, string> = {
  daily: 'Automática diaria',
  manual: 'Manual',
  pre_mass_delete: 'Escudo pre-borrado',
  pre_restore: 'Pre-restauración',
  pre_cleanup: 'Pre-limpieza mensual',
};

function formatBackupDate(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return date.toLocaleString('es-ES', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export function CloudBackupsCard() {
  const token = useAppStore((s) => s.token);
  const isCloudAccount = Boolean(token && !isOfflineToken(token));

  const [backups, setBackups] = useState<CloudBackupItem[]>([]);
  const [loading, setLoading] = useState(false);
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const loadBackups = useCallback(async () => {
    if (!token || isOfflineToken(token)) return;
    setLoading(true);
    setError(null);
    try {
      const res = await fetch(apiUrl('/api/backups'), {
        headers: { Authorization: `Bearer ${token}` },
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || 'No se pudieron cargar las copias');
      setBackups(Array.isArray(data.backups) ? data.backups : []);
    } catch (err: any) {
      setError(err?.message || 'Error consultando copias en la nube');
    } finally {
      setLoading(false);
    }
  }, [token]);

  useEffect(() => {
    if (!token || isOfflineToken(token)) return;
    let cancelled = false;
    fetch(apiUrl('/api/backups'), {
      headers: { Authorization: `Bearer ${token}` },
    })
      .then(async (res) => {
        const data = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(data.error || 'No se pudieron cargar las copias');
        if (!cancelled) {
          setBackups(Array.isArray(data.backups) ? data.backups : []);
          setError(null);
        }
      })
      .catch((err: any) => {
        if (!cancelled) setError(err?.message || 'Error consultando copias en la nube');
      });
    return () => {
      cancelled = true;
    };
  }, [token]);

  const handleCreateManual = async () => {
    if (!token || isOfflineToken(token)) return;
    setBusyAction('create');
    setError(null);
    try {
      const res = await fetch(apiUrl('/api/backups'), {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ summary: 'Copia manual desde Datos' }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || 'No se pudo guardar la copia');
      notify('Copia de seguridad guardada en la nube');
      await loadBackups();
    } catch (err: any) {
      setError(err?.message || 'No se pudo guardar la copia');
    } finally {
      setBusyAction(null);
    }
  };

  const handleDownload = async (item: CloudBackupItem) => {
    if (!token || isOfflineToken(token)) return;
    setBusyAction(`dl:${item.id}`);
    setError(null);
    try {
      const res = await fetch(apiUrl(`/api/backups/${encodeURIComponent(item.id)}`), {
        headers: { Authorization: `Bearer ${token}` },
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.snapshot?.payload) throw new Error(data.error || 'No se pudo descargar la copia');
      const blob = new Blob([JSON.stringify(data.snapshot.payload, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `recordatorios-nube-${item.createdAt.slice(0, 10)}.json`;
      a.click();
      URL.revokeObjectURL(url);
    } catch (err: any) {
      setError(err?.message || 'No se pudo descargar la copia');
    } finally {
      setBusyAction(null);
    }
  };

  const handleRestore = async (item: CloudBackupItem) => {
    if (!token || isOfflineToken(token)) return;
    const confirmed = await confirmDialog({
      title: '¿Restaurar recordatorios faltantes?',
      message: `Se recuperarán las tareas y listas que faltan respecto a la copia del ${formatBackupDate(item.createdAt)} (${item.taskCount} tareas). Tus recordatorios actuales no se borrarán y guardaremos una copia de seguridad antes de aplicar nada.`,
      confirmText: 'Restaurar faltantes',
    });
    if (!confirmed) return;

    setBusyAction(`restore:${item.id}`);
    setError(null);
    try {
      const res = await fetch(apiUrl(`/api/backups/${encodeURIComponent(item.id)}/restore`), {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ mode: 'additive' }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || 'No se pudo restaurar la copia');
      await syncManager.syncNow(true);
      notify(
        `Restaurados ${data.restoredTasks ?? 0} recordatorios y ${data.restoredLists ?? 0} listas (copia previa guardada)`
      );
      await loadBackups();
    } catch (err: any) {
      setError(err?.message || 'Error restaurando la copia');
    } finally {
      setBusyAction(null);
    }
  };

  return (
    <div
      className="surface-card"
      data-testid="cloud-backups-card"
      style={{
        padding: 'clamp(18px, 3vw, 28px)',
        background: 'var(--bg-surface)',
        border: '1px solid var(--border-subtle)',
        borderRadius: 'var(--radius-lg)',
        gridColumn: '1 / -1',
        display: 'flex',
        flexDirection: 'column',
        gap: 'var(--space-16)',
        maxWidth: '100%',
        boxSizing: 'border-box',
      }}
    >
      <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: 12, flexWrap: 'wrap' }}>
        <div style={{ minWidth: 0, flex: '1 1 260px' }}>
          <div style={{ display: 'inline-flex', alignItems: 'center', gap: 6, marginBottom: 6, color: 'var(--text-secondary)', fontSize: '0.78rem', fontWeight: 650 }}>
            <ShieldCheck size={14} aria-hidden="true" />
            <span>Protección automática diaria y pre-borrado</span>
          </div>
          <h3 aria-level={2} className="text-title" style={{ margin: 0 }}>
            Copias automáticas en la nube
          </h3>
          <p className="text-secondary" style={{ margin: '6px 0 0', fontSize: '0.88rem', lineHeight: 1.45 }}>
            Guardamos una copia diaria automática y otra antes de cualquier borrado masivo. Puedes descargar o recuperar recordatorios faltantes sin perder los actuales.
          </p>
        </div>

        {isCloudAccount && (
          <button
            type="button"
            data-testid="cloud-backup-create-btn"
            onClick={() => void handleCreateManual()}
            disabled={busyAction !== null}
            className="apple-btn apple-btn--primary"
            style={{ whiteSpace: 'nowrap' }}
          >
            {busyAction === 'create' ? <Loader2 size={15} className="animate-spin" /> : <Cloud size={15} />}
            <span>{busyAction === 'create' ? 'Guardando…' : 'Guardar copia ahora'}</span>
          </button>
        )}
      </div>

      {!isCloudAccount ? (
        <div
          style={{
            padding: '12px 14px',
            borderRadius: 12,
            background: 'var(--bg-base)',
            border: '1px solid var(--border-subtle)',
            color: 'var(--text-secondary)',
            fontSize: '0.85rem',
          }}
        >
          Inicia sesión con tu cuenta para activar copias automáticas diarias y restauración en la nube.
        </div>
      ) : (
        <>
          {error && (
            <div
              role="alert"
              style={{
                padding: '10px 12px',
                borderRadius: 10,
                border: '1px solid color-mix(in oklab, var(--accent-red) 35%, var(--border-subtle))',
                background: 'color-mix(in oklab, var(--accent-red) 8%, var(--bg-surface))',
                color: 'var(--accent-red)',
                fontSize: '0.84rem',
                fontWeight: 600,
              }}
            >
              {error}
            </div>
          )}

          {loading ? (
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, color: 'var(--text-secondary)', fontSize: '0.86rem' }}>
              <Loader2 size={15} className="animate-spin" />
              <span>Consultando copias guardadas…</span>
            </div>
          ) : backups.length === 0 ? (
            <div
              style={{
                padding: '12px 14px',
                borderRadius: 12,
                background: 'var(--bg-base)',
                border: '1px solid var(--border-subtle)',
                color: 'var(--text-secondary)',
                fontSize: '0.85rem',
              }}
            >
              Aún no hay copias automáticas registradas. Pulsa «Guardar copia ahora» para crear el primer punto de restauración.
            </div>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
              {backups.slice(0, 8).map((item) => {
                const reasonLabel = REASON_LABELS[item.reason] || item.reason;
                const isRestoring = busyAction === `restore:${item.id}`;
                const isDownloading = busyAction === `dl:${item.id}`;
                return (
                  <div
                    key={item.id}
                    data-testid="cloud-backup-item"
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      gap: 10,
                      flexWrap: 'wrap',
                      padding: '11px 13px',
                      borderRadius: 12,
                      background: 'var(--bg-base)',
                      border: '1px solid var(--border-subtle)',
                      minWidth: 0,
                    }}
                  >
                    <div style={{ minWidth: 0, flex: '1 1 200px' }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                        <History size={14} style={{ color: 'var(--text-secondary)', flexShrink: 0 }} aria-hidden="true" />
                        <strong style={{ fontSize: '0.88rem', color: 'var(--text-primary)' }}>
                          {formatBackupDate(item.createdAt)}
                        </strong>
                        <span className="swap-pill-badge" style={{ color: 'var(--text-primary)' }}>
                          {reasonLabel}
                        </span>
                      </div>
                      <div style={{ fontSize: '0.78rem', color: 'var(--text-secondary)', marginTop: 3 }}>
                        {item.taskCount} recordatorios · {item.listCount} listas · {item.sectionCount} secciones
                        {item.summary ? ` — ${item.summary}` : ''}
                      </div>
                    </div>

                    <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                      <button
                        type="button"
                        onClick={() => void handleDownload(item)}
                        disabled={busyAction !== null}
                        className="apple-chip-btn"
                      >
                        <Download size={13} />
                        <span>{isDownloading ? 'Descargando…' : 'JSON'}</span>
                      </button>
                      <button
                        type="button"
                        data-testid="cloud-backup-restore-btn"
                        onClick={() => void handleRestore(item)}
                        disabled={busyAction !== null}
                        className="apple-chip-btn"
                      >
                        <RotateCcw size={13} />
                        <span>{isRestoring ? 'Restaurando…' : 'Restaurar faltantes'}</span>
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </>
      )}
    </div>
  );
}
