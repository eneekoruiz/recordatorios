import { useEffect } from 'react';
import { Coffee } from 'lucide-react';
import { formatEuro } from '../../utils/format';
import { FormGroup, LinkRow, RowLabel } from '../ui/FormRows';
import { FormSheet } from '../ui/FormSheet';
import type { TaskItem } from '../../models/Task';
import { getPersonRelationshipStats } from '../../services/TaskService';
import { HapticService } from '../../services/HapticService';

interface PersonProfileModalProps {
  personName: string | null;
  isOpen: boolean;
  onClose: () => void;
  allTasks: TaskItem[];
  onEditTask?: (taskId: string) => void;
  onAddMemoryWithPerson?: (personName: string) => void;
}

export function PersonProfileModal({
  personName,
  isOpen,
  onClose,
  allTasks,
  onEditTask,
  onAddMemoryWithPerson
}: PersonProfileModalProps) {
  useEffect(() => {
    if (!isOpen) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [isOpen, onClose]);

  if (!isOpen || !personName) return null;

  const stats = getPersonRelationshipStats(personName, allTasks);

  const initial = personName.charAt(0).toUpperCase();

  const handleShare = async () => {
    if (!personName) return;
    const memories = stats.allPersonTasks.map((t: TaskItem) => {
      const date = new Date(t.dueDate || t.created_at).toLocaleDateString('es-ES', { day: 'numeric', month: 'short' });
      return `• ${t.title} (${date}${t.locationName ? ` en ${t.locationName}` : ''}${t.vibe ? ` ${t.vibe}` : ''})`;
    }).join('\n');

    const shareText = `Momentos compartidos con ${personName} (${stats.count} vivencias):\n\n${memories}\n\n— Recordatorios`;

    if (typeof navigator !== 'undefined' && navigator.share) {
      try {
        await navigator.share({
          title: `Vivencias con ${personName}`,
          text: shareText
        });
        return;
      } catch {
        // Fallback to clipboard
      }
    }

    if (typeof navigator !== 'undefined' && navigator.clipboard) {
      await navigator.clipboard.writeText(shareText);
      window.dispatchEvent(new CustomEvent('show-toast', { detail: `Resumen de vivencias con ${personName} copiado al portapapeles` }));
    }
  };

  const handleTaskClick = (taskId: string) => {
    HapticService.selection();
    onClose();
    if (onEditTask) {
      onEditTask(taskId);
    }
  };

  const handleAddClick = () => {
    HapticService.impact('light');
    onClose();
    if (onAddMemoryWithPerson) {
      onAddMemoryWithPerson(personName);
    }
  };

  const firstMemory = stats.earliestTask
    ? new Date(stats.earliestTask.dueDate || stats.earliestTask.created_at).toLocaleDateString('es-ES', { month: 'short', year: 'numeric' })
    : '—';

  return (
    <FormSheet title={personName} onClose={onClose} onConfirm={onClose} confirmLabel="Listo" confirmTitle="Cerrar" cancelLabel={null} testId="person-profile-modal">
      <span className="person-mark" aria-hidden="true">{initial}</span>
      <div className="form-group stat-grid">
        <div><strong>{stats.count}</strong><span>{stats.count === 1 ? 'momento' : 'momentos'}</span></div>
        <div><strong>{stats.lastPlanText}</strong><span>último plan</span></div>
        <div><strong>{firstMemory}</strong><span>primer recuerdo</span></div>
      </div>
      {stats.daysSinceLast !== null && stats.daysSinceLast >= 30 && (
        <div className="form-group" data-testid="long-time-no-see-alert">
          <LinkRow icon={<Coffee />} iconColor="var(--orange)" title={`Hace ${stats.daysSinceLast} días del último plan`} sub="¿Un café o una llamada?" onClick={handleAddClick} />
        </div>
      )}
      <FormGroup title="Momentos" note={stats.allPersonTasks.length ? undefined : `Todavía no hay momentos guardados con ${personName}.`}>
        <button type="button" className="form-row is-action" onClick={handleAddClick}><RowLabel title={`Añadir un momento con ${personName}`} /></button>
        {stats.allPersonTasks.map((task) => {
          const day = task.dueDate || task.created_at;
          return (
            <LinkRow
              key={task.id} title={task.title} value={task.price !== undefined ? formatEuro(task.price) : undefined}
              sub={[day && new Date(day).toLocaleDateString('es-ES', { day: 'numeric', month: 'short', year: 'numeric' }), task.locationName, task.vibe].filter(Boolean).join(' · ') || undefined}
              onClick={() => handleTaskClick(task.id)}
            />
          );
        })}
      </FormGroup>
      {stats.allPersonTasks.length > 0 && (
        <div className="form-group">
          <button type="button" className="form-row is-action" onClick={handleShare}><RowLabel title="Compartir estos momentos" /></button>
        </div>
      )}
    </FormSheet>
  );
}
