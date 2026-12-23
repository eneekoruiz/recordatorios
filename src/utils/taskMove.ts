import type { CustomCycle, CustomList, ListSection, TaskItem } from '../models/Task';
import { getSectionPeriodicity, getTaskPeriodicity, stripPeriodicityPrefix, type PeriodicityType } from './sectionRoutine';
import { ROOM_ANY_FREQUENCY_PREFIX, roomKeyOf, roomSectionId } from './limpiezaRooms';
import { isLimpiezaList } from './specialLists';

export interface TaskMoveDestination {
  listId?: string;
  /** Manual sectionId, virtual room id (`sec_limp_room_*`), `vdrop::...` token, or `null` for "Sin sección". */
  sectionId?: string | null;
  /** Explicit cycleId (`cycle_day`, `cycle_week`, `cycle_month`, `cycle_year`, custom) or `null` to clear. */
  cycleId?: string | null;
  timeOfDay?: 'morning' | 'afternoon' | 'night' | null;
  parentId?: string | null;
  /** When dropping onto a non-periodic custom section, keep existing cycle_id if true (defaults to false so tasks don't bounce back). */
  preserveCycleIfNonPeriodicTarget?: boolean;
}

export type VirtualDropTarget =
  | { kind: 'cycle'; listId: string; period: PeriodicityType }
  | { kind: 'list'; listId: string }
  | { kind: 'tod'; timeOfDay: 'morning' | 'afternoon' | 'night' }
  | { kind: 'none'; listId: string }
  | { kind: 'room'; listId: string; period: PeriodicityType | 'any'; roomKey: string };

export function encodeVirtualDropTarget(target: VirtualDropTarget): string {
  switch (target.kind) {
    case 'cycle':
      return `vdrop::cycle::${target.listId}::${target.period}`;
    case 'list':
      return `vdrop::list::${target.listId}`;
    case 'tod':
      return `vdrop::tod::${target.timeOfDay}`;
    case 'none':
      return `vdrop::none::${target.listId}`;
    case 'room':
      return `vdrop::room::${target.listId}::${target.period}::${target.roomKey}`;
  }
}

export function decodeVirtualDropTarget(raw: string | null | undefined): VirtualDropTarget | null {
  if (!raw || typeof raw !== 'string' || !raw.startsWith('vdrop::')) return null;
  const parts = raw.split('::');
  const kind = parts[1];
  if (kind === 'cycle' && parts.length >= 4) {
    const period = parts[3] as PeriodicityType;
    if (['day', 'week', 'month', 'year'].includes(period)) {
      return { kind: 'cycle', listId: parts[2], period };
    }
  } else if (kind === 'list' && parts.length >= 3) {
    return { kind: 'list', listId: parts[2] };
  } else if (kind === 'tod' && parts.length >= 3) {
    const tod = parts[2] as 'morning' | 'afternoon' | 'night';
    if (['morning', 'afternoon', 'night'].includes(tod)) {
      return { kind: 'tod', timeOfDay: tod };
    }
  } else if (kind === 'none' && parts.length >= 3) {
    return { kind: 'none', listId: parts[2] };
  } else if (kind === 'room' && parts.length >= 5) {
    return {
      kind: 'room',
      listId: parts[2],
      period: (parts[3] as PeriodicityType | 'any') || 'any',
      roomKey: parts[4],
    };
  }
  return null;
}

const PERIOD_TO_CYCLE: Record<PeriodicityType, string> = {
  day: 'cycle_day',
  week: 'cycle_week',
  month: 'cycle_month',
  year: 'cycle_year',
};

const CORE_CYCLE_NAMES: Array<{ period: PeriodicityType; name: string }> = [
  { period: 'day', name: 'Diarias' },
  { period: 'week', name: 'Semanales' },
  { period: 'month', name: 'Mensuales' },
  { period: 'year', name: 'Anuales' },
];

export function findMatchingSectionForPeriod(
  listId: string,
  period: PeriodicityType,
  listSections: ListSection[],
  lists: CustomList[]
): ListSection | undefined {
  const candidates = (listSections || []).filter(
    (s) => s.listId === listId && !s.deleted_at && !s.parentId
  );
  return candidates.find((s) => getSectionPeriodicity(s.id, s.name, listSections, lists) === period);
}

/**
 * Computes the complete atomic patch needed when moving a task (via DnD, context menu, batch bar, or drawer)
 * so categoryId, sectionId, cycle_id, legacy title prefixes, and parentId always stay consistent.
 */
