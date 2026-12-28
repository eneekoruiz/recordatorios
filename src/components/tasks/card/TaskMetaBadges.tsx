import { useMemo, type ReactNode, type MouseEvent } from 'react';
import { FolderOpen, Link2, Star, TrendingDown, TrendingUp } from 'lucide-react';
import type { TaskItem, CustomList } from '../../../models/Task';
import type { ExpirationStatus } from '../../../services/TaskService';
import { mediaStatusLabel } from '../../../utils/media';
import { useAppStore } from '../../../store/useAppStore';
import { HapticService } from '../../../services/HapticService';
import { getTaskDuration, formatDuration, formatSeriesDuration, formatSummaryDuration } from '../../../utils/taskDuration';
import { getSeriesBreakdown } from '../../../utils/seriesTasks';
import { parseRepRange, previousSessions, suggestLoad } from '../../../utils/gymProgression';
import { isGymList, isShoppingList } from '../../../utils/specialLists';
import { formatEuro } from '../../../utils/format';
import { dueTime } from '../../../utils/dueTime';

export interface TaskMetaBadgesProps {
  task: TaskItem;
  showListName?: boolean;
  /** En la vista «Hoy» la fecha es obvia: se oculta para no repetir información. */
  hideDueDate?: boolean;
  taskList?: CustomList;
  dueDateColor: string;
  cycleBadge?: { type?: 'day' | 'week' | 'month' | 'year' | 'custom'; label: string; color?: string; icon?: string } | null;
  timeOfDayInfo?: { tag: 'morning' | 'afternoon' | 'night'; label: string; next: 'morning' | 'afternoon' | 'night' } | null;
  onEdit: (id: string, initialFocus?: string) => void;
  onNavigateView?: (viewId: string) => void;
  lists?: CustomList[];
  onOpenFrequencyPicker?: (e: React.MouseEvent) => void;
  /** Escribe la frecuencia en lugar de mostrar solo el glifo (secciones con frecuencias mezcladas). */
  frequencyAsLabel?: boolean;
  /** Racha de un hábito (≥ 2): un dato más de la línea, no una etiqueta junto al título. */
  streak?: { count: number; unit: string } | null;
  expiration?: ExpirationStatus | null;
  /** Omitida este periodo: tocarlo la vuelve a dejar pendiente. */
  onUnskip?: () => void;
  onPersonClick?: (person: string) => void;
}

/** La fecha como se diría: «Hoy», «Mañana», «Ayer», «Jueves»; y ya más lejos, «3 feb». */
function sayDate(due: Date): string {
  const day = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
  const days = Math.round((day(due) - day(new Date())) / 86_400_000);
  if (days === 0) return 'Hoy';
  if (days === 1) return 'Mañana';
  if (days === -1) return 'Ayer';
  if (days > 1 && days < 7) {
    const name = due.toLocaleDateString('es-ES', { weekday: 'long' });
    return name.charAt(0).toUpperCase() + name.slice(1);
  }
  const far = Math.abs(days) > 300;
  return due.toLocaleDateString('es-ES', { day: 'numeric', month: 'short', ...(far ? { year: 'numeric' } : null) }).replace('.', '');
}

const FREQUENCY_WORDS: Record<string, string> = { Diaria: 'cada día', Semanal: 'cada semana', Mensual: 'cada mes', Anual: 'cada año' };
const TIME_WORDS = { morning: 'por la mañana', afternoon: 'por la tarde', night: 'por la noche' } as const;
/** Tareas de ordenador que un asistente conectado (MCP) puede hacer solo. */
const AI_CAN_DO = /winget\b|upgrade\s+all|cach[eé]|temporales|temp\b|egela|moodle|dependabot|icloud\b|fotos\b|descargas\b|download\b/i;
const joinNames = (names: string[]) => names.length < 2 ? names[0] : `${names.slice(0, -1).join(', ')} y ${names[names.length - 1]}`;

