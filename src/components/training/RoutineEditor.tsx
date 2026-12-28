import { Fragment, useMemo, useState } from 'react';
import { AnimatePresence } from 'framer-motion';
import { ArrowDown, ArrowUp, Plus, Search, Trash2 } from 'lucide-react';
import type { PlannedExercise, Routine, TrainingDay } from '../../models/Training';
import { EXERCISE_LIBRARY, MUSCLE_LABELS, alternativesFor, getExercise } from '../../data/exerciseLibrary';
import { newId, plannedFrom } from '../../data/routineTemplates';
import { fmtDuration } from '../../utils/patternEngine';
import { FormSheet } from '../ui/FormSheet';
import { FormGroup, LinkRow, StepperRow, TextRow } from '../ui/FormRows';

/** «glúteos, isquios y core» */
const list = new Intl.ListFormat('es', { type: 'conjunction' });
const summary = (e: PlannedExercise) => `${e.sets} × ${e.repMin}–${e.repMax} · descanso ${fmtDuration(e.restSec)}`;

function about(e: PlannedExercise) {
  const def = getExercise(e.exerciseId);
  if (!def) return null;
  const also = list.format(def.secondary.map((m) => MUSCLE_LABELS[m].toLowerCase()));
  const others = alternativesFor(e.exerciseId, e.alternativeIds).slice(0, 4).map((a) => a.name).join(', ');
  return `${MUSCLE_LABELS[def.primary]}${also && `, y algo de ${also}`}.${others && ` Si está ocupado: ${others}.`}`;
}

