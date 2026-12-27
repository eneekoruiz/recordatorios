import { useMemo, useState } from 'react';
import type { CSSProperties } from 'react';
import { AnimatePresence } from 'framer-motion';
import { CircleCheck } from 'lucide-react';
import { useAppStore } from '../../store/useAppStore';
import { ReviewAgentService } from '../../services/ReviewAgentService';
import { HapticService } from '../../services/HapticService';
import { formatDuration } from '../../utils/taskDuration';
import { FormSheet } from '../ui/FormSheet';
import { FormGroup } from '../ui/FormRows';
import { TaskCheck } from '../tasks/card/TaskCheck';

const WEEK = 7 * 24 * 60 * 60 * 1000;

/** La semana de un vistazo: lo hecho y lo que se ha quedado atrás, con salida para cada cosa. */
export function WeeklyReviewModal({ isOpen, onClose }: { isOpen: boolean; onClose: () => void }) {
  return <AnimatePresence>{isOpen && <WeeklyReview key="revision" onClose={onClose} />}</AnimatePresence>;
}

function WeeklyReview({ onClose }: { onClose: () => void }) {
  const { tasks, lists, listSections } = useAppStore();
  const report = useMemo(() => ReviewAgentService.generateWeeklyAudit(tasks, lists, listSections), [tasks, lists, listSections]);
  const behind = [...new Map([...report.overdueTasks, ...report.staleTasks].map((t) => [t.id, t])).values()];
  const done = report.completedTasks;

  const postpone = (id: string) => {
    HapticService.selection();
    useAppStore.getState().updateTask(id, { dueDate: new Date(Date.now() + WEEK).toISOString(), postponeCount: (tasks[id]?.postponeCount || 0) + 1 });
  };
  /** El que se acaba de marcar: se ve hecho un momento antes de irse. */
  const [leaving, setLeaving] = useState<string | null>(null);
  const complete = (id: string) => {
    HapticService.notification('success');
    setLeaving(id);
    setTimeout(() => { useAppStore.getState().toggleTask(id); setLeaving(null); }, 420);
  };

  return (
    <FormSheet title="Revisión semanal" onClose={onClose} onConfirm={onClose} confirmLabel="Listo" cancelLabel={null} testId="weekly-review">
      <div className="form-group stat-grid">
        <div><strong>{report.completedCount}</strong><span>{report.completedCount === 1 ? 'hecho' : 'hechos'}</span></div>
        <div><strong>{formatDuration(report.completedMinutes)}</strong><span>dedicado</span></div>
        <div><strong>{behind.length}</strong><span>{behind.length === 1 ? 'atrasado' : 'atrasados'}</span></div>
      </div>
      {done.length > 0 && (
        <FormGroup title="Lo que has hecho" note={done.length > 5 ? `Y ${done.length - 5} más.` : undefined}>
          {done.slice(0, 5).map((task) => (
            <div key={task.id} className="form-row">
              <span className="form-row-icon" style={{ color: 'var(--green)' }}><CircleCheck size={20} /></span>
              <span className="form-row-text">{task.title}</span>
            </div>
          ))}
        </FormGroup>
      )}
      {behind.length > 0 ? (
        <FormGroup title="Se ha quedado atrás" note={behind.length > 8 ? `Hay ${behind.length - 8} más. Irán saliendo cuando resuelvas estos.` : undefined}>
          {behind.slice(0, 8).map((task) => (
            <div key={task.id} className="form-row review-row" style={{ '--tint': lists.find((l) => l.id === task.categoryId)?.color || 'var(--accent)' } as CSSProperties}>
              <TaskCheck state={leaving === task.id ? 'done' : 'todo'} label={`Marcar «${task.title}» como hecho`} onPress={() => complete(task.id)} />
              <span className="form-row-text">
                <span className="form-row-title">{task.title}</span>
                <span className="form-row-sub">{task.dueDate ? `Era para el ${new Date(task.dueDate).toLocaleDateString('es-ES', { day: 'numeric', month: 'long' })}` : 'Lleva más de una semana'}</span>
              </span>
              <button type="button" className="form-chip" title="Dejarlo para dentro de una semana" onClick={() => postpone(task.id)}>+1 semana</button>
            </div>
          ))}
        </FormGroup>
      ) : <p className="form-group-footer is-center">No se te ha quedado nada atrás.</p>}
    </FormSheet>
  );
}
