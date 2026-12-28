import { useCallback, useEffect, useState } from 'react';
import { Cloud, Download, Loader2, Plus } from 'lucide-react';
import { useAppStore } from '../../store/useAppStore';
import { apiUrl, isOfflineToken, syncManager } from '../../sync/syncManager';
import { confirmDialog, notify } from '../ui/confirmDialog';
import { FormGroup, LinkRow } from '../ui/FormRows';
import { plural } from '../../utils/format';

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
  daily: 'Diaria',
  manual: 'Manual',
  pre_mass_delete: 'Antes de borrar',
  pre_restore: 'Antes de restaurar',
  pre_cleanup: 'Antes de la limpieza mensual',
};

function formatBackupDate(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return date.toLocaleString('es-ES', {
    day: 'numeric',
    month: 'short',
    ...(date.getFullYear() !== new Date().getFullYear() ? { year: 'numeric' as const } : null),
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
      notify('Copia guardada en la nube');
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
      title: '¿Recuperar lo que falta?',
      message: `Vuelven los recordatorios y las listas que estaban en la copia del ${formatBackupDate(item.createdAt)} y ya no tienes. Lo que tienes ahora no se toca, y antes se guarda otra copia.`,
      confirmText: 'Recuperar',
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
        `Recuperados ${plural(data.restoredTasks ?? 0, 'recordatorio')} y ${plural(data.restoredLists ?? 0, 'lista')}`
      );
      await loadBackups();
    } catch (err: any) {
      setError(err?.message || 'Error restaurando la copia');
    } finally {
      setBusyAction(null);
    }
  };

  return (
    <section data-testid="cloud-backups-card">
      <FormGroup
        title="Copias en la nube"
        note={isCloudAccount ? 'Se guarda una al día y otra antes de borrar muchas cosas a la vez. Restaurar añade lo que falta, sin tocar lo que tienes.' : 'Con una cuenta se guarda una copia al día y puedes recuperar lo que falte.'}
      >
        {!isCloudAccount && <LinkRow icon={<Cloud />} title="Entrar o crear una cuenta" onClick={() => useAppStore.setState({ token: null })} />}
        {error && <p className="form-row backup-error" role="alert">{error}</p>}
        {isCloudAccount && loading && !backups.length && <p className="form-row backup-wait"><Loader2 size={18} className="animate-spin" aria-hidden="true" /> Buscando tus copias…</p>}
        {backups.slice(0, 8).map((item) => (
          <div key={item.id} className="form-row" data-testid="cloud-backup-item">
            <span className="form-row-text">
              <span className="form-row-title">{formatBackupDate(item.createdAt)}</span>
              <span className="form-row-sub">{[REASON_LABELS[item.reason] || item.reason, plural(item.taskCount, 'recordatorio')].join(' · ')}</span>
            </span>
            <button type="button" className="form-chip" data-testid="cloud-backup-restore-btn" disabled={busyAction !== null} onClick={() => void handleRestore(item)}>{busyAction === `restore:${item.id}` ? 'Restaurando…' : 'Restaurar'}</button>
            <button type="button" className="form-row-icon-btn" aria-label={`Descargar la copia del ${formatBackupDate(item.createdAt)}`} disabled={busyAction !== null} onClick={() => void handleDownload(item)}><Download size={18} aria-hidden="true" /></button>
          </div>
        ))}
        {isCloudAccount && (
          <button type="button" className="form-row is-action" data-testid="cloud-backup-create-btn" disabled={busyAction !== null} onClick={() => void handleCreateManual()}>
            <span className="form-row-icon">{busyAction === 'create' ? <Loader2 className="animate-spin" /> : <Plus size={20} />}</span>
            <span className="form-row-text">{busyAction === 'create' ? 'Guardando…' : 'Guardar una copia ahora'}</span>
          </button>
        )}
      </FormGroup>
    </section>
  );
}
