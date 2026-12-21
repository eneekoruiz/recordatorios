import { useMemo, useState } from 'react';
import { CheckCircle2, MessageCircle, SkipForward, Sparkles, TrendingUp, XCircle, ArrowRight, Trash2 } from 'lucide-react';
import type { GoalOutcome, TaskItem } from '../../models/Task';
import { useAppStore } from '../../store/useAppStore';
import { HapticService } from '../../services/HapticService';
import { FormSheet } from '../ui/FormSheet';
import { goalOutcomeOf, goalYearOf, ensureGoalYearSection } from '../../utils/goals';
import './goals.css';

/**
 * Propósitos anuales: cada propósito se valora (cumplido, avancé, no lo hice, omitido) y lleva su
 * propio diario de comentarios con fecha, en lugar de reescribir el título con «lo hice», «he avanzado»…
 */

export const GOAL_OUTCOMES: { value: GoalOutcome; label: string; hint: string; color: string; Icon: typeof CheckCircle2 }[] = [
  { value: 'done', label: 'Cumplido', hint: 'Lo conseguí', color: '#34c759', Icon: CheckCircle2 },
  { value: 'progress', label: 'Avancé', hint: 'No del todo, pero di pasos', color: '#ff9500', Icon: TrendingUp },
  { value: 'missed', label: 'No lo hice', hint: 'Este año no salió', color: '#ff3b30', Icon: XCircle },
  { value: 'skipped', label: 'Omitido', hint: 'Dejó de tener sentido o lo aparqué a propósito', color: '#8e8e93', Icon: SkipForward },
];

const outcomeMeta = (o?: GoalOutcome) => GOAL_OUTCOMES.find(x => x.value === o);

const fmtDate = (ms: number) =>
  new Date(ms).toLocaleDateString('es-ES', { day: 'numeric', month: 'short', year: 'numeric' });

/** Línea bajo el título: estado del propósito y su último comentario. Tocarla abre la valoración. */
export function GoalStatusRow({ task }: { task: TaskItem }) {
  const [open, setOpen] = useState(false);
  const outcome = goalOutcomeOf(task);
  const meta = outcomeMeta(outcome);
  const log = task.goalLog || [];
  const last = log.length ? log[log.length - 1] : undefined;

  return (
    <>
      <button
        type="button"
        className="goal-status-row"
        data-testid="goal-status-row"
        onClick={(e) => { e.stopPropagation(); HapticService.selection(); setOpen(true); }}
        aria-label={`${meta ? meta.label : 'Sin valorar'}${log.length ? `, ${log.length} comentarios` : ''}. Valorar el propósito`}
      >
        {meta ? (
          <span className="goal-chip" style={{ ['--goal-color' as string]: meta.color }}>
            <meta.Icon size={12} strokeWidth={2.6} aria-hidden="true" />
            {meta.label}
          </span>
        ) : (
          <span className="goal-chip is-empty">
            <Sparkles size={12} strokeWidth={2.4} aria-hidden="true" />
            Valorar
          </span>
        )}
        {last && (
          <span className="goal-last-note">
            <MessageCircle size={12} strokeWidth={2.2} aria-hidden="true" />
            {log.length > 1 && <span className="goal-note-count">{log.length}</span>}
            <span className="goal-last-text">{last.text}</span>
          </span>
        )}
      </button>
      {open && <GoalSheet task={task} onClose={() => setOpen(false)} />}
    </>
  );
}

