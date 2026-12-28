import React, { useEffect, useState } from 'react';
import { X } from 'lucide-react';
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
    <aside className="notice" role="status" aria-live="polite">
      <p>Hay una versión nueva</p>
      <div className="notice-actions">
        <button type="button" disabled={isUpdating} onClick={handleUpdate}>{isUpdating ? 'Actualizando…' : 'Actualizar'}</button>
        <button type="button" className="notice-close" aria-label="Cerrar aviso de actualización" onClick={() => setDismissed(true)}><X size={18} aria-hidden="true" /></button>
      </div>
    </aside>
  );
};
