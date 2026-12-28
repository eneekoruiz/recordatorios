import type { ReactNode } from 'react';
import { motion } from 'framer-motion';
import { Check } from 'lucide-react';
import type { ProposedBatch } from '../../services/AIService';
import type { CustomList, TaskItem } from '../../models/Task';
import { describeRepeat } from '../../utils/aiIntent';
import { dueTime } from '../../utils/dueTime';
import { capitalize, formatEuro, plural } from '../../utils/format';
import { describeSets, findGymTask, type WorkoutLog } from '../../utils/workoutLog';
import { FormGroup, TextRow } from '../ui/FormRows';

/** Lo que el asistente propone: unas filas que se pueden quitar y un botón que lo hace. Nada cambia hasta pulsarlo. */

type Tasks = ProposedBatch['tasks'];
type Updates = NonNullable<ProposedBatch['taskUpdates']>;
type Grouping = NonNullable<ProposedBatch['action']>;

const isOn = (item: { selected?: boolean }) => Boolean(item.selected);
const joined = (...parts: (string | false | null | undefined)[]) => parts.filter(Boolean).join(' · ');
const day = (iso: string) => new Date(iso).toLocaleDateString('es-ES', { weekday: 'short', day: 'numeric', month: 'short' });
const MOMENT = { morning: 'Por la mañana', afternoon: 'Por la tarde', night: 'Por la noche' } as Record<string, string>;

/** Una propuesta, con marca cuando hay varias entre las que elegir. */
function PickRow({ on, onToggle, title, sub, danger }: { on?: boolean; onToggle?: () => void; title: string; sub?: ReactNode; danger?: boolean }) {
  const text = (
    <span className="form-row-text">
      <span className="form-row-title">{title}</span>
      {sub && <span className="form-row-sub" data-danger={danger || undefined}>{sub}</span>}
    </span>
  );
  if (!onToggle) return <div className="form-row">{text}</div>;
  return (
    <button type="button" role="checkbox" aria-checked={on} className="form-row chat-pick" onClick={onToggle}>
      <span className="manage-check" data-on={on || undefined} aria-hidden="true">{on && <Check size={14} strokeWidth={3.2} />}</span>
      {text}
    </button>
  );
}

function Proposal({ title, all, onAll, confirm, disabled, onConfirm, testId, children }: {
  title?: string;
  /** Con varias, un botón para quedarse con todas o con ninguna. */
  all?: boolean;
  onAll?: () => void;
  confirm: string;
  disabled: boolean;
  onConfirm: () => void;
  testId?: string;
  children: ReactNode;
}) {
  return (
    <motion.div className="chat-card" initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.24, ease: [0.16, 1, 0.3, 1] }}>
      <FormGroup title={title} action={onAll && <button type="button" className="chat-all" onClick={onAll}>{all ? 'Ninguno' : 'Todos'}</button>}>{children}</FormGroup>
      <button type="button" className="chat-confirm" data-testid={testId} disabled={disabled} onClick={onConfirm}>{confirm}</button>
    </motion.div>
  );
}

export function NewTasksProposal({ tasks, newList, onToggle, onToggleAll, onAdd }: { tasks: Tasks; newList?: string; onToggle: (id: string) => void; onToggleAll: () => void; onAdd: () => void }) {
  const several = tasks.length > 1;
  const chosen = tasks.filter(isOn).length;
  // Si van todas a la misma lista, se dice una vez arriba y no en cada fila.
  const lists = new Set(tasks.map((t) => t.listName || 'Bandeja de entrada'));
  const sameList = several && lists.size === 1 ? [...lists][0] : undefined;
  const memories = tasks[0]?.listId === 'que_he_hecho' || tasks[0]?.listName?.toLowerCase().includes('qué he hecho');
  return (
    <Proposal
      title={newList ? `Nueva lista: ${newList}` : sameList ?? (several ? `${chosen} de ${tasks.length}` : undefined)}
      all={tasks.every(isOn)} onAll={several ? onToggleAll : undefined}
      confirm={memories ? `Apuntar en Qué he hecho${several ? ` (${chosen})` : ''}` : several ? `Añadir ${chosen}` : 'Añadir'}
      disabled={!chosen} onConfirm={onAdd} testId="ai-import-all-btn"
    >
      {tasks.map((t) => (
        <PickRow
          key={t.id} title={t.title} on={isOn(t)} onToggle={several ? () => onToggle(t.id) : undefined}
          sub={joined(
            !sameList && (t.listName || 'Bandeja de entrada'), t.sectionName, capitalize(describeRepeat(t.cycle, t.targetCount) || ''),
            t.dueDate && [day(t.dueDate), dueTime(t)].filter(Boolean).join(', '), t.timeOfDay && MOMENT[t.timeOfDay],
            t.price !== undefined && formatEuro(Number(t.price)), t.priority === 'high' ? 'Urgente' : t.priority === 'medium' && 'Prioridad media',
            !!t.people?.length && `Con ${t.people.join(' y ')}`, t.locationName && `En ${t.locationName}`,
          )}
        />
      ))}
    </Proposal>
  );
}

