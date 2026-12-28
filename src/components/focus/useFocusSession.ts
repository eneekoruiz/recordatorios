import { useEffect, useMemo, useState } from 'react';
import { useAppStore } from '../../store/useAppStore';
import { useTrainingStore } from '../../store/useTrainingStore';
import { BackgroundTimers } from '../../services/BackgroundTimers';
import { HapticService } from '../../services/HapticService';
import { SoundService } from '../../services/SoundService';
import { matchesPeriod } from '../../services/TaskService';
import type { TaskItem } from '../../models/Task';
import type { PatternEvent } from '../../models/Training';
import { getEffectiveCycleId } from '../../utils/sectionRoutine';
import { previousForSet, parseRepRange, suggestLoad } from '../../utils/gymProgression';
import { isSeriesTask, seriesDone, setLogProposal, setRestSeconds, setWorkSeconds } from '../../utils/seriesTasks';
import { getTaskDuration } from '../../utils/taskDuration';
import { taskName } from '../../utils/taskName';
import { notifyRestFinished, restoreDocumentTitle, setRestCountdownTitle } from '../../utils/timerTitleNotification';
import { isVitalHabitTask } from '../../utils/vitalHabits';

export type Ambient = 'off' | 'rain' | 'waves' | 'binaural' | 'focus';

/** Kilos y repeticiones de la serie recién hecha; se guardan según se escriben. */
export interface SetEntry { taskId: string; set: number; kg?: number; reps?: number; kgHint?: number; repsHint?: number }

/**
 * Un descanso, con su hora de inicio: sigue contando aunque el móvil se bloquee.
 * `set`: entre series. `next`: antes de lo siguiente. `break`: la pausa guiada de la lista. `step`: una fila «Descanso» de la rutina.
 */
export interface Rest { kind: 'set' | 'next' | 'break' | 'step'; startedAt: number; seconds: number; added: number; next?: string; note?: string; entry?: SetEntry }

/** Una cuenta atrás que se puede parar: lo que quedaba (`left`) cuando se puso en marcha (`since`). */
interface Clock { planned: number; total: number; left: number; worked: number; since: number | null }

const newClock = (seconds: number, running: boolean): Clock => ({ planned: seconds, total: seconds, left: seconds, worked: 0, since: running ? Date.now() : null });
const running = (clock: Clock, now: number) => (clock.since === null ? 0 : Math.max(0, (now - clock.since) / 1000));
const stopped = (clock: Clock, now: number): Clock => ({ ...clock, left: clock.left - running(clock, now), worked: clock.worked + running(clock, now), since: null });
const newRest = (rest: Omit<Rest, 'startedAt' | 'added'>): Rest => ({ ...rest, startedAt: Date.now(), added: 0 });
const isToday = (iso?: string) => Boolean(iso && new Date(iso).toDateString() === new Date().toDateString());
const WARM_UP = /calentamiento|estiramiento|previo|warmup/i;

/** Apunta (o corrige) una serie de hoy. Sin kilos ni repeticiones, no apunta nada. */
function writeSet({ taskId, set, kg, reps }: SetEntry) {
  const { tasks, updateTask } = useAppStore.getState();
  const logs = tasks[taskId]?.weightLogs ?? [];
  const others = logs.filter((log) => !(log.set === set && isToday(log.date)));
  if (!kg && !reps) {
    if (others.length !== logs.length) updateTask(taskId, { weightLogs: others });
    return;
  }
  updateTask(taskId, { weightLogs: [...others, { set, weightKg: kg ?? 0, ...(reps ? { reps: Math.round(reps) } : {}), date: new Date().toISOString() }] });
}

