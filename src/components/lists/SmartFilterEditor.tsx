import { CalendarDays, Flag, ListFilter, SignalHigh } from 'lucide-react';
import type { SmartFilter } from '../../models/Task';
import { useAppStore } from '../../store/useAppStore';
import { collectTags, matchesSmartFilter } from '../../utils/listOptions';
import { SelectRow, SwitchRow } from '../ui/FormRows';

const DATES = [
  { value: '', label: 'Da igual' }, { value: 'overdue', label: 'Vencidos' }, { value: 'today', label: 'Hoy' },
  { value: 'week', label: 'Próximos 7 días' }, { value: 'any', label: 'Con fecha' }, { value: 'none', label: 'Sin fecha' },
] as const;
const PRIORITIES = [{ value: '', label: 'Da igual' }, { value: 'any', label: 'Cualquiera' }, { value: 'high', label: 'Solo alta' }] as const;

const toggle = (values: string[] | undefined, value: string): string[] | undefined => {
  const next = values?.includes(value) ? values.filter((v) => v !== value) : [...(values ?? []), value];
  return next.length ? next : undefined;
};

/** Condiciones de una lista inteligente. Enseña al momento cuántos recordatorios reuniría. */
export function SmartFilterEditor({ filter, onChange }: { filter: SmartFilter; onChange: (next: SmartFilter) => void }) {
  const tasks = useAppStore((state) => state.tasks);
  const lists = useAppStore((state) => state.lists);
  const tags = collectTags(tasks);
  const found = Object.values(tasks).filter((t) => !t.deleted_at && t.status !== 'completed' && matchesSmartFilter(t, filter)).length;
  const conditions = [filter.tags, filter.listIds, filter.date, filter.priority, filter.flagged].filter(Boolean).length;
  const set = (patch: Partial<SmartFilter>) => onChange({ ...filter, ...patch });

  return (
    <>
      <div>
        <p className="form-group-label">Reunir los recordatorios con…</p>
        <div className="form-group">
          <SelectRow title="Fecha" icon={<CalendarDays size={16} />} iconColor="#E63946" value={filter.date ?? ''} options={DATES} onChange={(v) => set({ date: v || undefined })} />
          <SelectRow title="Prioridad" icon={<SignalHigh size={16} />} iconColor="#F59E0B" value={filter.priority ?? ''} options={PRIORITIES} onChange={(v) => set({ priority: v || undefined })} />
          <SwitchRow title="Con marca" icon={<Flag size={16} />} iconColor="#F4A261" checked={Boolean(filter.flagged)} onChange={(on) => set({ flagged: on || undefined })} />
        </div>
      </div>

      <div>
        <p className="form-group-label">Etiquetas</p>
        <div className="form-group is-padded">
          {tags.length ? (
            <div className="chip-wrap">
              {tags.map(({ tag }) => (
                <button key={tag} type="button" className="tag-chip" aria-pressed={Boolean(filter.tags?.includes(tag))} onClick={() => set({ tags: toggle(filter.tags, tag) })}>
                  #{tag}
                </button>
              ))}
            </div>
          ) : (
            <p className="form-empty">Todavía no usas etiquetas. Escribe «#casa» al añadir un recordatorio y saldrá aquí.</p>
          )}
        </div>
      </div>

      <div>
        <p className="form-group-label">De estas listas</p>
        <div className="form-group is-padded">
          <div className="chip-wrap">
            {[{ id: 'inbox', name: 'Bandeja de entrada' }, ...lists.filter((l) => !l.isFolder && !l.smartFilter && !l.deleted_at)].map((l) => (
              <button key={l.id} type="button" className="tag-chip" aria-pressed={Boolean(filter.listIds?.includes(l.id))} onClick={() => set({ listIds: toggle(filter.listIds, l.id) })}>
                {l.name}
              </button>
            ))}
          </div>
        </div>
        <p className="form-group-footer">Sin elegir ninguna, mira en todas.</p>
      </div>

      {conditions > 1 && (
        <div className="form-group">
          <SwitchRow
            title="Basta con que cumpla una" sub="Apagado, tiene que cumplirlas todas" icon={<ListFilter size={16} />} iconColor="#6366F1"
            checked={filter.match === 'any'} onChange={(on) => set({ match: on ? 'any' : undefined })}
          />
        </div>
      )}
      <p className="form-result" role="status">
        {!conditions ? 'Elige al menos una condición.' : found === 1 ? 'Ahora mismo reúne 1 recordatorio.' : `Ahora mismo reúne ${found} recordatorios.`}
      </p>
    </>
  );
}
