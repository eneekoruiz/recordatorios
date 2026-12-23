import React, { useEffect, useState } from 'react';
import { RefreshCw, X } from 'lucide-react';
import { insideHelen } from '../../utils/embed';

export const AppUpdateBanner: React.FC = () => {
  const [hasUpdate, setHasUpdate] = useState(false);
  const [waitingWorker, setWaitingWorker] = useState<ServiceWorker | null>(null);
  const [isUpdating, setIsUpdating] = useState(false);
  const [dismissed, setDismissed] = useState(false);

  useEffect(() => {
    if (typeof window === 'undefined' || !('serviceWorker' in navigator)) return;

    let registrationRef: ServiceWorkerRegistration | null = null;

    const checkWaitingWorker = (reg: ServiceWorkerRegistration) => {
      if (reg.waiting) {
        setWaitingWorker(reg.waiting);
        setHasUpdate(true);
      }
    };

    navigator.serviceWorker.ready.then((reg) => {
      registrationRef = reg;
      checkWaitingWorker(reg);

      reg.addEventListener('updatefound', () => {
        const installingWorker = reg.installing;
        if (!installingWorker) return;

        installingWorker.addEventListener('statechange', () => {
          if (installingWorker.state === 'installed' && navigator.serviceWorker.controller) {
            setWaitingWorker(installingWorker);
            setHasUpdate(true);
          }
        });
      });
    });

    // Escuchar cuando el nuevo ServiceWorker toma el control para recargar limpiamente
    let refreshing = false;
    let previousController = navigator.serviceWorker.controller;
    const onControllerChange = () => {
      const hadController = Boolean(previousController);
      previousController = navigator.serviceWorker.controller;
      // Dentro de Helen se abre a ratos: recargarla le sacaría de donde está, y la versión nueva entra la próxima vez.
      if (hadController && previousController && !refreshing && !insideHelen) {
        refreshing = true;
        window.location.reload();
      }
    };
    navigator.serviceWorker.addEventListener('controllerchange', onControllerChange);

    // Una app instalada puede pasar días en segundo plano: se busca versión nueva al abrirla, al volver
    // a verla, al recuperar la red y cada 20 minutos mientras está abierta.
    const checkForUpdate = () => {
      const reg = registrationRef;
      if (reg) reg.update().catch(() => {});
      else navigator.serviceWorker.getRegistration().then((found) => found?.update()).catch(() => {});
    };
    const onVisibilityChange = () => {
      if (document.visibilityState === 'visible') checkForUpdate();
    };
    document.addEventListener('visibilitychange', onVisibilityChange);
    window.addEventListener('pageshow', checkForUpdate);
    window.addEventListener('online', checkForUpdate);
    const intervalId = window.setInterval(checkForUpdate, 20 * 60 * 1000);
    checkForUpdate();

    return () => {
      navigator.serviceWorker.removeEventListener('controllerchange', onControllerChange);
      document.removeEventListener('visibilitychange', onVisibilityChange);
      window.removeEventListener('pageshow', checkForUpdate);
      window.removeEventListener('online', checkForUpdate);
      window.clearInterval(intervalId);
    };
  }, []);

  const handleUpdate = () => {
    setIsUpdating(true);
    if (waitingWorker) {
      waitingWorker.postMessage({ type: 'SKIP_WAITING' });
    } else {
      window.location.reload();
    }
  };

  if (!hasUpdate || dismissed) return null;

  return (
    <aside
      role="status"
      aria-live="polite"
      style={{
        position: 'fixed',
        top: 'calc(12px + env(safe-area-inset-top))',
        left: '50%',
        transform: 'translateX(-50%)',
        zIndex: 999998,
        maxWidth: '92vw',
        width: '420px',
        background: 'var(--bg-material, rgba(28, 28, 30, 0.92))',
        backdropFilter: 'blur(20px) saturate(180%)',
        WebkitBackdropFilter: 'blur(20px) saturate(180%)',
        color: 'var(--text-primary, #ffffff)',
        border: '1px solid var(--border-subtle, rgba(255, 255, 255, 0.15))',
        borderRadius: '16px',
        padding: '10px 14px',
        boxShadow: '0 12px 32px rgba(0, 0, 0, 0.35)',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'space-between',
        gap: '12px',
        fontSize: '0.88rem',
        fontWeight: 500,
      }}
    >
      <div style={{ display: 'flex', alignItems: 'center', gap: '8px', minWidth: 0 }}>
        <RefreshCw size={17} className={isUpdating ? 'spin' : ''} style={{ color: 'var(--accent-primary, #0a84ff)', flexShrink: 0 }} />
        <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
          Nueva versión disponible
        </span>
      </div>

      <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexShrink: 0 }}>
        <button
          type="button"
          onClick={handleUpdate}
          disabled={isUpdating}
          style={{
            background: 'var(--accent-primary, #0a84ff)',
            color: '#ffffff',
            border: 'none',
            borderRadius: '9999px',
            padding: '5px 12px',
            fontSize: '0.82rem',
            fontWeight: 600,
            cursor: 'pointer',
            transition: 'opacity 0.2s',
            opacity: isUpdating ? 0.7 : 1,
          }}
        >
          {isUpdating ? 'Actualizando...' : 'Actualizar'}
        </button>

        <button
          type="button"
          onClick={() => setDismissed(true)}
          aria-label="Cerrar aviso de actualización"
          style={{
            background: 'transparent',
            border: 'none',
            color: 'var(--text-secondary, rgba(255,255,255,0.6))',
            padding: '4px',
            cursor: 'pointer',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
          }}
        >
          <X size={16} />
        </button>
      </div>
    </aside>
  );
};