export function resolveTaskMovePatch(
  task: TaskItem,
  dest: TaskMoveDestination,
  state: { lists: CustomList[]; listSections: ListSection[]; cycles?: CustomCycle[] }
): { patch: Partial<TaskItem>; descendantPatch: Partial<TaskItem> } {
  const lists = state.lists || [];
  const listSections = state.listSections || [];

  // Decode virtual section drop targets if provided in sectionId
  let resolvedDest: TaskMoveDestination = { ...dest };
  if (typeof dest.sectionId === 'string') {
    const virtual = decodeVirtualDropTarget(dest.sectionId);
    if (virtual) {
      if (virtual.kind === 'cycle') {
        const matchingSec = findMatchingSectionForPeriod(virtual.listId, virtual.period, listSections, lists);
        resolvedDest = {
          ...dest,
          listId: virtual.listId,
          sectionId: matchingSec ? matchingSec.id : null,
          cycleId: PERIOD_TO_CYCLE[virtual.period],
        };
      } else if (virtual.kind === 'list') {
        resolvedDest = {
          ...dest,
          listId: virtual.listId,
          sectionId: null,
          preserveCycleIfNonPeriodicTarget: true,
        };
      } else if (virtual.kind === 'tod') {
        resolvedDest = {
          ...dest,
          timeOfDay: virtual.timeOfDay,
          sectionId: undefined,
          preserveCycleIfNonPeriodicTarget: true,
        };
      } else if (virtual.kind === 'none') {
        resolvedDest = {
          ...dest,
          listId: virtual.listId,
          sectionId: null,
          cycleId: null,
        };
      } else if (virtual.kind === 'room') {
        const currentPeriod = getTaskPeriodicity(task, listSections, lists) || 'week';
        const targetPeriod = virtual.period === 'any' ? currentPeriod : virtual.period;
        const secId = roomSectionId(targetPeriod, virtual.roomKey, listSections, virtual.listId);
        resolvedDest = {
          ...dest,
          listId: virtual.listId,
          sectionId: secId,
          cycleId: PERIOD_TO_CYCLE[targetPeriod],
        };
      }
    }
  }

  // Reject folders as categoryId
  let targetListId = resolvedDest.listId ?? task.categoryId;
  if (targetListId) {
    const listObj = lists.find((l) => l.id === targetListId);
    if (listObj?.isFolder) {
      targetListId = task.categoryId;
    }
  }

  // Resolve target sectionId
  let nextSectionId: string | undefined =
    resolvedDest.sectionId === null
      ? undefined
      : resolvedDest.sectionId !== undefined
        ? resolvedDest.sectionId
        : task.sectionId;

  // Handle legacy continuous-view Limpieza room prefix
  if (typeof nextSectionId === 'string' && nextSectionId.startsWith(ROOM_ANY_FREQUENCY_PREFIX)) {
    const roomKey = roomKeyOf(nextSectionId);
    const taskPeriod = getTaskPeriodicity(task, listSections, lists) || 'week';
    const listForRoom = targetListId || task.categoryId || 'limpieza';
    if (roomKey) {
      nextSectionId = roomSectionId(taskPeriod, roomKey, listSections, listForRoom);
      if (resolvedDest.cycleId === undefined) {
        resolvedDest.cycleId = PERIOD_TO_CYCLE[taskPeriod];
      }
    } else {
      nextSectionId = undefined;
    }
  }

  // If section belongs to a real persisted ListSection, sync targetListId to that section's listId
  const targetSectionObj = nextSectionId
    ? listSections.find((s) => s.id === nextSectionId && !s.deleted_at)
    : undefined;
  if (targetSectionObj && targetSectionObj.listId && (!resolvedDest.listId || resolvedDest.listId === targetSectionObj.listId)) {
    const secList = lists.find((l) => l.id === targetSectionObj.listId);
    if (!secList?.isFolder) {
      targetListId = targetSectionObj.listId;
    }
  } else if (nextSectionId && !targetSectionObj && !resolvedDest.listId) {
    // Virtual canonical cleaning room ids belong to limpieza
    if (nextSectionId.startsWith('sec_limp_') || nextSectionId.startsWith('sec_limpieza_')) {
      const limpiezaList = lists.find((l) => isLimpiezaList(l.id, l));
      if (limpiezaList) targetListId = limpiezaList.id;
    }
  }

  // When moving across lists without specifying a sectionId, clear the old list's sectionId
  const listChanged = Boolean(targetListId && targetListId !== task.categoryId);
  if (listChanged && resolvedDest.sectionId === undefined && !targetSectionObj) {
    nextSectionId = undefined;
  }

  // Determine resulting periodicity / cycle_id
  let nextCycleId: string | undefined = task.cycle_id;
  if (resolvedDest.cycleId !== undefined) {
    nextCycleId = resolvedDest.cycleId === null ? undefined : resolvedDest.cycleId;
  } else if (nextSectionId !== undefined) {
    const isBoredomSection =
      nextSectionId.toLowerCase().includes('aburr') || nextSectionId === 'sec_quehaceres_te_aburres';
    if (isBoredomSection) {
      nextCycleId = undefined;
    } else {
      const targetPeriod = getSectionPeriodicity(nextSectionId, targetSectionObj?.name, listSections, lists);
      if (targetPeriod) {
        nextCycleId = PERIOD_TO_CYCLE[targetPeriod];
      } else if (!resolvedDest.preserveCycleIfNonPeriodicTarget) {
        nextCycleId = undefined;
      }
    }
  } else if (resolvedDest.sectionId === null) {
    // Explicit move to "Sin sección" (or list-only move)
    const isListOnlyMove = listChanged && resolvedDest.cycleId === undefined;
    if (isListOnlyMove && targetListId) {
      const listObj = lists.find((l) => l.id === targetListId);
      const isRoutineCapable = Boolean(
        targetListId !== 'inbox' &&
        (listObj?.listType === 'routines' ||
          isLimpiezaList(targetListId, listObj) ||
          listSections.some((s) => s.listId === targetListId && !s.deleted_at && getSectionPeriodicity(s.id, s.name, listSections, lists)))
      );
      if (!isRoutineCapable) {
        nextCycleId = undefined;
      } else {
        const currentPeriod = getTaskPeriodicity(task, listSections, lists);
        if (currentPeriod) {
          const matched = findMatchingSectionForPeriod(targetListId, currentPeriod, listSections, lists);
          if (matched) nextSectionId = matched.id;
          nextCycleId = PERIOD_TO_CYCLE[currentPeriod];
        } else if (isLimpiezaList(targetListId, listObj)) {
          nextCycleId = 'cycle_week';
        }
      }
    } else if (!resolvedDest.preserveCycleIfNonPeriodicTarget) {
      nextCycleId = undefined;
    } else if (targetListId) {
      // Moving to another list without choosing a section: if destination list is implicitly periodic (e.g. gimnasio), adopt it
      const listObj = lists.find((l) => l.id === targetListId);
      if (listObj && isLimpiezaList(listObj.id, listObj) && !nextCycleId) {
        nextCycleId = 'cycle_week';
      }
    }
  }

  // If changing cycle or section, strip any hardcoded periodicity prefix like "[D] " so shared/periodicity.js doesn't override!
  const cleanedTitle = stripPeriodicityPrefix(task.title);
  const titleChanged = Boolean(task.title && cleanedTitle && cleanedTitle !== task.title);
  const cycleOrSectionChanged = nextCycleId !== task.cycle_id || nextSectionId !== task.sectionId || listChanged;

  // Parent relationship: keep only if explicitly requested or if staying in same list & section
  let nextParentId: string | undefined = task.parentId;
  if (resolvedDest.parentId !== undefined) {
    nextParentId = resolvedDest.parentId === null ? undefined : resolvedDest.parentId;
  } else if (listChanged || nextSectionId !== task.sectionId) {
    nextParentId = undefined;
  }

  const patch: Partial<TaskItem> = {
    categoryId: targetListId,
    sectionId: nextSectionId,
    cycle_id: nextCycleId,
    parentId: nextParentId,
  };

  if (resolvedDest.timeOfDay !== undefined) {
    patch.timeOfDay = resolvedDest.timeOfDay === null ? undefined : resolvedDest.timeOfDay;
  }

  if (cycleOrSectionChanged) {
    if (titleChanged) patch.title = cleanedTitle;
    if ((task as any).frequencyLevel !== undefined) (patch as any).frequencyLevel = undefined;
    if ((task as any).frequency !== undefined) (patch as any).frequency = undefined;
  }

  const descendantPatch: Partial<TaskItem> = {
    categoryId: targetListId,
    sectionId: nextSectionId,
    cycle_id: nextCycleId,
  };
  if (resolvedDest.timeOfDay !== undefined) {
    descendantPatch.timeOfDay = patch.timeOfDay;
  }

  return { patch, descendantPatch };
}