/** Editor de una rutina: nombre, días y ejercicios. Los cambios se aplican al pulsar «Listo». */
export function RoutineEditor({ routine, onSave, onClose }: { routine: Routine; onSave: (r: Routine) => void; onClose: () => void }) {
  const [draft, setDraft] = useState<Routine>(() => structuredClone(routine));
  const [dayIndex, setDayIndex] = useState(0);
  const [openId, setOpenId] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const [query, setQuery] = useState('');
  const day = draft.days[Math.min(dayIndex, draft.days.length - 1)];

  const patchDay = (fn: (d: TrainingDay) => TrainingDay) =>
    setDraft((r) => ({ ...r, days: r.days.map((d) => (d.id === day.id ? fn(d) : d)) }));
  const patchExercise = (id: string, patch: Partial<PlannedExercise>) =>
    patchDay((d) => ({ ...d, exercises: d.exercises.map((e) => (e.id === id ? { ...e, ...patch } : e)) }));
  const move = (index: number, delta: number) =>
    patchDay((d) => {
      const list = [...d.exercises];
      const target = index + delta;
      if (target < 0 || target >= list.length) return d;
      [list[index], list[target]] = [list[target], list[index]];
      return { ...d, exercises: list };
    });
  const addDay = () => {
    setDraft({ ...draft, days: [...draft.days, { id: newId('day'), name: `Día ${draft.days.length + 1}`, exercises: [] }] });
    setDayIndex(draft.days.length);
    setOpenId(null);
  };
  const removeDay = () => {
    setDraft({ ...draft, days: draft.days.filter((d) => d.id !== day.id) });
    setDayIndex(0);
  };
  const add = (exercise: PlannedExercise) => {
    patchDay((d) => ({ ...d, exercises: [...d.exercises, exercise] }));
    setAdding(false);
    setQuery('');
  };

  const wanted = query.trim();
  const results = useMemo(() => {
    const q = wanted.toLowerCase();
    return EXERCISE_LIBRARY.filter((e) => !q || e.name.toLowerCase().includes(q) || MUSCLE_LABELS[e.primary].toLowerCase().includes(q)).slice(0, 40);
  }, [wanted]);

  return (
    <>
      <FormSheet
        key="editor" title="Editar rutina" tint="#ff6b35" onClose={onClose}
        onConfirm={() => onSave({ ...draft, name: draft.name.trim() || 'Mi rutina', nextDayIndex: Math.min(draft.nextDayIndex, Math.max(0, draft.days.length - 1)) })}
      >
        <FormGroup><TextRow title="Nombre" value={draft.name} maxLength={60} onChange={(name) => setDraft({ ...draft, name })} /></FormGroup>

        <div className="routine-days" role="group" aria-label="Días">
          {draft.days.map((d, i) => (
            <button key={d.id} type="button" className="form-chip" aria-pressed={d.id === day?.id} onClick={() => { setDayIndex(i); setOpenId(null); }}>{d.name}</button>
          ))}
          <button type="button" className="form-chip" onClick={addDay} aria-label="Añadir día"><Plus size={16} aria-hidden="true" /></button>
        </div>

        {day && (
          <>
            <FormGroup><TextRow title="Nombre del día" value={day.name} maxLength={40} onChange={(name) => patchDay((d) => ({ ...d, name }))} /></FormGroup>
            <FormGroup title="Ejercicios">
              {day.exercises.map((e, i) => (
                <Fragment key={e.id}>
                  <LinkRow title={e.name} sub={summary(e)} open={openId === e.id} onClick={() => setOpenId(openId === e.id ? null : e.id)} />
                  {openId === e.id && (
                    <div className="routine-exercise">
                      {about(e) && <p className="routine-about">{about(e)}</p>}
                      <StepperRow title="Series" value={e.sets} min={1} max={12} onChange={(sets) => patchExercise(e.id, { sets })} />
                      <StepperRow title="Repeticiones, de" value={e.repMin} min={1} max={50} onChange={(repMin) => patchExercise(e.id, { repMin, repMax: Math.max(e.repMax, repMin) })} />
                      <StepperRow title="Repeticiones, a" value={e.repMax} min={e.repMin} max={50} onChange={(repMax) => patchExercise(e.id, { repMax })} />
                      <StepperRow title="Repeticiones que te sobran" value={e.rir ?? 0} max={5} onChange={(rir) => patchExercise(e.id, { rir })} />
                      <StepperRow title="Descanso entre series" value={e.restSec} min={15} max={900} step={15} format={fmtDuration} onChange={(restSec) => patchExercise(e.id, { restSec })} />
                      <StepperRow title="Descanso al cambiar" value={e.transitionRestSec} max={900} step={15} format={fmtDuration} onChange={(transitionRestSec) => patchExercise(e.id, { transitionRestSec })} />
                      <div className="form-row routine-actions">
                        <button type="button" className="form-chip" onClick={() => move(i, -1)} disabled={i === 0}><ArrowUp size={16} aria-hidden="true" /> Subir</button>
                        <button type="button" className="form-chip" onClick={() => move(i, 1)} disabled={i === day.exercises.length - 1}><ArrowDown size={16} aria-hidden="true" /> Bajar</button>
                        <button type="button" className="form-chip is-danger" onClick={() => patchDay((d) => ({ ...d, exercises: d.exercises.filter((x) => x.id !== e.id) }))}><Trash2 size={16} aria-hidden="true" /> Quitar</button>
                      </div>
                    </div>
                  )}
                </Fragment>
              ))}
              <button type="button" className="form-row is-action" onClick={() => setAdding(true)}>
                <span className="form-row-icon"><Plus size={20} /></span><span className="form-row-text">Añadir ejercicio</span>
              </button>
            </FormGroup>
            {draft.days.length > 1 && <FormGroup><LinkRow title={`Quitar «${day.name}»`} danger onClick={removeDay} /></FormGroup>}
          </>
        )}
      </FormSheet>
      <AnimatePresence>
        {adding && (
          <FormSheet
            key="anadir" title="Añadir ejercicio" onClose={() => setAdding(false)}
            header={(
              <label className="menu-search is-field">
                <Search size={16} aria-hidden="true" />
                <input type="search" autoFocus placeholder="Nombre o músculo" aria-label="Buscar ejercicio" value={query} onChange={(e) => setQuery(e.target.value)} />
              </label>
            )}
          >
            <FormGroup>
              {results.map((def) => <LinkRow key={def.id} title={def.name} value={MUSCLE_LABELS[def.primary]} onClick={() => add(plannedFrom(def.id))} />)}
              {wanted && !results.some((r) => r.name.toLowerCase() === wanted.toLowerCase()) && (
                <button type="button" className="form-row is-action" onClick={() => add(plannedFrom(newId('custom'), { name: wanted }))}>
                  <span className="form-row-icon"><Plus size={20} /></span><span className="form-row-text">Crear «{wanted}»</span>
                </button>
              )}
            </FormGroup>
          </FormSheet>
        )}
      </AnimatePresence>
    </>
  );
}
