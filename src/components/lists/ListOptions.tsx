import { Bell, CalendarCheck, Clock, Coffee, Columns3, Dumbbell, Euro, ShoppingBasket, Timer, Wallet } from 'lucide-react';
import type { CustomList, ListType } from '../../models/Task';
import { alertDaysLabel } from '../../utils/listOptions';
import { LIST_TYPE_CONFIG } from '../../utils/specialLists';
import { NumberRow, SelectRow, SwitchRow } from '../ui/FormRows';

const ALERTS = [
  { value: -1, label: 'Sin aviso' },
  ...[0, 1, 3, 7, 15, 30].map((days) => ({ value: days, label: alertDaysLabel(days) })),
];
const RESTS = [
  { value: 0, label: 'El de cada ejercicio' },
  ...[60, 90, 120, 150, 180].map((sec) => ({ value: sec, label: sec % 60 ? `${Math.floor(sec / 60)} min ${sec % 60} s` : `${sec / 60} min` })),
];
const WEEK_DAYS = [{ value: 0, label: 'Sin objetivo' }, ...[1, 2, 3, 4, 5, 6, 7].map((n) => ({ value: n, label: n === 1 ? '1 día' : `${n} días` }))];
const BREAKS = [60, 120, 180, 300, 600, 900].map((sec) => ({ value: sec, label: `${sec / 60} min` }));

/** Opciones de una lista: primero las propias de su tipo y después las que sirven para cualquiera. */
export function ListOptions({ type, draft, onChange }: {
  type: ListType;
  draft: Partial<CustomList>;
  onChange: (patch: Partial<CustomList>) => void;
}) {
  const own = (() => {
    switch (type) {
      case 'shopping':
        return (
          <>
            <SwitchRow
              title="Ordenar por pasillos" sub="Fruta, lácteos, congelados… Cada producto va a su sitio"
              icon={<ShoppingBasket size={16} />} iconColor="#F59E0B"
              checked={draft.groupBy === 'aisles'} onChange={(on) => onChange({ groupBy: on ? 'aisles' : 'sections' })}
            />
            <NumberRow
              title="Presupuesto al mes" icon={<Wallet size={16} />} iconColor="#2A9D8F" unit="€" placeholder="Sin límite"
              value={draft.monthlyBudget} onChange={(monthlyBudget) => onChange({ monthlyBudget })}
            />
          </>
        );
      case 'gym':
        return (
          <>
            <SelectRow
              title="Objetivo por semana" icon={<Dumbbell size={16} />} iconColor="#E63946"
              value={draft.weeklyGoalDays ?? 0} options={WEEK_DAYS} onChange={(n) => onChange({ weeklyGoalDays: n || undefined })}
            />
            <SelectRow
              title="Descanso entre series" sub="Para los ejercicios que añadas" icon={<Timer size={16} />} iconColor="#457B9D"
              value={draft.defaultRestSeconds ?? 0} options={RESTS} onChange={(n) => onChange({ defaultRestSeconds: n || undefined })}
            />
          </>
        );
      case 'routines':
        return (
          <>
            <SwitchRow
              title="Estimar duración" sub="Calcula cuánto lleva cada tarea por su nombre" icon={<Clock size={16} />} iconColor="#0284C7"
              checked={draft.autoEstimateDuration !== false} onChange={(autoEstimateDuration) => onChange({ autoEstimateDuration })}
            />
            <SwitchRow
              title="Pausas entre tareas" sub="Un descanso opcional tras cada tarea al hacer la lista seguida" icon={<Coffee size={16} />} iconColor="#A0522D"
              checked={Boolean(draft.guidedBreaks)} onChange={(guidedBreaks) => onChange({ guidedBreaks })}
            />
            {draft.guidedBreaks && (
              <SelectRow title="Duración de la pausa" value={draft.breakSeconds ?? 300} options={BREAKS} onChange={(breakSeconds) => onChange({ breakSeconds })} />
            )}
          </>
        );
      case 'events':
      case 'caducidades':
        return (
          <SelectRow
            title="Avisarme" sub="En los recordatorios nuevos con fecha" icon={<Bell size={16} />} iconColor="#FF375F"
            value={draft.defaultAlertDays ?? -1} options={ALERTS} onChange={(n) => onChange({ defaultAlertDays: n < 0 ? undefined : n })}
          />
        );
      default:
        return null;
    }
  })();

  const columnsMakeSense = type === 'simple' || type === 'library' || type === 'goals';
  const todayMakesSense = type === 'simple' || type === 'shopping';

  return (
    <>
      {own && (
        <div>
          <p className="form-group-label">Opciones de {LIST_TYPE_CONFIG[type].label}</p>
          <div className="form-group">{own}</div>
        </div>
      )}
      <div>
        <p className="form-group-label">General</p>
        <div className="form-group">
          {columnsMakeSense && (
            <SwitchRow
              title="Ver en columnas" sub={type === 'library' ? 'Pendiente, a medias y visto' : 'Una por sección, para mover arrastrando'}
              icon={<Columns3 size={16} />} iconColor="#6366F1"
              checked={draft.layout === 'columns'} onChange={(on) => onChange({ layout: on ? 'columns' : 'list' })}
            />
          )}
          {todayMakesSense && (
            <SwitchRow
              title="Lo nuevo, para hoy" sub="Lo que apuntes aquí saldrá también en Hoy" icon={<CalendarCheck size={16} />} iconColor="#0284C7"
              checked={Boolean(draft.defaultToday)} onChange={(defaultToday) => onChange({ defaultToday })}
            />
          )}
          <SwitchRow
            title="Precios y totales" sub="Suma lo que cuesta cada cosa" icon={<Euro size={16} />} iconColor="#2A9D8F"
            checked={Boolean(draft.isFinancial)} onChange={(isFinancial) => onChange({ isFinancial })}
          />
        </div>
      </div>
    </>
  );
}
