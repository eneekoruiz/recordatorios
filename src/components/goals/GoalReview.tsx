import { useMemo, useState } from 'react';
import { Check, CheckCircle2, MessageCircle, SkipForward, Trash2, TrendingUp, XCircle } from 'lucide-react';
import type { GoalOutcome, TaskItem } from '../../models/Task';
import { useAppStore } from '../../store/useAppStore';
import { HapticService } from '../../services/HapticService';
import { FormGroup, RowLabel } from '../ui/FormRows';
import { FormSheet } from '../ui/FormSheet';
import { goalOutcomeOf, goalYearOf, ensureGoalYearSection } from '../../utils/goals';
import './goals.css';

/**
 * Propósitos anuales: cada uno se valora (cumplido, avancé, no lo hice, omitido) y lleva sus comentarios con fecha.
 */

export const GOAL_OUTCOMES: { value: GoalOutcome; label: string; hint: string; color: string; Icon: typeof CheckCircle2 }[] = [
  { value: 'done', label: 'Cumplido', hint: 'Lo conseguí', color: 'var(--green)', Icon: CheckCircle2 },
  { value: 'progress', label: 'Avancé', hint: 'No del todo, pero di pasos', color: 'var(--orange)', Icon: TrendingUp },
  { value: 'missed', label: 'No lo hice', hint: 'Este año no salió', color: 'var(--red)', Icon: XCircle },
  { value: 'skipped', label: 'Omitido', hint: 'Lo aparqué o dejó de tener sentido', color: 'var(--ink-2)', Icon: SkipForward },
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
      <div className="sheet-lead">
        <h2>{live.title}</h2>
        {live.description && <p>{live.description}</p>}
      </div>

      <FormGroup title="¿Cómo fue?">
        <div role="radiogroup" aria-label="Valoración">
          {GOAL_OUTCOMES.map((o) => (
            <button key={o.value} type="button" role="radio" aria-checked={outcome === o.value} className="form-row" onClick={() => setOutcome(o.value)}>
              <RowLabel icon={<o.Icon />} iconColor={o.color} title={o.label} sub={o.hint} />
              {outcome === o.value && <Check size={19} strokeWidth={2.4} color="var(--accent)" aria-hidden="true" />}
            </button>
          ))}
        </div>
      </FormGroup>

      <FormGroup title="Cómo va">
        <div className="goal-composer">
          <textarea
            className="form-input" value={draft} onChange={(e) => setDraft(e.target.value)} rows={1} aria-label="Nuevo comentario" placeholder="Qué has hecho, qué te ha frenado…"
            onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); addNote(); } }}
          />
          {draft.trim() && <button type="button" className="btn-quiet is-accent" onClick={addNote}>Añadir</button>}
        </div>
        {log.length > 0 && (
          <ol className="goal-log" aria-label="Comentarios">
            {log.map((n) => (
              <li key={n.id} className="form-row">
                <span className="form-row-text">
                  <time className="form-row-sub" dateTime={new Date(n.at).toISOString()}>{fmtDate(n.at)}</time>
                  <span className="goal-note">{n.text}</span>
                </span>
                <button type="button" className="form-row-icon-btn" onClick={() => removeNote(n.id)} aria-label="Borrar comentario"><Trash2 size={17} aria-hidden="true" /></button>
              </li>
            ))}
          </ol>
        )}
      </FormGroup>

      {nextYear && outcome !== 'done' && (
        <FormGroup note={`Lo copia a ${nextYear} y deja este año tal cual.`}>
          <button type="button" className="form-row is-action" onClick={carryOver} data-testid="goal-carry-over"><RowLabel title={`Seguir con él en ${nextYear}`} /></button>
        </FormGroup>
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
