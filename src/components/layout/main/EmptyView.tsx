import type { CustomCycle, CustomList } from '../../../models/Task';

const TEXTS: Record<string, [title: string, text: string]> = {
  smart_primeros_pasos: ['Guía completada', 'Ya conoces lo básico. Puedes ocultar esta lista con «Editar».'],
  smart_today: ['Nada para hoy', 'Lo que tenga fecha de hoy aparecerá aquí.'],
  smart_scheduled: ['Nada programado', 'Los recordatorios con fecha aparecerán aquí.'],
  smart_all: ['Sin recordatorios', 'Escribe abajo para añadir el primero.'],
  smart_flagged: ['Nada con marca', 'Marca lo importante para tenerlo siempre a mano.'],
  smart_completed: ['Nada completado todavía', 'Lo que vayas terminando se guardará aquí.'],
  smart_overdue: ['Nada vencido', 'Todo está al día.'],
  list_inbox: ['Bandeja vacía', 'Lo que añadas sin elegir lista llegará aquí.'],
  TRASH: ['La papelera está vacía', 'Lo que elimines se guarda aquí 30 días.'],
  cycle_day: ['Nada diario', 'Lo que hagas cada día aparecerá aquí.'],
  cycle_week: ['Nada semanal', 'Lo que hagas cada semana aparecerá aquí.'],
  cycle_month: ['Nada mensual', 'Lo que hagas cada mes aparecerá aquí.'],
  cycle_year: ['Nada anual', 'Lo que hagas cada año aparecerá aquí.'],
};

function textFor(view: string, list?: CustomList, cycle?: CustomCycle): [string, string] {
  if (TEXTS[view]) return TEXTS[view];
  if (view.startsWith('smart_tag_')) return ['Nada con esta etiqueta', 'Ponla en un recordatorio, desde sus detalles.'];
  if (list?.isFolder) return ['Carpeta vacía', 'Añade una lista dentro o escribe un recordatorio abajo.'];
  if (list) return ['Lista vacía', 'Escribe abajo para añadir el primer recordatorio.'];
  if (cycle) return ['Sin recordatorios', `Lo que se repita con «${cycle.name}» aparecerá aquí.`];
  return ['Aquí no hay nada', 'Puede que esta lista ya no exista.'];
}

/** Lo que se lee cuando no hay nada: qué aparecerá aquí y cómo empezar. El icono ya está en la cabecera. */
export function EmptyView({ view, list, cycle }: { view: string; list?: CustomList; cycle?: CustomCycle }) {
  const [title, text] = textFor(view, list, cycle);
  return (
    <div className="empty-view">
      <h2>{title}</h2>
      <p>{text}</p>
    </div>
  );
}
