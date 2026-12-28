import { useEffect, useMemo, useReducer, useRef, useState } from 'react';
import { Play, Save, Trash2, Trophy } from 'lucide-react';
import type { Routine, SessionState, TrainingDay } from '../../models/Training';
import { useTrainingStore } from '../../store/useTrainingStore';
import { createSession, currentExercise, finalizeSession, reduceSession, restRemainingSec, swapOptions } from '../../utils/sessionMachine';
import { EQUIPMENT_LABELS } from '../../data/exerciseLibrary';
import { applyDeload, estimate1RM, lastPerformance, suggestNextLoad } from '../../utils/strength';
import { fmtDuration } from '../../utils/patternEngine';
import { HapticService } from '../../services/HapticService';
import { SoundService } from '../../services/SoundService';
import { MenuDivider, MenuItem, MenuSurface } from '../ui/MenuSurface';
import { useMediaQuery } from '../../hooks/useMediaQuery';
import { useWakeLock } from '../../hooks/useWakeLock';
import { plural } from '../../utils/format';
import { DoneView, FocusBar, FocusScreen, RestView } from '../focus/FocusParts';
import { Stepper } from '../ui/Stepper';

const TINT = '#ff6b35';
const fmtKg = (n: number) => `${Number.isInteger(n) ? n : n.toFixed(1).replace('.', ',')} kg`;

/**
 * Modo entrenamiento: una serie a la vez. Serie → descanso (cuenta atrás con +30 s / −15 s / saltar) →
 * siguiente serie, y descanso de transición entre ejercicios. Todo pasa por `reduceSession` (puro).
 */