export function ChangesProposal({ updates, onToggle, onToggleAll, onApply }: { updates: Updates; onToggle: (id: string) => void; onToggleAll: () => void; onApply: () => void }) {
  const chosen = updates.filter(isOn);
  const verb = chosen.length > 0 && chosen.every((u) => u.deleted) ? 'Eliminar' : chosen.length > 0 && chosen.every((u) => u.status === 'completed' && !u.newTitle) ? 'Completar' : 'Aplicar';
  return (
    <Proposal
      title={updates.length > 1 ? `${chosen.length} de ${updates.length}` : undefined} all={updates.every(isOn)} onAll={updates.length > 1 ? onToggleAll : undefined}
      confirm={`${verb} ${verb === 'Aplicar' ? plural(chosen.length, 'cambio') : chosen.length}`} disabled={!chosen.length} onConfirm={onApply}
    >
      {updates.map((u) => (
        <PickRow
          key={u.taskId} title={u.originalTitle} on={isOn(u)} onToggle={() => onToggle(u.taskId)} danger={u.deleted}
          sub={joined(
            u.deleted && 'Eliminar', u.status === 'completed' && 'Marcar como hecho', u.newTitle && `Pasa a llamarse «${u.newTitle}»`, u.listName && `Mover a ${u.listName}`,
            u.dueDate && [day(u.dueDate), u.time].filter(Boolean).join(', '), u.priority === 'high' && 'Urgente', u.price !== undefined && formatEuro(Number(u.price)), u.weightKg !== undefined && `${String(u.weightKg).replace('.', ',')} kg${u.reps ? ` × ${u.reps}` : ''}`,
            u.reason,
          )}
        />
      ))}
    </Proposal>
  );
}

export function GroupingProposal({ action, onRename, onToggle, onConfirm }: { action: Grouping; onRename: (title: string) => void; onToggle: (id: string) => void; onConfirm: () => void }) {
  const chosen = action.children.filter(isOn).length;
  const allNew = action.children.every((child) => !child.isExisting);
  return (
    <Proposal confirm={allNew ? `Crear con ${plural(chosen, 'paso')}` : `Agrupar ${chosen}`} disabled={!chosen || !action.parentTitle.trim()} onConfirm={onConfirm}>
      <TextRow title="Nombre" value={action.parentTitle} onChange={onRename} sub={action.listName ? `En ${action.listName}` : undefined} />
      {action.children.map((child) => <PickRow key={child.id} title={child.title} sub={child.isExisting || allNew ? undefined : 'Nuevo'} on={isOn(child)} onToggle={() => onToggle(child.id)} />)}
    </Proposal>
  );
}

/** Un entreno contado de palabra: cada ejercicio con sus series, y a qué ejercicio de la rutina se apunta. */
export function WorkoutProposal({ log, tasks, lists, onToggle, onApply }: { log: WorkoutLog; tasks: Record<string, TaskItem>; lists: CustomList[]; onToggle: (index: number) => void; onApply: () => void }) {
  const chosen = log.entries.filter((e) => e.selected !== false).length;
  const when = log.date ? new Date(log.date) : new Date();
  const today = when.toDateString() === new Date().toDateString();
  return (
    <Proposal
      title={`Entreno ${today ? 'de hoy' : `del ${when.toLocaleDateString('es-ES', { weekday: 'long', day: 'numeric', month: 'long' })}`}`}
      confirm={chosen === log.entries.length ? 'Apuntar entreno' : `Apuntar ${plural(chosen, 'ejercicio')}`} disabled={!chosen} onConfirm={onApply} testId="ai-workout-apply"
    >
      {log.entries.map((e, i) => {
        const match = findGymTask(e, tasks, lists);
        return (
          <PickRow
            key={`${e.exercise}-${i}`} title={match ? match.title : capitalize(e.exercise)} on={e.selected !== false} onToggle={() => onToggle(i)}
            sub={joined(describeSets(e.sets), !match && 'No está en tus rutinas: irá a «Qué he hecho»', e.notes)}
          />
        );
      })}
    </Proposal>
  );
}
