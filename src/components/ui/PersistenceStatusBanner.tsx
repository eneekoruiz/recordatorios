import { useState, useSyncExternalStore } from 'react';
import { X } from 'lucide-react';
import {
  clearPersistenceRecovery,
  getPersistenceFailure,
  readPersistenceRecoveryBackup,
  restoreQuarantinedRecords,
  retryPendingStorageWrites,
  subscribePersistenceFailure,
} from '../../utils/idbStorage';
import { useAppStore } from '../../store/useAppStore';
import type { TaskItem } from '../../models/Task';

/** Mount once near the app root, including while the initial store is hydrating. */
export function PersistenceStatusBanner() {
  const recovery = useAppStore(state => state.persistenceRecovery);
  const failure = useSyncExternalStore(
    subscribePersistenceFailure,
    getPersistenceFailure,
    () => null
  );
  const [retrying, setRetrying] = useState(false);
  const [restoring, setRestoring] = useState(false);
  const [dismissed, setDismissed] = useState(false);

  if (dismissed || (!failure && !recovery)) return null;

  const dismiss = () => {
    setDismissed(true);
    clearPersistenceRecovery();
    useAppStore.setState({ persistenceRecovery: null });
  };

  const handleRestore = async () => {
    if (!recovery) return;
    setRestoring(true);
    try {
      const restoredState = await restoreQuarantinedRecords(recovery.backupKey);
      if (restoredState) {
        useAppStore.setState(prev => ({
          ...prev,
          tasks: {
            ...prev.tasks,
            ...((restoredState.tasks as Record<string, TaskItem>) || {}),
          },
          persistenceRecovery: null,
        }));
        setDismissed(true);
        if (typeof window !== 'undefined') {
          window.dispatchEvent(new CustomEvent('show-toast', {
            detail: 'Registros recuperados y restaurados correctamente.'
          }));
        }
      }
    } finally {
      setRestoring(false);
    }
  };

  const retry = async () => {
    setRetrying(true);
    try {
      if (failure?.operation === 'read') {
        await useAppStore.persist.rehydrate();
      } else {
        await retryPendingStorageWrites();
      }
    } finally {
      setRetrying(false);
    }
  };

  const downloadRecovery = async () => {
    if (!recovery) return;
    const raw = await readPersistenceRecoveryBackup(recovery.backupKey);
    if (!raw || useAppStore.getState().persistenceRecovery?.backupKey !== recovery.backupKey) return;
    const url = URL.createObjectURL(new Blob([raw], { type: 'application/json' }));
    const link = document.createElement('a');
    link.href = url;
    link.download = `recordatorios-respaldo-original-${new Date().toISOString().replace(/[:.]/g, '-')}.json`;
    link.click();
    URL.revokeObjectURL(url);
  };

  const message = recovery
    ? `${recovery.reason} Registros apartados: ${recovery.quarantined}.`
    : failure?.operation === 'read'
      ? 'No se pudieron cargar tus datos guardados en este dispositivo. Reintenta para abrirlos sin sobrescribir nada.'
      : `Los últimos cambios siguen pendientes en este dispositivo${failure && failure.pendingWrites > 1 ? ` (${failure.pendingWrites} cambios)` : ''}. Mantén esta pestaña abierta hasta que el aviso desaparezca.`;

  return (
    <div className="notice" role="alert" aria-live="assertive">
      <p>{message}</p>
      <div className="notice-actions">
        {recovery && (
          <>
            <button type="button" disabled={restoring} onClick={() => void handleRestore()}>{restoring ? 'Restaurando…' : 'Restaurar'}</button>
            <button type="button" aria-label="Descargar copia original" onClick={() => void downloadRecovery()}>Descargar copia</button>
          </>
        )}
        {failure && <button type="button" disabled={retrying} onClick={retry}>{retrying ? 'Reintentando…' : 'Reintentar'}</button>}
        <button type="button" className="notice-close" aria-label="Cerrar aviso" onClick={dismiss}><X size={18} aria-hidden="true" /></button>
      </div>
    </div>
  );
}
