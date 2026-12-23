import type React from 'react';
import { useAppStore } from '../store/useAppStore';
import { HapticService } from '../services/HapticService';
import { showUndoToast } from './undoToast';
import { findMatchingSectionForPeriod } from './taskMove';
import type { PeriodicityType } from './sectionRoutine';

export type SidebarDropType = 'list' | 'cycle' | 'smart' | 'trash';

export function hasTaskDragPayload(e: React.DragEvent): boolean {
  return e.dataTransfer.types.includes('text/task-id') || e.dataTransfer.types.includes('text/plain');
}

export function extractDraggedTaskId(e: React.DragEvent): string {
  return e.dataTransfer.getData('text/task-id') || e.dataTransfer.getData('text/plain');
}

export function handleSidebarTaskDrop(taskId: string, dropType: SidebarDropType, dropId: string): boolean {
  if (!taskId || !dropType || !dropId) return false;
  const store = useAppStore.getState();
  const task = store.tasks[taskId];
  if (!task) return false;

  if (dropType === 'list') {
    if (dropId === 'inbox') {
      store.moveTaskToDestination(taskId, { listId: 'inbox', sectionId: null });
      HapticService.notification('success');
      if (typeof window !== 'undefined') {
        window.dispatchEvent(new CustomEvent('show-toast', { detail: `«${task.title}» movido a Bandeja de entrada` }));
      }
      return true;
    }
    const targetList = store.lists.find((l) => l.id === dropId);
    if (!targetList || targetList.isFolder || targetList.smartFilter) return false;
    store.moveTaskToDestination(taskId, { listId: targetList.id, sectionId: null });
    HapticService.notification('success');
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('show-toast', { detail: `«${task.title}» movido a ${targetList.name}` }));
    }
    return true;
  }

  if (dropType === 'cycle') {
    const periodMap: Record<string, PeriodicityType> = {
      cycle_day: 'day',
      cycle_week: 'week',
      cycle_month: 'month',
      cycle_year: 'year',
    };
    const period = periodMap[dropId];
    const matchingSec = period && task.categoryId
      ? findMatchingSectionForPeriod(task.categoryId, period, store.listSections || [], store.lists)
      : undefined;

    store.moveTaskToDestination(taskId, {
      cycleId: dropId,
      sectionId: matchingSec ? matchingSec.id : undefined,
      preserveCycleIfNonPeriodicTarget: true,
    });
    const cycleObj = store.cycles.find((c) => c.id === dropId);
    HapticService.notification('success');
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('show-toast', {
        detail: `«${task.title}» cambiado a ${cycleObj?.name || dropId}`
      }));
    }
    return true;
  }

  if (dropType === 'smart') {
    if (dropId === 'smart_today') {
      const d = new Date();
      d.setHours(18, 0, 0, 0);
      store.updateTask(taskId, { dueDate: d.toISOString() });
      HapticService.notification('success');
      if (typeof window !== 'undefined') {
        window.dispatchEvent(new CustomEvent('show-toast', { detail: `«${task.title}» programado para Hoy` }));
      }
      return true;
    }
    if (dropId === 'smart_flagged') {
      store.updateTask(taskId, { flagged: true });
      HapticService.notification('success');
      if (typeof window !== 'undefined') {
        window.dispatchEvent(new CustomEvent('show-toast', { detail: `«${task.title}» marcado` }));
      }
      return true;
    }
    if (dropId === 'smart_completed') {
      store.toggleTask(taskId, false);
      HapticService.notification('success');
      return true;
    }
    return false;
  }

  if (dropType === 'trash') {
    store.deleteTask(taskId);
    HapticService.impact('medium');
    showUndoToast(`«${task.title}» movido a la papelera`, () => {
      useAppStore.getState().restoreTask(taskId);
    });
    return true;
  }

  return false;
}
