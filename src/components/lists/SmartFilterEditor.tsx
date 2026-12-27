import { CalendarDays, Flag, ListFilter, SignalHigh } from 'lucide-react';
import type { SmartFilter } from '../../models/Task';
import { useAppStore } from '../../store/useAppStore';
import { collectTags, matchesSmartFilter } from '../../utils/listOptions';
import { Chips, FormGroup, SelectRow, SwitchRow } from '../ui/FormRows';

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
      <FormGroup title="Reunir los recordatorios con…">
        <SelectRow title="Fecha" icon={<CalendarDays size={20} />} iconColor="#E63946" value={filter.date ?? ''} options={DATES} onChange={(v) => set({ date: v || undefined })} />
        <SelectRow title="Prioridad" icon={<SignalHigh size={20} />} iconColor="#F59E0B" value={filter.priority ?? ''} options={PRIORITIES} onChange={(v) => set({ priority: v || undefined })} />
        <SwitchRow title="Con marca" icon={<Flag size={20} />} iconColor="#F4A261" checked={Boolean(filter.flagged)} onChange={(on) => set({ flagged: on || undefined })} />
      </FormGroup>

      <FormGroup title="Etiquetas" className="is-padded">
        {tags.length
          ? <Chips label="Etiquetas" options={tags.map(({ tag }) => ({ value: tag, label: `#${tag}` }))} selected={filter.tags ?? []} onToggle={(tag) => set({ tags: toggle(filter.tags, tag) })} />
          : <p className="form-empty">Todavía no usas etiquetas. Escribe «#casa» al añadir un recordatorio y saldrá aquí.</p>}
      </FormGroup>

      <FormGroup title="De estas listas" className="is-padded" note="Sin elegir ninguna, mira en todas.">
        <Chips
          label="Listas" selected={filter.listIds ?? []} onToggle={(id) => set({ listIds: toggle(filter.listIds, id) })}
          options={[{ value: 'inbox', label: 'Bandeja de entrada' }, ...lists.filter((l) => !l.isFolder && !l.smartFilter && !l.deleted_at).map((l) => ({ value: l.id, label: l.name }))]}
        />
      </FormGroup>

      {conditions > 1 && (
        <FormGroup>
          <SwitchRow
            title="Basta con que cumpla una" sub="Apagado, tiene que cumplirlas todas" icon={<ListFilter size={20} />} iconColor="#6366F1"
            checked={filter.match === 'any'} onChange={(on) => set({ match: on ? 'any' : undefined })}
          />
        </FormGroup>
      )}
      <p className="form-result" role="status">
        {!conditions ? 'Elige al menos una condición.' : found === 1 ? 'Ahora mismo reúne 1 recordatorio.' : `Ahora mismo reúne ${found} recordatorios.`}
      </p>
    </>
  );
}