export function TrainingSession({ routine, day, resume, onClose }: { routine: Routine; day: TrainingDay; resume?: SessionState | null; onClose: () => void }) {
  const sessions = useTrainingStore((s) => s.sessions);
  const setActive = useTrainingStore((s) => s.setActiveSession);
  const finish = useTrainingStore((s) => s.finishSession);
  const [state, dispatch] = useReducer(reduceSession, undefined, () =>
    resume ?? createSession(routine.id, routine.name, routine.deload ? applyDeload(day) : day, Date.now()));
  const [now, setNow] = useState(() => Date.now());
  const [swapOpen, setSwapOpen] = useState(false);
  const [confirmExit, setConfirmExit] = useState(false);
  const beeped = useRef<string | null>(null);
  const phone = useMediaQuery('(max-width: 768px)');
  const swapButton = useRef<HTMLButtonElement>(null);
  const exitButton = useRef<HTMLButtonElement>(null);

  // La sesión se guarda en cada paso: si se cierra la app, se puede retomar.
  useEffect(() => { setActive(state.status === 'COMPLETED' ? null : state); }, [state, setActive]);
  useEffect(() => {
    if (state.status !== 'RESTING' && state.status !== 'EXERCISE_TRANSITION') return;
    const id = window.setInterval(() => setNow(Date.now()), 250);
    return () => window.clearInterval(id);
  }, [state.status]);

  const ex = currentExercise(state);
  const remaining = restRemainingSec(state, now);
  // Sonido y vibración una vez al llegar a cero.
  useEffect(() => {
    if ((state.status === 'RESTING' || state.status === 'EXERCISE_TRANSITION') && remaining <= 0 && beeped.current !== String(state.restStartedAt)) {
      beeped.current = String(state.restStartedAt);
      SoundService.playComplete();
      HapticService.notification('success');
    }
  }, [remaining, state.status, state.restStartedAt]);

  // Valores iniciales de la serie: lo propuesto por la sobrecarga progresiva, o lo último que se hizo.
  const exKey = ex ? `${state.exerciseIndex}-${state.setIndex}-${ex.exerciseId}` : '';
  const suggestion = useMemo(() => (ex ? suggestNextLoad(ex, sessions) : null), [ex, sessions]);
  const last = useMemo(() => (ex ? lastPerformance(ex.exerciseId, sessions) : null), [ex, sessions]);
  const previousInSession = [...state.sets].reverse().find((s) => s.exerciseInstanceId === ex?.id);
  const [weight, setWeight] = useState(0);
  const [reps, setReps] = useState(0);
  const [rir, setRir] = useState<number | undefined>(undefined);
  const [inputsKey, setInputsKey] = useState('');
  if (ex && inputsKey !== exKey) {
    setInputsKey(exKey);
    setWeight(previousInSession?.weightKg ?? suggestion?.weightKg ?? last?.weightKg ?? 0);
    setReps(previousInSession?.reps ?? Math.min(ex.repMax, Math.max(ex.repMin, last?.reps ?? ex.repMin)));
    setRir(undefined);
  }

  const next = state.day.exercises[state.exerciseIndex + (state.status === 'IN_SET' ? 1 : 0)];
  const doneSets = state.sets.length;
  const totalSets = state.day.exercises.reduce((n, e) => n + e.sets, 0);

  const exit = () => { setActive(state.status === 'COMPLETED' ? null : state); onClose(); };

  const resting = state.status === 'RESTING' || state.status === 'EXERCISE_TRANSITION';
  useWakeLock(state.status !== 'COMPLETED');

  // ── Al terminar ──
  if (state.status === 'COMPLETED') {
    const log = finalizeSession(state, sessions, 'preview');
    const discard = () => { setActive(null); onClose(); };
    return (
      <FocusScreen label="Entrenamiento terminado" tint={TINT} onExit={exit}>
        <DoneView
          title="Entreno terminado" sub={`${state.day.name}, ${fmtDuration(log.durationSec)}`}
          rows={[['Series', String(state.sets.length)], ['Peso levantado', `${log.tonnageKg.toLocaleString('es-ES')} kg`]]}
          action="Guardar" onAction={() => { finish(state); onClose(); }}
          secondary={<button type="button" className="btn-quiet" onClick={discard}>Descartar</button>}
        >
          {log.prs.length > 0 && (
            <ul className="focus-rows" aria-label="Récords">
              {log.prs.map((p) => (
                <li key={p.exerciseId} className="is-record">
                  <Trophy size={18} aria-hidden="true" />
                  {p.exerciseName}: {p.kind === 'weight' ? fmtKg(p.value) : `1RM estimado de ${fmtKg(p.value)}`}, antes {fmtKg(p.previous)}
                </li>
              ))}
            </ul>
          )}
          <textarea
            className="focus-notes" aria-label="Notas de la sesión" value={state.notes} rows={3} placeholder="Notas: cómo fue, molestias, sensaciones…"
            onChange={(e) => dispatch({ type: 'SET_NOTES', notes: e.target.value })}
          />
        </DoneView>
      </FocusScreen>
    );
  }

  const deload = routine.deload ? ', descarga' : '';
  return (
    <FocusScreen label="Entrenamiento en curso" tint={TINT} onExit={() => setConfirmExit(true)}>
      <FocusBar
        title={state.day.name} share={doneSets / Math.max(1, totalSets)} exitLabel="Salir del entrenamiento" exitRef={exitButton} onExit={() => setConfirmExit(true)}
        sub={state.status === 'READY' ? undefined : `${Math.min(doneSets + (resting ? 0 : 1), totalSets)} de ${totalSets} series${deload}`}
      />

      {state.status === 'READY' && (
        <>
          <div className="focus-body">
            <div className="focus-center">
              <h2 className="focus-title">{state.day.name}</h2>
              <p className="focus-note">{plural(state.day.exercises.length, 'ejercicio')}, {totalSets} series{routine.deload ? ' (semana de descarga)' : ''}</p>
              <ol className="focus-rows">{state.day.exercises.map((e) => <li key={e.id}><span>{e.name}</span><span>{e.sets} × {e.repMin}–{e.repMax}</span></li>)}</ol>
            </div>
          </div>
          <div className="focus-dock"><button type="button" className="btn-primary" onClick={() => dispatch({ type: 'START', now: Date.now() })}>Empezar</button></div>
        </>
      )}

      {state.status === 'IN_SET' && ex && (
        <>
          <div className="focus-body">
            <div className="focus-center">
              <p className="focus-eyebrow">Serie {state.setIndex + 1} de {ex.sets}</p>
              <h2 className="focus-title">{ex.name}</h2>
              <p className="focus-note">De {ex.repMin} a {ex.repMax} repeticiones{ex.rir !== undefined ? `, dejando ${ex.rir}` : ''}</p>
              {suggestion && !previousInSession ? <p className="focus-hint">{suggestion.reason}</p> : last && <p className="focus-hint">La última vez: {fmtKg(last.weightKg)} × {last.reps}</p>}
              <div className="focus-stack">
                <Stepper label="Peso" value={weight} onChange={(kg) => setWeight(kg ?? 0)} step={2.5} />
                <Stepper label="Repeticiones" value={reps} onChange={(n) => setReps(n ?? 0)} />
              </div>
              <div className="focus-rir" role="radiogroup" aria-label="Repeticiones en reserva">
                <span>Te sobraban</span>
                {[0, 1, 2, 3, 4].map((n) => (
                  <button key={n} type="button" role="radio" aria-checked={rir === n} onClick={() => setRir(rir === n ? undefined : n)}>{n === 4 ? '4+' : n}</button>
                ))}
              </div>
              {weight > 0 && reps > 0 && <p className="focus-hint">Con una sola repetición levantarías unos {fmtKg(Math.round(estimate1RM(weight, reps) * 2) / 2)}</p>}
            </div>
          </div>
          <div className="focus-dock">
            <button type="button" className="btn-primary" onClick={() => { HapticService.impact('light'); dispatch({ type: 'LOG_SET', now: Date.now(), weightKg: weight, reps, rir }); }}>Serie hecha</button>
            <div className="focus-dock-row">
              <button ref={swapButton} type="button" className="btn-quiet" onClick={() => setSwapOpen(true)}>Cambiar ejercicio</button>
              <button type="button" className="btn-quiet" onClick={() => dispatch({ type: 'FINISH', now: Date.now() })}>Terminar</button>
            </div>
          </div>
        </>
      )}

      {resting && (
        <RestView
          eyebrow={state.status === 'EXERCISE_TRANSITION' ? 'Descanso antes del siguiente ejercicio' : 'Descanso'}
          left={remaining} total={state.restPlannedSec + state.restAdjustSec} onAdjust={(deltaSec) => dispatch({ type: 'ADJUST_REST', deltaSec })}
          next={state.status === 'EXERCISE_TRANSITION' && next ? next.name : ex?.name}
          note={state.status === 'EXERCISE_TRANSITION' && next ? `serie 1 de ${next.sets}` : `serie ${state.setIndex + 2} de ${ex?.sets}`}
          action={remaining > 0 ? 'Saltar el descanso' : 'Seguir'} onAction={() => dispatch({ type: remaining > 0 ? 'SKIP_REST' : 'REST_DONE', now: Date.now() })}
          secondary={<button type="button" className="btn-quiet" onClick={() => dispatch({ type: 'FINISH', now: Date.now() })}>Terminar el entreno</button>}
        />
      )}

      <MenuSurface open={swapOpen} onClose={() => setSwapOpen(false)} asSheet={phone} anchorRef={swapButton} label="Cambiar ejercicio" title={`En lugar de ${ex?.name ?? ''}`} width={320}>
        {swapOptions(state).map((alt) => (
          <MenuItem key={alt.id} detail={EQUIPMENT_LABELS[alt.equipment]} onClick={() => { dispatch({ type: 'SWAP_EXERCISE', exerciseId: alt.id }); setSwapOpen(false); }}>{alt.name}</MenuItem>
        ))}
        {swapOptions(state).length === 0 && <p className="menu-empty">No hay equivalentes para este ejercicio.</p>}
      </MenuSurface>
      <MenuSurface open={confirmExit} onClose={() => setConfirmExit(false)} asSheet={phone} anchorRef={exitButton} label="Salir del entrenamiento" title="¿Salir del entrenamiento?" width={300}>
        <MenuItem icon={Save} onClick={exit}>Salir y guardar el progreso</MenuItem>
        <MenuItem icon={Play} onClick={() => setConfirmExit(false)}>Seguir entrenando</MenuItem>
        <MenuDivider />
        <MenuItem icon={Trash2} danger onClick={() => { setActive(null); onClose(); }}>Descartar el entrenamiento</MenuItem>
      </MenuSurface>
    </FocusScreen>
  );
}
