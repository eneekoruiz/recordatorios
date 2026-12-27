import { useState } from 'react';
import { Check, MoreHorizontal, Plus } from 'lucide-react';
import type { TaskItem } from '../../models/Task';
import { HapticService } from '../../services/HapticService';
import type { BoardColumn } from './boardColumns';
import { useAppStore } from '../../store/useAppStore';
import { formatEuro, parseTaskPrice } from '../../utils/format';
import { draftFromText } from '../../utils/taskDraft';

interface BoardViewProps {
  listId: string;
  columns: BoardColumn[];
  tasks: TaskItem[];
  color: string;
  isDone: (task: TaskItem) => boolean;
  onToggle: (taskId: string) => void;
  onEdit: (taskId: string) => void;
  onMove: (taskId: string, patch: Partial<TaskItem>) => void;
  onAddSection?: () => void;
}

const shortDate = (iso: string) => new Date(iso).toLocaleDateString('es-ES', { day: 'numeric', month: 'short' });

/** Una lista en columnas. Las tarjetas se arrastran o se mueven con su menú (táctil y teclado). */
export function BoardView({ listId, columns, tasks, color, isDone, onToggle, onEdit, onMove, onAddSection }: BoardViewProps) {
  const [over, setOver] = useState<string | null>(null);
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const addTask = useAppStore((state) => state.addTask);
  const roots = tasks.filter((t) => !t.parentId);

  const add = (column: BoardColumn) => {
    const draft = draftFromText(drafts[column.id] ?? '');
    if (!draft.title) return;
    addTask({ ...draft, id: crypto.randomUUID(), categoryId: listId, status: 'pending', created_at: new Date().toISOString(), ...column.patch }, { allowDuplicate: true });
    setDrafts((d) => ({ ...d, [column.id]: '' }));
  };

  return (
    <div className="board" data-testid="board-view" style={{ ['--board' as string]: color }}>
      {columns.map((column) => {
        const key = column.id;
        const cards = roots.filter(column.holds);
        return (
          <section
            key={key} className={`board-column${over === key ? ' is-over' : ''}`} aria-label={column.name}
            onDragOver={(e) => { e.preventDefault(); setOver(key); }}
            onDragLeave={(e) => { if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setOver(null); }}
            onDrop={(e) => {
              e.preventDefault();
              setOver(null);
              const id = e.dataTransfer.getData('text/plain');
              const task = tasks.find((t) => t.id === id);
              if (task && !column.holds(task)) onMove(id, column.patch);
            }}
          >
            <h2>{column.name}<span>{cards.filter((t) => !isDone(t)).length || ''}</span></h2>
            <ul>
              {cards.map((task) => {
                const done = isDone(task);
                const children = tasks.filter((t) => t.parentId === task.id);
                const price = parseTaskPrice(task.price) * (task.quantity || 1);
                const facts = [
                  task.dueDate && shortDate(task.dueDate),
                  children.length > 0 && `${children.filter(isDone).length} de ${children.length}`,
                  price > 0 && formatEuro(price),
                  ...(task.tags ?? []).map((tag) => `#${tag}`),
                ].filter(Boolean);
                return (
                  <li
                    key={task.id} className={`board-card${done ? ' is-done' : ''}`} draggable
                    onDragStart={(e) => { e.dataTransfer.setData('text/plain', task.id); e.dataTransfer.effectAllowed = 'move'; }}
                    onDragEnd={() => setOver(null)}
                  >
                    <button
                      type="button" className="board-check" role="checkbox" aria-checked={done} aria-label={`Completar «${task.title}»`}
                      onClick={() => { HapticService.selection(); onToggle(task.id); }}
                    ><span>{done && <Check size={13} strokeWidth={3.2} />}</span></button>
                    <button type="button" className="board-open" onClick={() => onEdit(task.id)}>
                      <strong>{task.title}</strong>
                      {facts.length > 0 && <small>{facts.join(' · ')}</small>}
                    </button>
                    {columns.length > 1 && (
                      <span className="board-move">
                        <MoreHorizontal size={17} aria-hidden="true" />
                        <select aria-label={`Mover «${task.title}» a`} value={key} onChange={(e) => { HapticService.selection(); onMove(task.id, columns.find((c) => c.id === e.target.value)!.patch); }}>
                          {columns.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
                        </select>
                      </span>
                    )}
                  </li>
                );
              })}
            </ul>
            <form className="board-add" onSubmit={(e) => { e.preventDefault(); add(column); }}>
              <Plus size={16} aria-hidden="true" />
              <input
                type="text" value={drafts[key] ?? ''} placeholder="Añadir" aria-label={`Añadir en ${column.name}`} enterKeyHint="done"
                onChange={(e) => setDrafts((d) => ({ ...d, [key]: e.target.value }))}
              />
            </form>
          </section>
        );
      })}
      {onAddSection && <button type="button" className="board-new" aria-label="Añadir sección" title="Añadir sección" onClick={onAddSection}><Plus size={19} /></button>}
    </div>
  );
}