/** Recorrer una lista (o una sola cosa) con su cuenta atrás, sus series y sus descansos. */
export function useFocusSession({ taskIds, listName, single, onFinish }: { taskIds: string[]; listName: string; single: boolean; onFinish: () => void }) {
  const tasks = useAppStore((s) => s.tasks);
  const lists = useAppStore((s) => s.lists);
  const listSections = useAppStore((s) => s.listSections);
  const cycles = useAppStore((s) => s.cycles);
  const recordEvents = useTrainingStore((s) => s.recordEvents);

  const [queue, setQueue] = useState(() => (single ? taskIds : taskIds.filter((id) => tasks[id] && !isVitalHabitTask(tasks[id]))));
  const [index, setIndex] = useState(0);
  const [doneIds, setDoneIds] = useState<string[]>([]);
  const [skipped, setSkipped] = useState(0);
  const [clock, setClock] = useState<Clock>(() => newClock(0, false));
  const [rest, setRest] = useState<Rest | null>(null);
  const [draft, setDraft] = useState<{ key: string; kg?: number; reps?: number } | null>(null);
  const [setSeconds, setSetSeconds] = useState<number[]>([]);
  const [ambient, setAmbient] = useState<Ambient>('off');
  const [startedAt] = useState(() => Date.now());
  const [endedAt, setEndedAt] = useState(startedAt);
  const [proposal, setProposal] = useState<{ taskId: string; took: number; minutes: number; planned: number } | null>(null);
  const [now, setNow] = useState(() => Date.now());

  const live = queue.filter((id) => tasks[id] && !tasks[id].deleted_at);
  const task: TaskItem | null = tasks[live[index]] ?? null;
  const next: TaskItem | null = tasks[live[index + 1]] ?? null;
  const finished = index >= live.length;
  const list = lists.find((l) => l.id === tasks[taskIds[0]]?.categoryId);
  const isGym = /gimnasio|gym|entreno/i.test(listName) || live.some((id) => tasks[id].isRest || tasks[id].weightLogs?.length);

  // ── Cuánto dura cada cosa ──
  const doneSets = (t: TaskItem) => seriesDone(t, (at) => matchesPeriod([at], getEffectiveCycleId(t, listSections, lists) || 'cycle_day', new Date(), cycles));
  const secondsOf = (t: TaskItem) => {
    if (isSeriesTask(t)) return setWorkSeconds(t);
    const minutes = t.duration && t.duration > 0 ? t.duration : useAppStore.getState().learnedDurations[t.id] || getTaskDuration(t, listSections, lists).activeMinutes || 5;
    return Math.max(10, Math.round(minutes * 60));
  };
  const minutesOf = (t: TaskItem) => {
    if (!isSeriesTask(t)) return secondsOf(t) / 60;
    const left = Math.max(1, (t.targetCount || 1) - doneSets(t));
    return (left * setWorkSeconds(t) + (left - 1) * setRestSeconds(t)) / 60;
  };
  const sum = (ids: string[]) => Math.round(ids.reduce((total, id) => total + minutesOf(tasks[id]), 0));
  const [planned] = useState(() => sum(live));
  const remaining = sum(live.slice(index));
  const duration = task ? getTaskDuration(task, listSections, lists) : null;

  // ── La serie en curso: lo de la anterior de hoy; si no, lo que toca según la última vez ──
  const isSeries = isSeriesTask(task);
  const totalSets = isSeries && task ? task.targetCount || 1 : 1;
  const setNumber = isSeries && task ? Math.min(totalSets, doneSets(task) + 1) : 1;
  const suggested = useMemo(() => {
    if (!isSeries || !task) return null;
    const suggestion = suggestLoad(task);
    const before = previousForSet(task, setNumber);
    const earlier = (task.weightLogs || []).filter((log) => isToday(log.date) && log.set < setNumber).sort((a, b) => b.set - a.set)[0];
    return {
      reason: suggestion.reason,
      kg: earlier?.weightKg ?? suggestion.weightKg ?? before?.weightKg,
      reps: earlier?.reps ?? suggestion.reps ?? before?.reps ?? parseRepRange(task)?.min,
    };
  }, [isSeries, task, setNumber]);
  const draftKey = task ? `${task.id}|${setNumber}` : '';
  const current = draft?.key === draftKey ? draft : { key: draftKey, kg: suggested?.kg || undefined, reps: suggested?.reps || undefined };

  // ── Al llegar a algo nuevo, su reloj (en pausa si antes hay un descanso) ──
  const loadKey = task ? `${index}|${task.id}` : '';
  const [loaded, setLoaded] = useState('');
  if (loadKey !== loaded) {
    setLoaded(loadKey);
    setSetSeconds([]);
    if (task?.isRest) {
      setRest(newRest({ kind: 'step', seconds: Math.max(10, Math.round((task.duration || 2) * 60)), next: next ? taskName(next) : undefined }));
    } else if (task) {
      setClock(newClock(secondsOf(task), !rest));
    }
  }

  // ── El tiempo pasa ──
  const isRunning = clock.since !== null && !rest && !finished;
  const ticking = isRunning || Boolean(rest);
  useEffect(() => {
    if (!ticking) return;
    const id = window.setInterval(() => setNow(Date.now()), 250);
    return () => window.clearInterval(id);
  }, [ticking, rest, clock]);
  const left = Math.ceil(clock.left - running(clock, now));
  const restTotal = rest ? rest.seconds + rest.added : 0;
  const restLeft = rest ? Math.ceil((rest.startedAt + restTotal * 1000 - now) / 1000) : 0;

  useEffect(() => {
    if (!isRunning || clock.since === null || clock.left <= 0) return;
    const id = window.setTimeout(() => { SoundService.playComplete(); HapticService.notification('success'); }, clock.since + clock.left * 1000 - Date.now());
    return () => window.clearTimeout(id);
  }, [isRunning, clock]);
  useEffect(() => {
    if (!rest) return;
    const id = window.setTimeout(() => { notifyRestFinished(rest.next); HapticService.notification('success'); }, Math.max(0, rest.startedAt + (rest.seconds + rest.added) * 1000 - Date.now()));
    return () => window.clearTimeout(id);
  }, [rest]);
  useEffect(() => {
    if (restLeft > 0) setRestCountdownTitle(restLeft);
  }, [restLeft]);
  useEffect(() => restoreDocumentTitle, []);

  const playing = ambient !== 'off' && isRunning && left > 0;
  useEffect(() => {
    if (!playing) return;
    SoundService.startAmbientSound(ambient);
    return () => SoundService.stopAmbientSound();
  }, [ambient, playing]);

  // ── Lo que se puede hacer ──
  const observe = (event: Omit<PatternEvent, 'id' | 'at'>) => recordEvents([{ at: Date.now(), ...event }]);
  const step = () => { setEndedAt(Date.now()); setIndex((i) => i + 1); };

  const toggle = () => {
    SoundService.playPop();
    setNow(Date.now());
    setClock((c) => (c.since === null ? { ...c, since: Date.now() } : stopped(c, Date.now())));
  };
  /** Más tiempo, solo por hoy. */
  const extend = (seconds: number) => {
    if (!task) return;
    HapticService.selection();
    observe({ scope: 'task', subjectId: task.id, type: 'task_extended', value: seconds, planned: clock.planned });
    setNow(Date.now());
    setClock((c) => {
      const at = stopped(c, Date.now());
      const more = Math.max(0, at.left) + seconds;
      return { ...at, left: more, total: Math.max(at.total, more), since: Date.now() };
    });
  };
  /** Lo que dura siempre. */
  const setUsualMinutes = (id: string, minutes: number) => {
    const { updateTask, setLearnedDuration } = useAppStore.getState();
    updateTask(id, { duration: minutes });
    setLearnedDuration(id, minutes);
  };
  const changeDuration = (minutes: number) => {
    if (!task) return;
    SoundService.playPop();
    setUsualMinutes(task.id, minutes);
    setClock(newClock(minutes * 60, true));
  };

  /** Lo que se tardó de verdad. Si se ha quedado olvidado abierto, no cuenta. */
  const measure = (seconds: number, expected: number) => (seconds > 0 && seconds <= expected * 3 ? Math.round(seconds) : 0);

  const complete = (inBackground = false) => {
    if (!task) return;
    const store = useAppStore.getState();
    const at = stopped(clock, Date.now());
    const took = measure(at.worked, at.planned);
    if (task.targetCount && task.targetCount > 1) store.updateTask(task.id, { currentCount: task.targetCount - 1 });
    if (took) store.trackTaskExecution(task.id, took);
    if (took >= 10) observe({ scope: 'task', subjectId: task.id, type: 'time_delta', value: took - at.planned, planned: at.planned });
    if (inBackground) BackgroundTimers.start(task.id, taskName(task), (duration?.parallelMinutes || 120) * 60);
    store.toggleTask(task.id);
    SoundService.playComplete();
    HapticService.notification('success');
    setClock(at);
    setDoneIds((ids) => [...ids, task.id]);
    if (single) {
      const minutes = took < 45 ? 0.5 : Math.round(took / 60);
      if (took >= 30 && Math.abs(took - at.planned) > at.planned * 0.25) setProposal({ taskId: task.id, took, minutes, planned: at.planned / 60 });
      else onFinish();
    } else if (next && !next.isRest) {
      if ((isGym || task.restDuration) && !(WARM_UP.test(task.title) && !task.restDuration)) setRest(newRest({ kind: 'next', seconds: task.restDuration || 60, next: taskName(next) }));
      else if (list?.guidedBreaks) setRest(newRest({ kind: 'break', seconds: list.breakSeconds ?? 300, next: taskName(next) }));
    }
    step();
  };

  /** Una serie: se guarda ya, con su peso, y se abre el descanso. */
  const completeSet = () => {
    if (!task) return;
    const store = useAppStore.getState();
    const at = stopped(clock, Date.now());
    const seconds = [...setSeconds, measure(at.worked, at.planned)].filter(Boolean);
    const { hint } = setLogProposal(task, setNumber);
    const entry: SetEntry = { taskId: task.id, set: setNumber, kg: current.kg, reps: current.reps, kgHint: hint?.weightKg, repsHint: hint?.reps };
    HapticService.notification('success');
    writeSet(entry);
    store.toggleTask(task.id);
    setClock(at);
    if (setNumber < totalSets) {
      SoundService.playPop();
      setSetSeconds(seconds);
      setRest(newRest({ kind: 'set', seconds: setRestSeconds(task), next: `serie ${setNumber + 1} de ${totalSets}`, entry }));
      return;
    }
    SoundService.playComplete();
    if (seconds.length) store.trackTaskExecution(task.id, Math.round(seconds.reduce((a, b) => a + b, 0) / seconds.length));
    setDoneIds((ids) => [...ids, task.id]);
    if (next && !next.isRest) setRest(newRest({ kind: 'next', seconds: setRestSeconds(task), next: taskName(next), entry }));
    step();
    if (single) onFinish();
  };

  const editEntry = (patch: { kg?: number; reps?: number }) => {
    if (!rest?.entry) return;
    const entry = { ...rest.entry, ...patch };
    writeSet(entry);
    setRest({ ...rest, entry });
  };
  const adjustRest = (seconds: number) => {
    HapticService.selection();
    setNow(Date.now());
    setRest((r) => r && { ...r, added: Math.max(Math.round((Date.now() - r.startedAt) / 1000) - r.seconds, r.added + seconds) });
  };
  const endRest = () => {
    if (!rest) return;
    SoundService.playPop();
    restoreDocumentTitle();
    if (rest.kind === 'break' && list) {
      const taken = Math.round((Date.now() - rest.startedAt) / 1000);
      const delta = taken - rest.seconds;
      const type = taken < rest.seconds * 0.8 ? 'rest_skipped' : delta >= 15 || rest.added > 0 ? 'rest_extended' : delta <= -15 ? 'rest_shortened' : 'rest_ok';
      observe({ scope: 'list', subjectId: list.id, type, value: delta, planned: rest.seconds });
    }
    setRest(null);
    setNow(Date.now());
    if (rest.kind === 'step' && task) {
      useAppStore.getState().toggleTask(task.id);
      step();
    } else if (rest.kind === 'set' && task) {
      setClock(newClock(secondsOf(task), true));
    } else {
      setClock((c) => ({ ...c, since: Date.now() }));
    }
  };

  const skip = () => {
    if (!task) return;
    HapticService.selection();
    SoundService.playPop();
    observe({ scope: 'task', subjectId: task.id, type: 'task_skipped' });
    setSkipped((n) => n + 1);
    step();
  };
  /** Al final de la cola: vuelve a salir cuando acabe lo demás. */
  const postpone = () => {
    if (!task) return;
    HapticService.selection();
    SoundService.playPop();
    observe({ scope: 'task', subjectId: task.id, type: 'task_postponed' });
    setQueue((ids) => [...ids.filter((id) => id !== task.id), task.id]);
  };

  return {
    task, next, list, finished, isGym, isSeries, totalSets, setNumber, duration,
    position: index + 1, count: live.length, remaining, planned, live,
    clock, left, isRunning, toggle, extend, changeDuration,
    entry: current, hint: suggested?.reason, editSet: (patch: { kg?: number; reps?: number }) => setDraft({ ...current, ...patch, key: draftKey }),
    rest, restLeft, restTotal, adjustRest, endRest, editEntry,
    complete, completeSet, skip, postpone,
    ambient, setAmbient,
    done: doneIds.filter((id) => tasks[id]), skipped, minutes: Math.max(1, Math.round((endedAt - startedAt) / 60000)),
    proposal, setUsualMinutes,
  };
}
