import type { CurrencyCode, SnoozePreset } from '../models/Task';

export const SYSTEM_LIST_IDS = new Set<string>([
  'user_preferences_smart_lists',
  'user_preferences_cycle_visibility',
  'user_preferences_app_settings',
]);

export function isSystemPreferenceList(id?: string | null): boolean {
  return Boolean(id && SYSTEM_LIST_IDS.has(id));
}

export function toValidDate(value: Date | string | number | null | undefined): Date | null {
  if (value === null || value === undefined || value === '') return null;
  const date = value instanceof Date ? new Date(value.getTime()) : new Date(value);
  return Number.isNaN(date.getTime()) ? null : date;
}

export function getLocalDateKey(value: Date | string | number): string {
  const d = toValidDate(value);
  if (!d) return '';
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export function isSameLocalDay(
  a: Date | string | number | null | undefined,
  b: Date | string | number | null | undefined
): boolean {
  if (a === null || a === undefined || b === null || b === undefined) return false;
  const keyA = getLocalDateKey(a);
  const keyB = getLocalDateKey(b);
  return Boolean(keyA && keyB && keyA === keyB);
}

export function isOverdueLocal(dueDate?: string): boolean {
  const d = toValidDate(dueDate);
  if (!d) return false;
  const now = new Date();
  const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const dueDay = new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
  return dueDay < startOfToday;
}

export function isFutureLocal(dueDate?: string): boolean {
  const d = toValidDate(dueDate);
  if (!d) return false;
  const now = new Date();
  const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const dueDay = new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
  if (dueDay > startOfToday) return true;
  if (dueDay === startOfToday) return d.getTime() > now.getTime();
  return false;
}

export function parseLocalDateInput(yyyyMmDd: string): Date | null {
  if (!yyyyMmDd || typeof yyyyMmDd !== 'string') return null;
  const parts = yyyyMmDd.split('-').map(Number);
  if (parts.length !== 3 || parts.some((n) => !Number.isFinite(n))) return null;
  const [y, m, d] = parts;
  if (m < 1 || m > 12 || d < 1 || d > 31) return null;
  const date = new Date(y, m - 1, d, 12, 0, 0, 0);
  if (date.getFullYear() !== y || date.getMonth() !== m - 1 || date.getDate() !== d) {
    return null;
  }
  return date;
}

export function formatLocalDateInput(date: Date): string {
  const key = getLocalDateKey(date);
  return key || getLocalDateKey(new Date());
}

export function getSnoozeDate(preset: SnoozePreset, referenceDate: Date = new Date()): Date {
  const base = new Date(
    referenceDate.getFullYear(),
    referenceDate.getMonth(),
    referenceDate.getDate(),
    12,
    0,
    0,
    0
  );
  if (preset === 'today') {
    return base;
  }
  if (preset === 'tomorrow') {
    base.setDate(base.getDate() + 1);
    return base;
  }
  if (preset === 'weekend') {
    const day = base.getDay();
    const delta = (6 - day + 7) % 7 || 7;
    base.setDate(base.getDate() + delta);
    return base;
  }
  // next_week -> upcoming Monday
  const day = base.getDay();
  const delta = (8 - day) % 7 || 7;
  base.setDate(base.getDate() + delta);
  return base;
}

export function formatRelativeDueDate(dueDate: string, referenceDate: Date = new Date()): string {
  const d = toValidDate(dueDate);
  if (!d) return '';
  const dueMid = new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
  const refMid = new Date(
    referenceDate.getFullYear(),
    referenceDate.getMonth(),
    referenceDate.getDate()
  ).getTime();
  const diffDays = Math.round((dueMid - refMid) / 86400000);
  if (diffDays === 0) return 'Hoy';
  if (diffDays === 1) return 'Mañana';
  if (diffDays === -1) return 'Ayer';
  return d.toLocaleDateString('es-ES', {
    day: 'numeric',
    month: 'short',
    ...(d.getFullYear() !== referenceDate.getFullYear() ? { year: 'numeric' } : {}),
  });
}

export function getISOWeekKey(date: Date): string {
  const local = new Date(date.getFullYear(), date.getMonth(), date.getDate());
  const dayNum = local.getDay() || 7;
  local.setDate(local.getDate() + 4 - dayNum);
  const yearStart = new Date(local.getFullYear(), 0, 1);
  const weekNo = Math.ceil(((local.getTime() - yearStart.getTime()) / 86400000 + 1) / 7);
  return `${local.getFullYear()}-W${String(weekNo).padStart(2, '0')}`;
}

export function normalizePriority(p: unknown): 'none' | 'low' | 'medium' | 'high' {
  if (p === 'high' || p === 1 || p === '1') return 'high';
  if (p === 'medium' || p === 5 || p === '5') return 'medium';
  if (p === 'low' || p === 9 || p === '9') return 'low';
  return 'none';
}

export function formatCurrency(amount: number, currency: CurrencyCode = 'EUR'): string {
  const safe = Number.isFinite(amount) ? amount : 0;
  try {
    return new Intl.NumberFormat('es-ES', {
      style: 'currency',
      currency,
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    }).format(safe);
  } catch {
    return `${getCurrencySymbol(currency)}${safe.toFixed(2)}`;
  }
}

export function getCurrencySymbol(currency: CurrencyCode = 'EUR'): string {
  if (currency === 'USD') return '$';
  if (currency === 'GBP') return '£';
  return '€';
}

export function getUserProfileInfo(emailFromStore?: string | null): {
  email: string;
  displayName: string;
  initial: string;
} {
  const stored = typeof localStorage !== 'undefined' ? localStorage.getItem('userEmail') : null;
  const email = (emailFromStore || stored || '').trim();
  if (!email) {
    return { email: 'Modo local', displayName: 'Mi Espacio', initial: 'R' };
  }
  const localPart = email.split('@')[0] || email;
  const words = localPart
    .split(/[._-]+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w.charAt(0).toUpperCase() + w.slice(1));
  const displayName = words.length > 0 ? words.join(' ') : email;
  const initial = displayName.charAt(0).toUpperCase() || 'U';
  return { email, displayName, initial };
}
