import { useRef, type CSSProperties, type ReactNode, type Ref } from 'react';
import { motion } from 'framer-motion';
import { Check, Pause, Play, X } from 'lucide-react';
import { useModalFocus } from '../../hooks/useModalFocus';
import { formatClock } from '../../utils/clock';
import { onTint } from '../../utils/tint';
import './focus.css';

/** Toda la pantalla para una cosa. Escape sale, como en cualquier hoja. */
export function FocusScreen({ label, tint, testId, onExit, children }: { label: string; tint?: string; testId?: string; onExit: () => void; children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  useModalFocus(ref, true, onExit);
  return (
    <motion.div
      ref={ref} className="focus-screen" role="dialog" aria-modal="true" aria-label={label} data-testid={testId}
      style={tint ? { '--tint': tint, '--on-tint': onTint(tint, true) } as CSSProperties : undefined}
      initial={{ opacity: 0, y: 16 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: 16 }} transition={{ duration: 0.22, ease: [0.22, 1, 0.36, 1] }}
    >
      {children}
    </motion.div>
  );
}

/** Salir, dónde vas y, si hace falta, un botón más a la derecha. */
export function FocusBar({ title, sub, share, exitLabel = 'Salir', onExit, exitRef, action, wideAction }: {
  title: string; sub?: ReactNode; share?: number; exitLabel?: string; onExit: () => void; exitRef?: Ref<HTMLButtonElement>; action?: ReactNode; wideAction?: boolean;
}) {
  return (
    <>
      <header className={`focus-bar${wideAction ? ' has-action' : ''}`}>
        <button ref={exitRef} type="button" className="focus-icon" onClick={onExit} aria-label={exitLabel}><X size={22} aria-hidden="true" /></button>
        <div className="focus-bar-title"><strong>{title}</strong>{sub && <span>{sub}</span>}</div>
        {action ?? <span />}
      </header>
      {share !== undefined && <div className="focus-progress" aria-hidden="true"><div style={{ width: `${Math.min(1, Math.max(0, share)) * 100}%` }} /></div>}
    </>
  );
}

const R = 108, TURN = 2 * Math.PI * R;

/** Lo que queda. Con `onToggle`, tocar el reloj lo para y lo sigue; pasado el tiempo, cuenta lo de más. */
export function FocusRing({ left, total, label, color, small, running = true, onToggle, ended }: {
  left: number; total: number; label: string; color?: string; small?: boolean; running?: boolean; onToggle?: () => void;
  /** Qué se lee al llegar a cero; sin él, sigue contando hacia arriba. */
  ended?: string;
}) {
  const over = left <= 0;
  const time = over ? ended ?? `+${formatClock(-left)}` : formatClock(left);
  const face = (
    <>
      <svg viewBox="0 0 232 232" aria-hidden="true">
        <circle cx="116" cy="116" r={R} className="focus-ring-track" />
        {!over && <circle cx="116" cy="116" r={R} className="focus-ring-fill" strokeDasharray={TURN} strokeDashoffset={TURN * (1 - Math.min(1, left / Math.max(1, total)))} />}
      </svg>
      <span className="focus-ring-face">
        <span className={`focus-ring-time${time.length > 5 ? ' is-long' : ''}`}>{time}</span>
        {onToggle && <span className="focus-ring-state">{running ? <Pause size={18} fill="currentColor" strokeWidth={0} aria-hidden="true" /> : <Play size={18} fill="currentColor" strokeWidth={0} aria-hidden="true" />}</span>}
      </span>
    </>
  );
  const shared = {
    className: `focus-ring${small ? ' is-small' : ''}`,
    style: color ? { '--ring-color': color } as CSSProperties : undefined,
    'data-over': (over && !ended) || undefined,
    'data-paused': !running || undefined,
  };
  return onToggle
    ? <button type="button" {...shared} onClick={onToggle} aria-label={`${running ? 'Pausar' : 'Reanudar'}: ${label}`}>{face}</button>
    : <div {...shared} role="timer" aria-label={label}>{face}</div>;
}

export function FocusAdjust({ steps, onAdjust }: { steps: readonly { seconds: number; label: string; name: string }[]; onAdjust: (seconds: number) => void }) {
  return (
    <div className="focus-adjust">
      {steps.map((step) => <button key={step.seconds} type="button" aria-label={step.name} onClick={() => onAdjust(step.seconds)}>{step.label}</button>)}
    </div>
  );
}

const REST_STEPS = [{ seconds: -15, label: '− 15 s', name: 'Quitar 15 segundos' }, { seconds: 30, label: '+ 30 s', name: 'Añadir 30 segundos' }];

/** El descanso, igual venga de donde venga: entre series, entre ejercicios o una pausa de la lista. */
export function RestView({ eyebrow, left, total, onAdjust, next, note, action, onAction, secondary, testId, children }: {
  eyebrow: string; left: number; total: number; onAdjust: (seconds: number) => void; next?: string; note?: string; action: string; onAction: () => void; secondary?: ReactNode; testId?: string; children?: ReactNode;
}) {
  return (
    <>
      <div className="focus-body" data-testid={testId}>
        <div className="focus-center">
          <p className="focus-eyebrow">{eyebrow}</p>
          <FocusRing left={left} total={total} color="#ff9500" small={Boolean(children)} ended="Listo" label={left > 0 ? `Quedan ${formatClock(left)}` : 'Descanso terminado'} />
          <FocusAdjust steps={REST_STEPS} onAdjust={onAdjust} />
          {children}
        </div>
      </div>
      <div className="focus-dock">
        {next && <p className="focus-next">Ahora: <b>{next}</b>{note ? `, ${note}` : ''}</p>}
        <button type="button" className="btn-primary" onClick={onAction}>{action}</button>
        {secondary && <div className="focus-dock-row">{secondary}</div>}
      </div>
    </>
  );
}

/** Terminado: qué, cuánto y poco más. */
export function DoneView({ title, sub, rows = [], children, action, onAction, secondary }: {
  title: string; sub?: string; rows?: readonly (readonly [string, string])[]; children?: ReactNode; action: string; onAction: () => void; secondary?: ReactNode;
}) {
  return (
    <>
      <div className="focus-body">
        <div className="focus-center">
          <motion.span className="focus-done" aria-hidden="true" initial={{ scale: 0.5, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} transition={{ type: 'spring', damping: 14, stiffness: 260 }}>
            <Check size={38} strokeWidth={3} />
          </motion.span>
          <h2 className="focus-title">{title}</h2>
          {sub && <p className="focus-note">{sub}</p>}
          {rows.length > 0 && <dl className="focus-rows">{rows.map(([name, value]) => <div key={name}><dt>{name}</dt><dd>{value}</dd></div>)}</dl>}
          {children}
        </div>
      </div>
      <div className="focus-dock">
        <button type="button" className="btn-primary" onClick={onAction}>{action}</button>
        {secondary && <div className="focus-dock-row">{secondary}</div>}
      </div>
    </>
  );
}
