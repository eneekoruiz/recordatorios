import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { AnimatePresence, motion } from 'framer-motion';
import { HapticService } from '../../services/HapticService';

type Notice = { message: string; onUndo?: () => void };

/** El único aviso de la app: una línea sobre la barra de abajo que se va sola, con «Deshacer» cuando se puede. */
export function Toast() {
  const [notice, setNotice] = useState<(Notice & { id: number }) | null>(null);
  const timer = useRef<number | undefined>(undefined);
  const close = () => { window.clearTimeout(timer.current); setNotice(null); };

  useEffect(() => {
    let id = 0;
    const show = (event: Event) => {
      const detail = (event as CustomEvent<Notice | string>).detail;
      const next = typeof detail === 'string' ? { message: detail } : detail;
      if (!next?.message) return;
      window.clearTimeout(timer.current);
      setNotice({ ...next, id: ++id });
      timer.current = window.setTimeout(() => setNotice(null), next.onUndo ? 6000 : Math.max(3000, next.message.length * 65));
    };
    window.addEventListener('show-toast', show);
    return () => { window.removeEventListener('show-toast', show); window.clearTimeout(timer.current); };
  }, []);

  return createPortal(
    <div className="toast-layer" role="status" aria-live="polite">
      <AnimatePresence mode="popLayout">
        {notice && (
          <motion.div
            key={notice.id} className="toast"
            initial={{ opacity: 0, y: 24, scale: 0.94 }} animate={{ opacity: 1, y: 0, scale: 1 }} exit={{ opacity: 0, y: 12, scale: 0.96, transition: { duration: 0.16 } }}
            transition={{ type: 'spring', damping: 28, stiffness: 420 }}
            drag="x" dragConstraints={{ left: 0, right: 0 }} dragElastic={0.6} onDragEnd={(_, info) => { if (Math.abs(info.offset.x) > 60) close(); }}
          >
            <span>{notice.message}</span>
            {notice.onUndo && <button type="button" onClick={() => { HapticService.selection(); const undo = notice.onUndo; close(); undo?.(); }}>Deshacer</button>}
          </motion.div>
        )}
      </AnimatePresence>
    </div>,
    document.body,
  );
}
