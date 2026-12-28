import { useEffect, useRef, useState, type MouseEvent } from 'react';
import { AnimatePresence } from 'framer-motion';
import { Play, Square, Timer } from 'lucide-react';
import { HapticService } from '../../services/HapticService';
import { SoundService } from '../../services/SoundService';
import { NotificationService } from '../../services/NotificationService';
import { formatClock } from '../../utils/clock';
import { formatRestSeconds } from '../../utils/seriesTasks';
import { Chips } from '../ui/FormRows';
import { FormSheet } from '../ui/FormSheet';
import { Stepper } from '../ui/Stepper';

interface RestRowTimerProps {
  title: string;
  minutes: number;
  autoStart?: boolean;
  onChangeMinutes: (minutes: number) => void;
  onFinished?: () => void;
}

const PRESETS = [30, 45, 60, 90, 120, 180, 300].map((value) => ({ value, label: formatRestSeconds(value) }));
const label = (min: number) => formatRestSeconds(min * 60);

/**
 * Fila de descanso entre ejercicios: cuánto dura (toca para cambiarlo) y un cronómetro que se pone
 * en marcha con un toque (o auto-arranque tras una serie). Al tocar la duración se abre su hoja.
 */
export function RestRowTimer({ title, minutes, autoStart = false, onChangeMinutes, onFinished }: RestRowTimerProps) {
  const [endsAt, setEndsAt] = useState<number | null>(() => autoStart ? Date.now() + minutes * 60_000 : null);
  const [now, setNow] = useState(() => Date.now());
  const [isPickerOpen, setIsPickerOpen] = useState(false);
  const left = endsAt ? Math.max(0, Math.ceil((endsAt - now) / 1000)) : 0;
  const running = endsAt !== null && left > 0;
  const finished = endsAt !== null && left === 0;

  const currentSeconds = Math.max(15, Math.round(minutes * 60));

  // Arranque automático: una sola vez al montar (antes, al volver a cero se rearmaba solo y avisaba en bucle).
  const onFinishedRef = useRef(onFinished);
  useEffect(() => { onFinishedRef.current = onFinished; }, [onFinished]);
  const notifiedForRef = useRef<number | null>(null);

  useEffect(() => {
    if (!endsAt) return;
    const tick = window.setInterval(() => setNow(Date.now()), 250);
    const done = window.setTimeout(() => {
      // Un aviso por descanso, aunque el componente se vuelva a pintar.
      if (notifiedForRef.current === endsAt) return;
      notifiedForRef.current = endsAt;
      SoundService.playComplete();
      HapticService.notification('success');
      // Notificación solo con la app en segundo plano y si llega a tiempo (con el móvil bloqueado los
      // temporizadores se paran y avisaría tarde, de golpe, al desbloquear).
      const late = Date.now() - endsAt > 5000;
      if (typeof document !== 'undefined' && document.hidden && !late) {
        try {
          NotificationService.getInstance().show('Descanso terminado', {
            body: title && !/^descanso/i.test(title.trim()) ? `Siguiente: ${title}` : 'Siguiente serie.',
            icon: '/icons/icon-192.png',
            badge: '/icons/icon-192.png',
            tag: 'gym-rest',
          });
        } catch { /* sin permiso de notificaciones */ }
      }
      onFinishedRef.current?.();
    }, Math.max(0, endsAt - Date.now()));

    // Tras avisar, vuelve a su estado normal (sin volver a arrancar).
    const reset = window.setTimeout(() => setEndsAt(null), Math.max(0, endsAt - Date.now()) + 2500);
    return () => { window.clearInterval(tick); window.clearTimeout(done); window.clearTimeout(reset); };
  }, [endsAt, title]);

  const toggle = (e: MouseEvent) => {
    e.stopPropagation();
    HapticService.selection();
    if (running) { setEndsAt(null); return; }
    const start = Date.now();
    setNow(start);
    setEndsAt(start + minutes * 60_000);
  };

  const openPicker = (e: MouseEvent) => {
    e.stopPropagation();
    HapticService.selection();
    setIsPickerOpen(true);
  };

  return (
    <div className={`rest-row${running ? ' is-running' : ''}${finished ? ' is-finished' : ''}`} data-testid="rest-row">
      <Timer size={15} strokeWidth={2.2} aria-hidden="true" className="rest-row-icon" />
      <span className="rest-row-title">{finished ? 'Descanso hecho' : /^descanso entre ejercicios$/i.test(title.trim()) ? 'Descanso' : title}</span>
      {running ? (
        <span className="rest-row-clock" role="timer" aria-label={`Quedan ${formatClock(left)} de descanso`}>{formatClock(left)}</span>
      ) : (
        <button
          type="button"
          className="rest-row-duration hit-44"
          onClick={openPicker}
          aria-label={`Descanso de ${label(minutes)}. Cambiarlo`}
        >
          {label(minutes)}
        </button>
      )}
      <button type="button" className="rest-row-toggle" onClick={toggle} aria-label={running ? 'Parar el descanso' : 'Empezar el descanso'}>
        {running ? <Square size={12} fill="currentColor" aria-hidden="true" /> : <Play size={13} fill="currentColor" aria-hidden="true" />}
      </button>

      <AnimatePresence>
        {isPickerOpen && (
          <FormSheet title="Descanso" cancelLabel={null} confirmLabel="Listo" onConfirm={() => setIsPickerOpen(false)} onClose={() => setIsPickerOpen(false)}>
            <Stepper label="Segundos" value={currentSeconds} step={15} min={15} max={600} onChange={(sec) => sec && onChangeMinutes(sec / 60)} />
            <Chips label="Descansos habituales" options={PRESETS} selected={[currentSeconds]} onToggle={(sec) => { onChangeMinutes(sec / 60); setIsPickerOpen(false); }} />
          </FormSheet>
        )}
      </AnimatePresence>
    </div>
  );
}
