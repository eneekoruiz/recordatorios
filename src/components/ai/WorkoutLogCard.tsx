import { motion } from 'framer-motion';
import { Check, Dumbbell } from 'lucide-react';
import type { CustomList, TaskItem } from '../../models/Task';
import { describeSets, findGymTask, type WorkoutLog } from '../../utils/workoutLog';

interface Props {
  log: WorkoutLog;
  tasks: Record<string, TaskItem>;
  lists: CustomList[];
  onToggle: (index: number) => void;
  onApply: () => void;
}

function workoutDayLabel(iso?: string): string {
  if (!iso) return 'hoy';
  const day = new Date(iso);
  return day.toDateString() === new Date().toDateString()
    ? 'hoy'
    : day.toLocaleDateString('es-ES', { weekday: 'long', day: 'numeric', month: 'long' });
}

/** Tarjeta de confirmación de un entreno contado al asistente: un ejercicio por fila, con sus
 *  series, y a qué ejercicio de la rutina se va a apuntar (o «Qué he hecho» si no está en ninguna). */
export function WorkoutLogCard({ log, tasks, lists, onToggle, onApply }: Props) {
  const selected = log.entries.filter(e => e.selected !== false).length;
  const dayLabel = workoutDayLabel(log.date);

  return (
    <motion.div
      initial={{ opacity: 0, y: 10 }}
      animate={{ opacity: 1, y: 0 }}
      className="ai-workout-card"
      data-testid="ai-workout-card"
    >
      <div className="ai-workout-head">
        <span className="ai-workout-icon"><Dumbbell size={15} /></span>
        <span className="ai-workout-title">Entreno de {dayLabel}</span>
        <span className="ai-workout-count">{log.entries.length} {log.entries.length === 1 ? 'ejercicio' : 'ejercicios'}</span>
      </div>

      <div className="ai-workout-rows">
        {log.entries.map((e, i) => {
          const match = findGymTask(e, tasks, lists);
          const on = e.selected !== false;
          return (
            <div
              key={`${e.exercise}-${i}`}
              className="ai-card-row ai-workout-row"
              role="checkbox"
              aria-checked={on}
              tabIndex={0}
              onClick={() => onToggle(i)}
              onKeyDown={ev => { if (ev.key === ' ' || ev.key === 'Enter') { ev.preventDefault(); onToggle(i); } }}
            >
              <span className={`ai-workout-check${on ? ' is-on' : ''}`}>{on && <Check size={12} color="white" />}</span>
              <span className="ai-workout-body">
                <span className="ai-workout-name">{match ? match.title : e.exercise}</span>
                <span className="ai-workout-sets">{describeSets(e.sets)}</span>
                <span className="ai-workout-dest">{match ? 'En tu rutina' : 'No está en tus rutinas · va a «Qué he hecho»'}</span>
                {e.notes && <span className="ai-workout-note">{e.notes}</span>}
              </span>
            </div>
          );
        })}
      </div>

      <button type="button" className="ai-workout-apply" data-testid="ai-workout-apply" disabled={selected === 0} onClick={onApply}>
        Apuntar entreno{selected !== log.entries.length ? ` (${selected})` : ''}
      </button>
    </motion.div>
  );
}
