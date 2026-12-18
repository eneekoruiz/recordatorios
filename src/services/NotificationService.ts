import type { CustomCycle, TaskItem } from '../models/Task';
import { getLocalDateKey, isSameLocalDay, toValidDate } from '../utils/dateUtils';
import { isCompletedInCurrentPeriod } from './TaskService';
import { SoundService } from './SoundService';

export class NotificationService {
  private static instance: NotificationService;
  private intervalId: number | null = null;
  private firedKeys = new Set<string>();
  private currentDayKey = getLocalDateKey(new Date());
  public hasPermission = false;
  public permissionDenied = false;

  private constructor() {
    if (typeof window !== 'undefined' && 'Notification' in window) {
      this.hasPermission = Notification.permission === 'granted';
      this.permissionDenied = Notification.permission === 'denied';
    }
  }

  public static getInstance(): NotificationService {
    if (!NotificationService.instance) {
      NotificationService.instance = new NotificationService();
    }
    return NotificationService.instance;
  }

  public getPermissionState(): NotificationPermission | 'unsupported' {
    if (typeof window === 'undefined' || !('Notification' in window)) {
      return 'unsupported';
    }
    return Notification.permission;
  }

  public async requestPermissions(): Promise<boolean> {
    try {
      if (typeof window === 'undefined' || !('Notification' in window)) {
        this.permissionDenied = true;
        return false;
      }

      if (Notification.permission === 'granted') {
        this.hasPermission = true;
        this.permissionDenied = false;
        return true;
      }

      if (Notification.permission === 'denied') {
        this.permissionDenied = true;
        this.hasPermission = false;
        return false;
      }

      const permission = await Notification.requestPermission();
      this.hasPermission = permission === 'granted';
      this.permissionDenied = permission === 'denied';
      return this.hasPermission;
    } catch {
      this.permissionDenied = true;
      return false;
    }
  }

  public startScheduler(
    getTasks: () => TaskItem[],
    getCycles: () => CustomCycle[] = () => []
  ) {
    if (this.intervalId !== null) return;

    const tick = () => {
      try {
        this.checkAndFireAlerts(getTasks(), getCycles());
      } catch {
        // Resilient background check
      }
    };

    this.intervalId = window.setInterval(tick, 20000);
    tick();
  }

  public stopScheduler() {
    if (this.intervalId !== null) {
      window.clearInterval(this.intervalId);
      this.intervalId = null;
    }
  }

  private checkAndFireAlerts(tasks: TaskItem[], cycles: CustomCycle[]) {
    const now = new Date();
    const todayKey = getLocalDateKey(now);
    if (todayKey !== this.currentDayKey) {
      this.currentDayKey = todayKey;
      this.firedKeys.clear();
    }

    const currentHours = String(now.getHours()).padStart(2, '0');
    const currentMinutes = String(now.getMinutes()).padStart(2, '0');
    const currentTime = `${currentHours}:${currentMinutes}`;
    const nowMs = now.getTime();

    if (typeof window !== 'undefined' && 'Notification' in window) {
      this.hasPermission = Notification.permission === 'granted';
    }

    for (const task of tasks) {
      if (!task || task.deleted_at) continue;
      if (task.status === 'completed' || task.completed_at) continue;
      if (isCompletedInCurrentPeriod(task, cycles)) continue;
      if (!task.alerts || task.alerts.length === 0) continue;

      const isDueTodayOrActive =
        !task.dueDate || isSameLocalDay(task.dueDate, now) || Boolean(task.cycle_id);

      for (const alert of task.alerts) {
        if (!alert) continue;
        if (alert.id && task.completedAlerts?.includes(alert.id)) continue;

        if (alert.type === 'at_time' && alert.time && isDueTodayOrActive) {
          if (alert.time === currentTime) {
            const key = `${todayKey}::${task.id}::${alert.id || alert.time}`;
            if (!this.firedKeys.has(key)) {
              this.firedKeys.add(key);
              this.fireNotification(task.title, task.id, key);
            }
          }
        } else if (
          alert.type === 'before' &&
          typeof alert.offsetMinutes === 'number' &&
          task.dueDate
        ) {
          const due = toValidDate(task.dueDate);
          if (!due) continue;
          const triggerMs = due.getTime() - alert.offsetMinutes * 60000;
          if (nowMs >= triggerMs && nowMs < triggerMs + 120000) {
            const key = `${todayKey}::${task.id}::before::${alert.offsetMinutes}`;
            if (!this.firedKeys.has(key)) {
              this.firedKeys.add(key);
              this.fireNotification(task.title, task.id, key);
            }
          }
        }
      }
    }
  }

  private fireNotification(title: string, taskId: string, tag: string) {
    try {
      if (typeof window !== 'undefined') {
        window.dispatchEvent(
          new CustomEvent('show-toast', { detail: `⏰ Recordatorio: ${title}` })
        );
      }
      SoundService.playPop();

      if (this.hasPermission && typeof window !== 'undefined' && 'Notification' in window) {
        const notification = new Notification('Recordatorio', {
          body: title,
          icon: '/favicon.svg',
          tag,
          requireInteraction: true,
        });

        notification.onclick = () => {
          window.focus();
          window.dispatchEvent(new CustomEvent('open-task-drawer', { detail: taskId }));
          notification.close();
        };
      }
    } catch {
      // Silencioso
    }
  }
}