export function GoalSheet({ task, onClose }: { task: TaskItem; onClose: () => void }) {
  const updateTask = useAppStore(s => s.updateTask);
  const live = useAppStore(s => s.tasks[task.id]) || task;
  const listSections = useAppStore(s => s.listSections);
  const [draft, setDraft] = useState('');
  const outcome = goalOutcomeOf(live);
  const log = useMemo(() => [...(live.goalLog || [])].sort((a, b) => b.at - a.at), [live.goalLog]);
  const year = goalYearOf(live, listSections);
  const nextYear = year ? year + 1 : undefined;

  const setOutcome = (value: GoalOutcome) => {
    HapticService.selection();
    const same = outcome === value;
    const next = same ? undefined : value;
    updateTask(live.id, {
      goalOutcome: next,
      // «Cumplido» es lo mismo que marcarlo como hecho; cualquier otra valoración lo deja abierto.
      status: next === 'done' ? 'completed' : 'pending',
      completed_at: next === 'done' ? (live.completed_at || new Date().toISOString()) : undefined,
    });
  };

  const addNote = () => {
    const text = draft.trim();
    if (!text) return;
    HapticService.selection();
    updateTask(live.id, { goalLog: [...(live.goalLog || []), { id: crypto.randomUUID(), at: Date.now(), text }] });
    setDraft('');
  };

  const removeNote = (id: string) => {
    updateTask(live.id, { goalLog: (live.goalLog || []).filter(n => n.id !== id) });
  };

  const carryOver = () => {
    if (!nextYear || !live.categoryId) return;
    const sectionId = ensureGoalYearSection(live.categoryId, nextYear);
    useAppStore.getState().addTask({
      id: crypto.randomUUID(),
      title: live.title,
      description: live.description,
      categoryId: live.categoryId,
      sectionId,
      status: 'pending',
      type: 'task',
      order: -1,
      created_at: new Date().toISOString(),
      goalLog: [{ id: crypto.randomUUID(), at: Date.now(), text: `Viene de ${year}${outcome ? ` (${outcomeMeta(outcome)?.label.toLowerCase()})` : ''}.` }],
    });
    HapticService.notification('success');
    onClose();
  };

  return (
    <FormSheet title={year ? `Propósito ${year}` : 'Propósito'} onClose={onClose} cancelLabel="Cerrar" testId="goal-sheet">
      <div className="form-group is-padded">
        <h2 className="goal-sheet-title">{live.title}</h2>
        {live.description && <p className="goal-sheet-desc">{live.description}</p>}
      </div>

      <p className="form-group-label">¿Cómo fue?</p>
      <div className="form-group" role="radiogroup" aria-label="Valoración">
        {GOAL_OUTCOMES.map(o => (
          <button
            key={o.value}
            type="button"
            role="radio"
            aria-checked={outcome === o.value}
            className="form-row is-action goal-outcome-row"
            onClick={() => setOutcome(o.value)}
          >
            <span className="form-row-icon" aria-hidden="true" style={{ background: o.color, color: '#fff' }}><o.Icon size={16} /></span>
            <span className="form-row-text">
              <span className="form-row-title">{o.label}</span>
              <span className="form-row-sub">{o.hint}</span>
            </span>
            {outcome === o.value && <CheckCircle2 size={18} color={o.color} aria-hidden="true" />}
          </button>
        ))}
      </div>

      <p className="form-group-label">Diario del propósito</p>
      <div className="form-group is-padded goal-composer">
        <textarea
          value={draft}
          onChange={e => setDraft(e.target.value)}
          onKeyDown={e => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); addNote(); } }}
          placeholder="Qué has hecho, cómo vas, qué te ha frenado…"
          rows={2}
          aria-label="Nuevo comentario"
        />
        <button type="button" className="goal-add-btn" onClick={addNote} disabled={!draft.trim()}>Añadir</button>
      </div>
      {log.length > 0 && (
        <ol className="goal-log" aria-label="Comentarios">
          {log.map(n => (
            <li key={n.id}>
              <time dateTime={new Date(n.at).toISOString()}>{fmtDate(n.at)}</time>
              <p>{n.text}</p>
              <button type="button" className="goal-log-remove" onClick={() => removeNote(n.id)} aria-label="Borrar comentario"><Trash2 size={13} /></button>
            </li>
          ))}
        </ol>
      )}

      {nextYear && outcome !== 'done' && (
        <div className="form-group">
          <button type="button" className="form-row is-action" onClick={carryOver} data-testid="goal-carry-over">
            <span className="form-row-icon" aria-hidden="true"><ArrowRight size={16} /></span>
            <span className="form-row-text">
              <span className="form-row-title">Seguir con él en {nextYear}</span>
              <span className="form-row-sub">Lo copia a {nextYear} y deja este año tal cual</span>
            </span>
          </button>
        </div>
      )}
    </FormSheet>
  );
}

/** «7 de 10 cumplidos · 2 avancé»: resumen de un año, para su cabecera. */
export function summarizeGoalYear(tasks: TaskItem[]): string {
  const roots = tasks.filter(t => !t.parentId && !t.deleted_at);
  if (!roots.length) return '';
  const count = (o: GoalOutcome) => roots.filter(t => goalOutcomeOf(t) === o).length;
  const parts = [`${count('done')} de ${roots.length} cumplidos`];
  if (count('progress')) parts.push(`${count('progress')} con avances`);
  return parts.join(' · ');
}
