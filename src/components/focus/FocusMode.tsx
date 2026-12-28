import { Suspense, useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { Clock, Ellipsis, Headphones, Repeat2, Table2 } from 'lucide-react';
import { useMediaQuery } from '../../hooks/useMediaQuery';
import { useWakeLock } from '../../hooks/useWakeLock';
import { ConfettiService } from '../../services/ConfettiService';
import { plural } from '../../utils/format';
import { lazyWithRetry } from '../../utils/lazyWithRetry';
import { setRestSeconds } from '../../utils/seriesTasks';
import { formatDuration } from '../../utils/taskDuration';
import { taskName } from '../../utils/taskName';
import { calculateSessionVolume } from '../../utils/weightHistory';
import { useAppStore } from '../../store/useAppStore';
import { ExerciseSwapModal } from '../gym/ExerciseSwapModal';
import { BackgroundTimersBar } from '../layout/BackgroundTimersBar';
import { InsightCard } from '../training/InsightCard';
import { MenuItem, MenuPage, MenuSurface } from '../ui/MenuSurface';
import { Stepper } from '../ui/Stepper';
import { DoneView, FocusAdjust, FocusBar, FocusRing, FocusScreen, RestView } from './FocusParts';
import { useFocusSession, type Ambient, type SetEntry } from './useFocusSession';

// La tabla con todas las series se abre encima solo cuando se pide.
const GymSession = lazyWithRetry(() => import('../gym/GymSession'), 'GymSession');

const SOUNDS: readonly (readonly [Ambient, string])[] = [['off', 'Sin sonido'], ['rain', 'Lluvia'], ['waves', 'Olas'], ['binaural', 'Binaural'], ['focus', 'Ruido suave']];
const LONGER = [{ seconds: 60, label: '+ 1 min', name: 'Añadir 1 minuto' }, { seconds: 300, label: '+ 5 min', name: 'Añadir 5 minutos' }];
const USUAL = [2, 5, 10, 15, 20, 30, 45, 60, 90];

interface FocusModeProps {
  taskIds: string[];
  title: string;
  color?: string;
  /** Solo una cosa: sin cola, sin «para luego». */
  single?: boolean;
  onClose: () => void;
}

/** Kilos y repeticiones de una serie, uno al lado del otro. */
function SetFields({ entry, step, onChange }: { entry: Pick<SetEntry, 'set' | 'kg' | 'reps' | 'kgHint' | 'repsHint'>; step: number; onChange: (patch: { kg?: number; reps?: number }) => void }) {
  return (
    <div className="focus-sets">
      <Stepper compact label="Kilos" name={`Kilos de la serie ${entry.set}`} step={step} value={entry.kg} hint={entry.kgHint} onChange={(kg) => onChange({ kg })} />
      <Stepper compact label="Repeticiones" name={`Repeticiones de la serie ${entry.set}`} value={entry.reps} hint={entry.repsHint} onChange={(reps) => onChange({ reps })} />
    </div>
  );
}

/**
 * Hacer una lista paso a paso, o concentrarse en una sola cosa: el nombre, el tiempo que queda y un botón.
 * En el gimnasio, además, las series con su peso y los descansos.
 */
export function FocusMode({ taskIds, title, color, single = false, onClose }: FocusModeProps) {
  const [menu, setMenu] = useState<'main' | 'sound' | 'usual' | null>(null);
  const [table, setTable] = useState(false);
  const [swapping, setSwapping] = useState(false);
  const more = useRef<HTMLButtonElement>(null);
  const phone = useMediaQuery('(max-width: 768px)');
  const tasks = useAppStore((s) => s.tasks);
  const s = useFocusSession({ taskIds, listName: title, single, onFinish: () => { ConfettiService.celebrate(); onClose(); } });
  const { task } = s;
  useWakeLock(!s.finished);
  useEffect(() => { if (s.finished && s.done.length) ConfettiService.celebrate(); }, [s.finished, s.done.length]);

  const parallel = Boolean(s.duration?.isParallel);
  const share = s.count ? (s.position - 1) / s.count : 0;
  const bar = (
    <FocusBar
      title={title}
      sub={s.finished ? undefined : single ? 'Concentración' : `${s.position} de ${s.count}${s.remaining ? `, quedan ${formatDuration(s.remaining)}` : ''}`}
      share={single || s.finished ? undefined : share} onExit={onClose}
      action={s.finished || s.rest ? undefined : <button ref={more} type="button" className="focus-icon" aria-label="Más opciones" aria-expanded={menu !== null} onClick={() => setMenu('main')}><Ellipsis size={22} aria-hidden="true" /></button>}
    />
  );

  let view;
  if (s.finished) {
    const volume = s.isGym ? calculateSessionVolume(s.done.map((id) => tasks[id])) : null;
    const exercises = s.done.filter((id) => !tasks[id].isRest).length;
    const share = async () => {
      const text = `${title}: ${plural(exercises, s.isGym ? 'ejercicio' : 'recordatorio')} en ${formatDuration(s.minutes)}.`;
      if (navigator.share) await navigator.share({ text }).catch(() => {});
      else {
        await navigator.clipboard?.writeText(text);
        window.dispatchEvent(new CustomEvent('show-toast', { detail: 'Copiado' }));
      }
    };
    const { proposal } = s;
    view = proposal ? (
      <DoneView
        title="Hecho" sub={`Has tardado ${formatDuration(Math.max(0.5, Math.round(proposal.took / 30) / 2))} y lo tenías en ${formatDuration(proposal.planned)}. ¿Lo cambio para la próxima?`}
        action={`Dejarlo en ${formatDuration(proposal.minutes)}`} onAction={() => { s.setUsualMinutes(proposal.taskId, proposal.minutes); onClose(); }}
        secondary={<button type="button" className="btn-quiet" onClick={onClose}>Está bien como está</button>}
      />
    ) : (
      <DoneView
        title={s.isGym ? 'Entreno terminado' : s.done.length ? 'Lista terminada' : 'Nada más por hoy'}
        sub={s.done.length ? `${plural(exercises, s.isGym ? 'ejercicio' : 'recordatorio')} en ${formatDuration(s.minutes)}` : undefined}
        rows={[
          ...(volume?.setsCount ? [['Series', String(volume.setsCount)] as const] : []),
          ...(volume?.totalVolumeKg ? [['Peso levantado', `${volume.totalVolumeKg.toLocaleString('es-ES')} kg`] as const] : []),
          ...(s.planned ? [['Previsto', formatDuration(s.planned)] as const] : []),
          ...(s.skipped ? [['Sin hacer', String(s.skipped)] as const] : []),
        ]}
        action="Listo" onAction={onClose}
        secondary={s.done.length > 0 && <button type="button" className="btn-quiet" onClick={() => void share()}>Compartir</button>}
      >
        <BackgroundTimersBar inline />
        <InsightCard scope={['task', 'list']} />
      </DoneView>
    );
  } else if (s.rest) {
    const { rest } = s;
    const entry = rest.entry;
    view = (
      <RestView
        testId="set-rest" left={s.restLeft} total={s.restTotal} onAdjust={s.adjustRest} next={rest.next} note={rest.note}
        eyebrow={rest.kind === 'break' ? 'Pausa' : 'Descanso'}
        action={s.restLeft > 0 ? 'Saltar el descanso' : 'Seguir'} onAction={s.endRest}
      >
        {entry && (
          <>
            <p className="focus-hint">Serie {entry.set} de {tasks[entry.taskId] ? taskName(tasks[entry.taskId]) : 'antes'}</p>
            <SetFields entry={entry} step={2.5} onChange={s.editEntry} />
          </>
        )}
      </RestView>
    );
  } else if (task) {
    const after = s.isSeries && s.setNumber < s.totalSets
      ? <>Después: <b>descanso de {formatDuration(setRestSeconds(task) / 60)}</b> y serie {s.setNumber + 1}</>
      : s.next ? <>Después: <b>{taskName(s.next)}</b></> : single ? null : 'Es lo último';
    view = (
      <>
        <div className="focus-body">
          <AnimatePresence mode="wait" initial={false}>
            <motion.div key={task.id} className="focus-center" initial={{ x: 28, opacity: 0 }} animate={{ x: 0, opacity: 1 }} exit={{ x: -28, opacity: 0 }} transition={{ duration: 0.2, ease: [0.22, 1, 0.36, 1] }}>
              <h2 className="focus-title" data-testid="sequence-title">{taskName(task)}</h2>
              {s.isSeries ? (
                <div data-testid="set-indicator">
                  <p className="focus-eyebrow">Serie {s.setNumber} de {s.totalSets}</p>
                </div>
              ) : task.description && <p className="focus-note">{task.description}</p>}
              {parallel && s.duration && <p className="focus-hint">{formatDuration(s.duration.activeMinutes)} tuyos; luego va sola {formatDuration(s.duration.parallelMinutes)}</p>}
              <FocusRing left={s.left} total={s.clock.total} running={s.isRunning} onToggle={s.toggle} small={s.isSeries} label={taskName(task)} />
              {s.isSeries ? (
                <>
                  <span className="focus-dots" aria-hidden="true">{Array.from({ length: s.totalSets }, (_, i) => <span key={i} className={i + 1 < s.setNumber ? 'is-done' : i + 1 === s.setNumber ? 'is-now' : ''} />)}</span>
                  <SetFields entry={{ set: s.setNumber, kg: s.entry.kg, reps: s.entry.reps }} step={2.5} onChange={s.editSet} />
                  {s.hint && <p className="focus-hint">{s.hint}</p>}
                </>
              ) : <FocusAdjust steps={LONGER} onAdjust={s.extend} />}
            </motion.div>
          </AnimatePresence>
        </div>
        <div className="focus-dock">
          <BackgroundTimersBar inline />
          {after && <p className="focus-next" data-testid="sequence-next">{after}</p>}
          <button type="button" className="btn-primary" onClick={() => (s.isSeries ? s.completeSet() : s.complete(parallel))}>
            {s.isSeries ? `Serie ${s.setNumber} hecha` : parallel ? 'En marcha, sigo con otra cosa' : 'Hecho'}
          </button>
          <div className="focus-dock-row">
            {parallel && <button type="button" className="btn-quiet" onClick={() => s.complete()}>Ya está hecho</button>}
            {!single && s.next && <button type="button" className="btn-quiet" onClick={s.postpone}>Para luego</button>}
            {!single && <button type="button" className="btn-quiet" onClick={s.skip}>Omitir</button>}
          </div>
        </div>
      </>
    );
  }

  const sound = SOUNDS.find(([key]) => key === s.ambient)?.[1];
  const usual = Math.round(s.clock.planned / 60);
  const pick = (action: () => void) => () => { setMenu(null); action(); };
  return (
    <FocusScreen label={single ? `Concentración: ${task ? taskName(task) : title}` : title} tint={color} onExit={onClose}>
      {bar}
      {view}
      <MenuSurface open={menu !== null} onClose={() => setMenu(null)} asSheet={phone} anchorRef={more} label="Más opciones" title={task ? taskName(task) : title}>
        {menu === 'sound' ? (
          <MenuPage title="Sonido ambiente" onBack={() => setMenu('main')}>
            {SOUNDS.map(([key, name]) => <MenuItem key={key} chosen={s.ambient === key} onClick={pick(() => s.setAmbient(key))}>{name}</MenuItem>)}
          </MenuPage>
        ) : menu === 'usual' ? (
          <MenuPage title="Suele durar" onBack={() => setMenu('main')}>
            {USUAL.map((minutes) => <MenuItem key={minutes} chosen={usual === minutes} onClick={pick(() => s.changeDuration(minutes))}>{formatDuration(minutes)}</MenuItem>)}
          </MenuPage>
        ) : (
          <>
            <MenuItem icon={Headphones} opens detail={sound} onClick={() => setMenu('sound')}>Sonido ambiente</MenuItem>
            {!s.isSeries && <MenuItem icon={Clock} opens detail={formatDuration(s.clock.planned / 60)} onClick={() => setMenu('usual')}>Suele durar</MenuItem>}
            {s.isGym && task && <MenuItem icon={Repeat2} onClick={pick(() => setSwapping(true))}>Cambiar ejercicio</MenuItem>}
            {s.isGym && <MenuItem icon={Table2} onClick={pick(() => setTable(true))}>Ver todas las series</MenuItem>}
          </>
        )}
      </MenuSurface>
      <AnimatePresence>
        {swapping && task && <ExerciseSwapModal key="cambio" task={task} onClose={() => setSwapping(false)} />}
      </AnimatePresence>
      <AnimatePresence>
        {table && <Suspense key="tabla" fallback={null}><GymSession taskIds={s.live} title={title} onClose={() => setTable(false)} /></Suspense>}
      </AnimatePresence>
    </FocusScreen>
  );
}
