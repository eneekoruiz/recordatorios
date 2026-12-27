import { useState } from 'react';
import { Plus, Trash2 } from 'lucide-react';
import type { TaskWeightLog } from '../../../models/Task';
import { formatDuration } from '../../../utils/taskDuration';
import { getExerciseAlternatives, GYM_EXERCISE_CATALOG } from '../../../utils/gymExercises';
import type { TaskForm } from '../../../utils/taskForm';
import { DurationRow } from '../../ui/DurationRow';
import { FormGroup, SelectRow, StepperRow } from '../../ui/FormRows';

const REST = [1, 1.5, 2, 2.5, 3, 4];

/** Un ejercicio: series, lo que dura cada una, el descanso y los pesos apuntados. */
export function GymGroup({ form, set, logs }: { form: TaskForm; set: (patch: Partial<TaskForm>) => void; logs: TaskWeightLog[] }) {
  const [weight, setWeight] = useState('');
  const [reps, setReps] = useState('');
  const sets = form.targetCount ?? 1;
  const work = form.duration || 1;
  const rest = (form.restDuration ?? 90) / 60;
  const { found, alternatives } = getExerciseAlternatives(form.title);

  const swap = (name: string) => {
    const known = GYM_EXERCISE_CATALOG.find((e) => e.name.toLowerCase() === name.toLowerCase() || e.synonyms.includes(name.toLowerCase()));
    const alternative = alternatives.find((a) => a.name === name);
    set({
      title: name,
      notes: form.notes || (alternative ? `${alternative.equipment}: ${alternative.note}` : ''),
      ...(known ? { targetCount: form.targetCount ?? known.defaultSets, duration: form.duration ?? known.defaultWorkMinutes, restDuration: form.restDuration ?? known.defaultRestSeconds } : null),
    });
  };
  const addLog = () => {
    const weightKg = Number(weight.replace(',', '.'));
    if (!(weightKg > 0)) return;
    set({ weightLogs: [...logs, { set: logs.length + 1, weightKg, reps: Number(reps) || undefined, date: new Date().toISOString() }] });
    setWeight(''); setReps('');
  };
  const from = Math.max(0, logs.length - 8);

  return (
    <>
      <FormGroup title="Ejercicio" note={sets > 1 ? `En total, unos ${formatDuration(Math.round(sets * work + (sets - 1) * rest))} contando los descansos.` : undefined}>
        <StepperRow title="Series" value={sets} min={1} max={20} onChange={(n) => set({ targetCount: n > 1 ? n : undefined })} />
        <DurationRow id="campo-duration" title="Cada serie" value={form.duration || undefined} empty="1 min" presets={[1, 1.5, 2, 3]} onChange={(duration) => set({ duration })} />
        {sets > 1 && <DurationRow title="Descanso" value={rest} empty="90 s" presets={REST} onChange={(minutes) => set({ restDuration: minutes ? Math.round(minutes * 60) : undefined })} />}
        {found && alternatives.length > 0 && (
          <SelectRow title="Cambiarlo por otro" placeholder="Elegir" value={undefined} options={alternatives.map((a) => ({ value: a.name, label: a.name }))} onChange={swap} />
        )}
      </FormGroup>
      <FormGroup title="Pesos">
        {logs.slice(from).map((log, i) => (
          <div key={`${log.date}-${from + i}`} className="form-row">
            <span className="form-row-text"><span className="form-row-title">{log.weightKg} kg{log.reps ? ` × ${log.reps}` : ''}</span></span>
            <span className="form-row-value">{log.date ? new Date(log.date).toLocaleDateString('es-ES', { day: 'numeric', month: 'short' }) : `Serie ${log.set}`}</span>
            <button type="button" className="form-row-icon-btn" aria-label={`Quitar ${log.weightKg} kg`} onClick={() => set({ weightLogs: logs.filter((_, j) => j !== from + i) })}><Trash2 size={17} /></button>
          </div>
        ))}
        <div className="form-row weight-add">
          <input type="text" inputMode="decimal" value={weight} placeholder="Kilos" aria-label="Kilos" onChange={(e) => setWeight(e.target.value.replace(/[^\d.,]/g, ''))} onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); addLog(); } }} />
          <input type="text" inputMode="numeric" value={reps} placeholder="Repeticiones" aria-label="Repeticiones" onChange={(e) => setReps(e.target.value.replace(/\D/g, ''))} onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); addLog(); } }} />
          <button type="button" className="form-row-icon-btn is-accent" aria-label="Apuntar peso" disabled={!weight} onClick={addLog}><Plus size={19} strokeWidth={2.4} /></button>
        </div>
      </FormGroup>
    </>
  );
}