export interface MoveDestinationListGroup {
  listId: string;
  listName: string;
  listColor: string;
  isCurrentList: boolean;
  sections: Array<{
    key: string;
    label: string;
    sectionId: string | null;
    cycleId?: string | null;
    isChild: boolean;
    parentName?: string;
    isVirtualFrequency?: boolean;
  }>;
}

/**
 * Builds the complete list of move targets across ALL non-folder lists (including Bandeja de entrada),
 * all persisted sections/subsections, and virtual routine frequency sections.
 */
export function buildAllMoveDestinations(
  lists: CustomList[],
  listSections: ListSection[],
  currentListId?: string
): MoveDestinationListGroup[] {
  const safeLists = (lists || []).filter(
    (l) => l && !l.deleted_at && !l.isFolder && !l.smartFilter && !l.id.startsWith('user_preferences_') && l.id !== 'primeros_pasos'
  );
  const allSections = (listSections || []).filter((s) => !s.deleted_at);

  const orderedLists: Array<{ id: string; name: string; color: string }> = [
    { id: 'inbox', name: 'Bandeja de entrada', color: '#0a84ff' },
    ...safeLists
      .filter((l) => l.id !== 'inbox')
      .sort((a, b) => (a.order ?? 0) - (b.order ?? 0))
      .map((l) => ({ id: l.id, name: l.name, color: l.color || '#007aff' })),
  ];

  // Sort current list first
  orderedLists.sort((a, b) => {
    if (a.id === currentListId) return -1;
    if (b.id === currentListId) return 1;
    return 0;
  });

  return orderedLists.map((list) => {
    const raw = allSections.filter((s) => s.listId === list.id);
    const parentMap = new Map(raw.map((s) => [s.id, s]));
    const roots = raw.filter((s) => !s.parentId).sort((a, b) => (a.order ?? 0) - (b.order ?? 0));
    const children = raw.filter((s) => s.parentId);

    const sections: MoveDestinationListGroup['sections'] = [];
    roots.forEach((r) => {
      sections.push({
        key: `${list.id}:${r.id}`,
        label: r.name,
        sectionId: r.id,
        isChild: false,
      });
      children
        .filter((c) => c.parentId === r.id)
        .sort((a, b) => (a.order ?? 0) - (b.order ?? 0))
        .forEach((c) => {
          sections.push({
            key: `${list.id}:${c.id}`,
            label: c.name,
            sectionId: c.id,
            isChild: true,
            parentName: r.name,
          });
        });
    });

    const addedIds = new Set(sections.map((s) => s.sectionId));
    raw
      .filter((s) => !addedIds.has(s.id))
      .forEach((s) => {
        const parent = s.parentId ? parentMap.get(s.parentId) : undefined;
        sections.push({
          key: `${list.id}:${s.id}`,
          label: s.name,
          sectionId: s.id,
          isChild: Boolean(parent),
          parentName: parent?.name,
        });
      });

    // Ensure frequency destinations exist for current list or routine-capable lists
    const listObj = safeLists.find((l) => l.id === list.id);
    const hasPeriodicSecs = sections.some((s) => s.sectionId && getSectionPeriodicity(s.sectionId, s.label, allSections, safeLists));
    const supportsVirtualFreq =
      list.id === currentListId ||
      listObj?.listType === 'routines' ||
      isLimpiezaList(list.id, listObj) ||
      hasPeriodicSecs;

    if (supportsVirtualFreq) {
      for (const { period, name } of CORE_CYCLE_NAMES) {
        const alreadyHas = sections.some(
          (s) => s.sectionId && getSectionPeriodicity(s.sectionId, s.label, allSections, safeLists) === period
        );
        if (!alreadyHas) {
          sections.push({
            key: `${list.id}:freq:${period}`,
            label: name,
            sectionId: null,
            cycleId: PERIOD_TO_CYCLE[period],
            isChild: false,
            isVirtualFrequency: true,
          });
        }
      }
    }

    return {
      listId: list.id,
      listName: list.name,
      listColor: list.color,
      isCurrentList: list.id === currentListId,
      sections,
    };
  });
}