export function TaskMetaBadges({
  task,
  showListName,
  hideDueDate,
  taskList,
  dueDateColor,
  cycleBadge,
  timeOfDayInfo,
  onEdit,
  onNavigateView,
  lists,
  onOpenFrequencyPicker,
  streak,
  expiration,
  onUnskip,
  onPersonClick,
  frequencyAsLabel = false
}: TaskMetaBadgesProps) {
  const updateTask = useAppStore(state => state.updateTask);
  const tasks = useAppStore(state => state.tasks);
  const listSections = useAppStore(state => state.listSections);
  const showDuration = useAppStore(state => state.showDuration);
  const durationInfo = getTaskDuration(task, listSections, lists);

  // Subtareas directas e indirectas para acumulación de precio y duración en tarea padre
  const childTasks = useMemo(() => {
    if (!tasks || !task.id) return [];
    const result: TaskItem[] = [];
    const queue = [task.id];
    const allList = Object.values(tasks);
    while (queue.length > 0) {
      const parent = queue.shift()!;
      for (const t of allList) {
        if (t && t.parentId === parent && !t.deleted_at) {
          result.push(t);
          queue.push(t.id);
        }
      }
    }
    return result;
  }, [tasks, task.id]);

  // Cálculo acumulado de precio: propio + subtareas
  const ownPrice = (task.price !== undefined && task.price > 0) ? (task.price * (task.quantity || 1)) : 0;
  const subtasksPrice = childTasks.reduce((sum: number, c: TaskItem) => {
    if (c.price !== undefined && c.price > 0) {
      return sum + (c.price * (c.quantity || 1));
    }
    return sum;
  }, 0);
  const totalPrice = ownPrice + subtasksPrice;
  const hasPrice = totalPrice > 0;

  // Cálculo acumulado de duración: propia + subtareas
  const subtasksDuration = useMemo(() => {
    if (childTasks.length === 0) return { activeMinutes: 0, parallelMinutes: 0, hasSubtasksDuration: false };
    let act = 0;
    let par = 0;
    for (const c of childTasks) {
      const d = getTaskDuration(c, listSections, lists);
      if (d.activeMinutes > 0) act += d.activeMinutes;
      if (d.parallelMinutes > 0) par += d.parallelMinutes;
    }
    return { activeMinutes: act, parallelMinutes: par, hasSubtasksDuration: act > 0 || par > 0 };
  }, [childTasks, listSections, lists]);

  const totalActiveMinutes = (durationInfo?.activeMinutes || 0) + subtasksDuration.activeMinutes;
  const totalParallelMinutes = (durationInfo?.parallelMinutes || 0) + subtasksDuration.parallelMinutes;
  const isParallel = durationInfo?.isParallel || subtasksDuration.parallelMinutes > 0;

  const inAppListTarget = (() => {
    const url = task.url || '';
    const taskTitleLower = (task?.title || '').toLowerCase();
    const isCareUrl = url.startsWith('app://list/care') || (url.includes('icloud.com/reminders') && url.includes('Care')) || taskTitleLower.includes('skin-care') || taskTitleLower.includes('skincare');
    const isAppListUrl = url.startsWith('app://list/');
    if (isCareUrl || isAppListUrl) {
      const targetListId = isCareUrl ? 'care' : url.replace('app://list/', '');
      const targetList = lists?.find(l => l.id === targetListId);
      return { id: targetListId, name: targetList?.name || 'Bienestar' };
    }
    return null;
  })();

  const dateIsRedundant = hideDueDate && task.dueDate &&
    new Date(task.dueDate).toDateString() === new Date().toDateString() &&
    (dueDateColor || '').toLowerCase() !== '#ff3b30';
  const isShopping = isShoppingList(task.categoryId, taskList);
  const hasDuration = !isShopping && showDuration && (totalActiveMinutes > 0 || totalParallelMinutes > 0);


  const isRed = (dueDateColor || '').toLowerCase() === '#ff3b30';
  const isBlue = (dueDateColor || '').toLowerCase() === '#007aff';
  const ownActive = durationInfo?.activeMinutes || 0;
  const subActive = subtasksDuration.activeMinutes;
  const durationDescription = subtasksDuration.hasSubtasksDuration && ownActive > 0
    ? `${formatDuration(totalActiveMinutes)}: ${formatDuration(ownActive)} propia y ${formatDuration(subActive)} en subtareas`
    : subtasksDuration.hasSubtasksDuration
      ? `${formatDuration(totalActiveMinutes)} en subtareas`
      : formatDuration(totalActiveMinutes);
  const priceDescription = subtasksPrice > 0 && ownPrice > 0
    ? `${formatEuro(totalPrice)}: ${formatEuro(ownPrice)} propio y ${formatEuro(subtasksPrice)} en subtareas`
    : formatEuro(totalPrice);

  /* Una sola línea, en palabras y sin iconos: «Hoy, 17:30 · 30 min · cada semana». Los datos no son botones
     sueltos: toda la fila es la zona táctil y se abre el editor en el campo tocado (data-meta-field). */
  const items: ReactNode[] = [];
  const add = (key: string, field: string | null, text: ReactNode, className = '', more: Record<string, unknown> = {}) => items.push(
    <span key={key} className={`task-meta-item${className ? ` ${className}` : ''}`} data-meta-field={field ?? undefined} {...more}>{text}</span>
  );

  if (onUnskip) {
    add('skipped', 'unskip', `Omitida${task.consecutiveSkipCount && task.consecutiveSkipCount > 1 ? ` ${task.consecutiveSkipCount} veces seguidas` : ''}`, 'apple-skip-pill is-warm', { title: 'Tocar para volver a dejarla pendiente' });
  }
  let hasExactTime = false;
  if (task.dueDate && !dateIsRedundant) {
    const due = new Date(task.dueDate);
    const at = dueTime(task);
    hasExactTime = Boolean(at);
    add('due-date', 'date', <>{isRed && <span className="sr-only">Vencida: </span>}{sayDate(due)}{at && `, ${at}`}</>, isRed ? 'is-overdue' : isBlue ? 'is-today' : '', { title: 'Fecha: tocar para cambiarla' });
  }
  // Con hora exacta, el momento del día sobra (y «Hoy, 14:55, por la mañana» se contradecía).
  if (timeOfDayInfo && !hasExactTime) {
    add('time-of-day', 'time-of-day', TIME_WORDS[timeOfDayInfo.tag], '', { title: 'Tocar para cambiar el momento del día' });
  }
  if (expiration) {
    add('expiration', 'expiration', expiration.label, `apple-expiration-pill${expiration.status === 'expired' || expiration.daysRemaining === 0 ? ' is-overdue' : expiration.status !== 'safe' ? ' is-warm' : ''}`, { title: 'Caducidad: tocar para cambiarla' });
  }
  if (showListName && taskList) add('list-name', 'list-name', taskList.name, 'task-meta-list');

  // Ejercicio por series: en la lista basta el total; las series las dice el contador y el descanso, el entreno.
  const series = hasDuration && !subtasksDuration.hasSubtasksDuration && !isParallel ? getSeriesBreakdown(task) : null;
  if (series) {
    const text = formatSeriesDuration(series);
    add('duration', 'duration', <><span className="sr-only">{text.description}</span><span aria-hidden="true">{formatSummaryDuration(series.totalMinutes)}</span></>, 'task-meta-num', { 'data-testid': 'series-duration', title: `Duración: ${text.description}` });
    const reps = parseRepRange(task);
    if (reps) {
      const repsText = reps.min === reps.max ? `${reps.min} reps` : `${reps.min}–${reps.max} reps`;
      add('reps', null, <><span className="sr-only">Objetivo por serie: </span>{repsText}</>, 'task-meta-num', { 'data-testid': 'rep-range', title: `Objetivo: ${repsText} por serie` });
    }
    // Lo de la última vez, para planificar sin abrir el entreno; si toca subir o bajar, el peso nuevo.
    const lastSet = previousSessions(task)[0]?.sets[0];
    if (lastSet && lastSet.weightKg > 0) {
      const kg = (n: number) => `${String(Math.round(n * 10) / 10).replace('.', ',')} kg`;
      const suggestion = suggestLoad(task);
      const change = (suggestion.kind === 'up' || suggestion.kind === 'down') && suggestion.weightKg ? suggestion : null;
      add('last-load', null, <>
        {change?.kind === 'up' ? <TrendingUp size={14} aria-hidden="true" /> : change ? <TrendingDown size={14} aria-hidden="true" /> : null}
        <span className="sr-only">{change ? (change.kind === 'up' ? 'Hoy toca subir a ' : 'Hoy toca bajar a ') : 'La última vez: '}</span>
        {change ? kg(change.weightKg!) : `${kg(lastSet.weightKg)}${lastSet.reps ? ` × ${lastSet.reps}` : ''}`}
      </>, `task-meta-num gym-load${change ? ` is-${change.kind}` : ''}`, { 'data-testid': 'last-load', title: change ? change.reason : 'La última vez' });
    }
  } else if (hasDuration) {
    // «+ 2 h de espera»: el tiempo que la tarea sigue sola (lavadora, horno…).
    add('duration', 'duration', <><span className="sr-only">Duración: </span>{formatDuration(totalActiveMinutes)}{isParallel && <span className="task-meta-aside"> + {formatDuration(totalParallelMinutes)} de espera</span>}</>, 'task-meta-num', { title: `Duración: ${durationDescription}${isParallel ? `, más ${formatDuration(totalParallelMinutes)} de espera` : ''}` });
  }
  if (hasPrice) {
    add('price', 'price', <><span className="sr-only">Precio: </span>{task.quantity && task.quantity > 1 && subtasksPrice === 0 ? `${task.quantity} × ${formatEuro(task.price || 0)}` : formatEuro(totalPrice)}</>, 'task-meta-num', { title: `Precio: ${priceDescription}` });
  }
  if (task.isRest) add('rest-badge', null, 'Descanso', 'is-warm');

  // Biblioteca: cómo va, por dónde, dónde se ve y la nota.
  const mediaStatus = mediaStatusLabel(task.mediaType, task.mediaStatus);
  if (mediaStatus) add('media-status', 'library', mediaStatus);
  if (task.mediaSeasonEpisode) add('media-progress', 'library', task.mediaSeasonEpisode, 'task-meta-num');
  if (task.mediaPlatform) add('media-where', 'library', task.mediaPlatform);
  if (task.mediaRating) add('media-rating', 'library', <><Star size={13} fill="currentColor" aria-hidden="true" /><span className="sr-only">Nota: </span>{task.mediaRating}</>, 'task-meta-num task-meta-stars', { title: `${task.mediaRating} de 5 estrellas` });
  if (task.mediaRecommendedBy) add('media-from', 'library', `de ${task.mediaRecommendedBy}`, '', { title: `Recomendado por ${task.mediaRecommendedBy}` });

  // Con racha ya se ve que se repite: la frecuencia sobra (salvo donde la lista mezcla frecuencias).
  const hasStreak = Boolean(streak && streak.count >= 2);
  const isGym = isGymList(task.categoryId, taskList);
  if (cycleBadge && (!isGym || (cycleBadge.label !== 'Semanal' && cycleBadge.type !== 'week')) && (frequencyAsLabel || !hasStreak)) {
    add('frequency', 'frequency', <><span className="sr-only">Se repite </span>{FREQUENCY_WORDS[cycleBadge.label] ?? cycleBadge.label}</>, 'task-meta-glyph', { title: `Se repite: ${cycleBadge.label}` });
  }
  if (streak && hasStreak) {
    add('streak', 'streak', `${streak.count} ${streak.unit} seguid${streak.unit.startsWith('semana') ? 'as' : 'os'}`, 'task-meta-num task-meta-streak', { title: `Racha: ${streak.count} ${streak.unit}` });
  }
  if (task.people?.length) {
    const names = joinNames(task.people);
    items.push(
      <span key="people" className="task-meta-item">
        con {onPersonClick
          ? task.people.map((person, i) => (
            <span key={person}>{i > 0 && (i === task.people!.length - 1 ? ' y ' : ', ')}<span className="apple-person-pill" data-meta-field="person" data-person={person} title={`Lo que has compartido con ${person}`}>{person}</span></span>
          ))
          : names}
      </span>
    );
  }
  if (task.locationName) add('place', 'location', `en ${task.locationName}`, 'apple-location-pill');
  if (task.vibe) add('vibe', null, task.vibe, 'apple-vibe-pill');
  if (task.issuerMask) add('issuer', 'expiration', task.issuerMask, 'apple-card-chip task-meta-num', { title: `Tarjeta o documento: ${task.issuerMask}` });
  if (task.tags?.length) {
    add('tags', 'tags', <><span className="sr-only">Etiquetas: </span>{task.tags.map(tag => `#${tag}`).join(' ')}</>, 'task-meta-tags');
  }
  if (task.completedBy === 'ai') {
    add('completed-by-ai', null, 'la hizo la IA', '', { title: 'Completada por la IA' });
  } else if (task.status !== 'completed' && (task.canAiExecute || AI_CAN_DO.test(`${task.title} ${task.description || ''}`))) {
    add('can-ai-assist', null, 'la puede hacer la IA', '', { title: 'Un asistente conectado puede encargarse de esta tarea' });
  }
  if (inAppListTarget) {
    add('in-app-list', 'in-app-list', `Ver ${inAppListTarget.name}`, 'task-meta-link', { 'data-target-view': `list_${inAppListTarget.id}` });
  }
  if (task.managementUrl) {
    items.push(
      <a key="manage" className="task-meta-item task-meta-link apple-manage-url-btn" href={task.managementUrl.startsWith('http') ? task.managementUrl : `https://${task.managementUrl}`} target="_blank" rel="noopener noreferrer" onClick={(e) => e.stopPropagation()} title="Gestionar o cancelar en su web">Gestionar</a>
    );
  }

  // Tocar un dato abre su edición; el teclado llega por el botón de detalles y el menú contextual.
  const handleMetaClick = (event: MouseEvent<HTMLDivElement>) => {
    const item = (event.target as HTMLElement).closest<HTMLElement>('[data-meta-field]');
    event.stopPropagation();
    const field = item?.dataset.metaField;
    if (field === 'time-of-day' && timeOfDayInfo) {
      updateTask(task.id, { timeOfDay: timeOfDayInfo.next });
      HapticService.selection();
    } else if (field === 'unskip') {
      onUnskip?.();
    } else if (field === 'person' && item?.dataset.person) {
      onPersonClick?.(item.dataset.person);
    } else if (field === 'in-app-list' && item?.dataset.targetView) {
      onNavigateView?.(item.dataset.targetView);
    } else if (field === 'frequency' && onOpenFrequencyPicker) {
      onOpenFrequencyPicker(event);
    } else {
      onEdit(task.id, field && field !== 'list-name' && field !== 'streak' ? field : undefined);
    }
  };

  return (
    <>
      {items.length > 0 && <div className="task-meta-line" onClick={handleMetaClick}>{items}</div>}

      {/* Enlace: una línea con el sitio («doctoralia.es»), no una tarjeta con la URL entera repetida. */}
      {(() => {
        if (!task.url || !task.url.startsWith('http')) return null;
        const isDrive = task.url.includes('drive.google.com');
        const isDocs = task.url.includes('docs.google.com');
        const host = (() => { try { return new URL(task.url).hostname.replace(/^www\./, ''); } catch { return 'Enlace web'; } })();
        const label = isDrive ? 'Google Drive' : isDocs ? 'Google Docs' : host;
        return (
          <a
            href={task.url}
            target="_blank"
            rel="noreferrer"
            className="task-link hit-44"
            title={task.url}
            aria-label={`Abrir ${label} (en otra pestaña)`}
            onClick={e => e.stopPropagation()}
          >
            {isDrive || isDocs ? <FolderOpen size={14} aria-hidden="true" /> : <Link2 size={14} aria-hidden="true" />}
            <span>{label}</span>
          </a>
        );
      })()}
    </>
  );
}
