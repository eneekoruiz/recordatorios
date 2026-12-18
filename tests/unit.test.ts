import test from 'node:test';
import assert from 'node:assert/strict';

import { parseNaturalLanguage } from '../src/utils/nlp.ts';
import {
  formatCurrency,
  formatLocalDateInput,
  formatRelativeDueDate,
  getISOWeekKey,
  getLocalDateKey,
  getSnoozeDate,
  getUserProfileInfo,
  isFutureLocal,
  isOverdueLocal,
  isSameLocalDay,
  isSystemPreferenceList,
  normalizePriority,
  parseLocalDateInput,
} from '../src/utils/dateUtils.ts';
import {
  computeAnalyticsMetrics,
  isCompletedInCurrentPeriod,
  wouldCreateDependencyCycle,
} from '../src/services/TaskService.ts';
import type { CustomCycle, CustomList, TaskItem, ZenSession } from '../src/models/Task.ts';

const SAMPLE_CYCLES: CustomCycle[] = [
  { id: 'cycle_day', name: 'Diario', daysValue: 1, isPinned: true, icon: 'sun' },
  { id: 'cycle_week', name: 'Semanal', daysValue: 7, isPinned: true, icon: 'calendar' },
  { id: 'cycle_month', name: 'Mensual', daysValue: 30, isPinned: true, icon: 'moon' },
  { id: 'cycle_year', name: 'Anual', daysValue: 365, isPinned: true, icon: 'globe' },
  { id: 'cycle_biweek', name: 'Quincenal', daysValue: 14, isPinned: true, icon: 'sparkles' },
];

test('parseNaturalLanguage extracts fields and strips dates/times from cleanTitle', () => {
  const ref = new Date(2026, 4, 10, 9, 0, 0); // 10 mayo 2026
  const res = parseNaturalLanguage('Comprar pan mañana a las 18:30 !alta @Compras', ref);

  assert.equal(res.cleanTitle, 'Comprar pan');
  assert.deepEqual(res.times, ['18:30']);
  assert.equal(res.suggestedPriority, 'high');
  assert.equal(res.suggestedCategory, 'compras');
  assert.ok(res.suggestedDueDate);
  assert.equal(getLocalDateKey(res.suggestedDueDate), '2026-05-11');
});

test('parseNaturalLanguage supports explicit Spanish dates, relative hours/days, and cycles', () => {
  const ref = new Date(2026, 4, 10, 9, 0, 0); // 10 mayo 2026

  const explicit = parseNaturalLanguage('Pagar alquiler el 25/05 #mensual', ref);
  assert.equal(explicit.cleanTitle, 'Pagar alquiler');
  assert.equal(explicit.suggestedCycleId, 'cycle_month');
  assert.ok(explicit.suggestedDueDate);
  assert.equal(getLocalDateKey(explicit.suggestedDueDate), '2026-05-25');

  const spanishMonth = parseNaturalLanguage('Cita dentista 15 de junio mediodía', ref);
  assert.equal(spanishMonth.cleanTitle, 'Cita dentista');
  assert.deepEqual(spanishMonth.times, ['12:00']);
  assert.ok(spanishMonth.suggestedDueDate);
  assert.equal(getLocalDateKey(spanishMonth.suggestedDueDate), '2026-06-15');

  const inHours = parseNaturalLanguage('Revisar horno en 2 horas', ref);
  assert.equal(inHours.cleanTitle, 'Revisar horno');
  assert.deepEqual(inHours.times, ['11:00']);
});

test('parseNaturalLanguage preserves fallback title if input only has date', () => {
  const ref = new Date(2026, 4, 10, 9, 0, 0);
  const res = parseNaturalLanguage('mañana', ref);
  assert.equal(res.cleanTitle, 'mañana');
  assert.ok(res.suggestedDueDate);
});

test('dateUtils handles local calendar days, date inputs, ISO weeks, and helpers safely', () => {
  const parsed = parseLocalDateInput('2026-05-15');
  assert.ok(parsed);
  assert.equal(formatLocalDateInput(parsed), '2026-05-15');
  assert.equal(parseLocalDateInput(''), null);
  assert.equal(parseLocalDateInput('2026-02-31'), null);

  // Monday and Sunday of same ISO week share week key; next Monday starts a new key
  const monday = new Date(2026, 11, 14, 10, 0, 0); // Mon Dec 14, 2026
  const sunday = new Date(2026, 11, 20, 22, 0, 0); // Sun Dec 20, 2026
  const nextMonday = new Date(2026, 11, 21, 8, 0, 0); // Mon Dec 21, 2026
  assert.equal(getISOWeekKey(monday), getISOWeekKey(sunday));
  assert.notEqual(getISOWeekKey(sunday), getISOWeekKey(nextMonday));

  const yesterday = new Date(Date.now() - 86400000).toISOString();
  const tomorrow = new Date(Date.now() + 86400000).toISOString();
  assert.equal(isOverdueLocal(yesterday), true);
  assert.equal(isOverdueLocal(tomorrow), false);
  assert.equal(isFutureLocal(tomorrow), true);
  assert.equal(isSameLocalDay(new Date(), new Date()), true);

  assert.equal(isSystemPreferenceList('user_preferences_smart_lists'), true);
  assert.equal(isSystemPreferenceList('user_preferences_cycle_visibility'), true);
  assert.equal(isSystemPreferenceList('compras'), false);

  assert.equal(normalizePriority(1), 'high');
  assert.equal(normalizePriority(5), 'medium');
  assert.equal(normalizePriority(9), 'low');
  assert.equal(normalizePriority('medium'), 'medium');
  assert.equal(normalizePriority(undefined), 'none');

  const profile = getUserProfileInfo('eneko.ruiz@example.com');
  assert.equal(profile.displayName, 'Eneko Ruiz');
  assert.equal(profile.initial, 'E');

  assert.ok(formatCurrency(12.5, 'EUR').includes('12,50'));
  assert.ok(formatCurrency(12.5, 'USD').includes('$'));
});

test('TaskService checks recurring completion periods and dependency cycles', () => {
  const now = new Date();
  const todayCompletion = now.getTime();
  const eightDaysAgo = now.getTime() - 8 * 86400000;

  assert.equal(
    isCompletedInCurrentPeriod({ cycle_id: 'cycle_day', completionHistory: [todayCompletion] }, SAMPLE_CYCLES),
    true
  );
  assert.equal(
    isCompletedInCurrentPeriod({ cycle_id: 'cycle_day', completionHistory: [eightDaysAgo] }, SAMPLE_CYCLES),
    false
  );

  // Weekly cycle resets on calendar week boundary (Monday)
  const dayOfWeek = now.getDay() || 7;
  const thisMondayMs = new Date(now.getFullYear(), now.getMonth(), now.getDate() - (dayOfWeek - 1), 10, 0, 0).getTime();
  const prevSundayMs = new Date(now.getFullYear(), now.getMonth(), now.getDate() - dayOfWeek, 18, 0, 0).getTime();
  assert.equal(
    isCompletedInCurrentPeriod({ cycle_id: 'cycle_week', completionHistory: [thisMondayMs] }, SAMPLE_CYCLES),
    true
  );
  assert.equal(
    isCompletedInCurrentPeriod({ cycle_id: 'cycle_week', completionHistory: [prevSundayMs] }, SAMPLE_CYCLES),
    false
  );

  // Dependency cycle detection
  const taskMap: Record<string, TaskItem> = {
    a: { id: 'a', user_id: 'u', type: 'task', title: 'A', status: 'pending', blockedBy: ['b'], created_at: '', updated_at: '', version: 1 },
    b: { id: 'b', user_id: 'u', type: 'task', title: 'B', status: 'pending', blockedBy: ['c'], created_at: '', updated_at: '', version: 1 },
    c: { id: 'c', user_id: 'u', type: 'task', title: 'C', status: 'pending', blockedBy: [], created_at: '', updated_at: '', version: 1 },
  };
  assert.equal(wouldCreateDependencyCycle('c', 'a', taskMap), true);
  assert.equal(wouldCreateDependencyCycle('a', 'c', taskMap), false);
});

test('computeAnalyticsMetrics computes real streaks, 7-day chart, 84-day heatmap, Zen, and finance', () => {
  const ref = new Date(2026, 4, 10, 14, 0, 0);
  const d0 = new Date(2026, 4, 10, 10, 0, 0).getTime();
  const d1 = new Date(2026, 4, 9, 10, 0, 0).getTime();
  const d2 = new Date(2026, 4, 8, 10, 0, 0).getTime();
  const old1 = new Date(2026, 3, 1, 10, 0, 0).getTime();
  const old2 = new Date(2026, 3, 2, 10, 0, 0).getTime();

  const tasks: TaskItem[] = [
    {
      id: 't1',
      user_id: 'u',
      categoryId: 'compras',
      type: 'task',
      title: 'Leche',
      status: 'completed',
      isDetailed: true,
      price: 2.5,
      quantity: 2,
      completionHistory: [d0, d1, d2],
      created_at: new Date(d2).toISOString(),
      updated_at: new Date(d0).toISOString(),
      version: 1,
    },
    {
      id: 't2',
      user_id: 'u',
      categoryId: 'compras',
      type: 'task',
      title: 'Pan',
      status: 'pending',
      isDetailed: true,
      price: 1.5,
      quantity: 1,
      completionHistory: [old1, old2],
      created_at: new Date(old1).toISOString(),
      updated_at: new Date(old2).toISOString(),
      version: 1,
    },
  ];

  const lists: CustomList[] = [
    { id: 'compras', name: 'Compras', color: '#ff9500' },
  ];

  const zen: ZenSession[] = [
    { id: 'z1', taskId: 't1', taskTitle: 'Leche', durationSeconds: 1500, completedAt: new Date(d0).toISOString(), mode: 'focus' },
    { id: 'z2', taskId: 't1', taskTitle: 'Leche', durationSeconds: 300, completedAt: new Date(d0).toISOString(), mode: 'break' },
  ];

  const metrics = computeAnalyticsMetrics(tasks, SAMPLE_CYCLES, lists, zen, ref);

  assert.equal(metrics.currentStreak, 3);
  assert.equal(metrics.bestStreak, 3);
  assert.equal(metrics.totalCompleted, 1);
  assert.equal(metrics.totalPending, 1);
  assert.equal(metrics.completionRate, 50);
  assert.equal(metrics.last7Days.length, 7);
  assert.equal(metrics.last7Days[6].label, 'Hoy');
  assert.equal(metrics.last7Days[6].count, 1);
  assert.equal(metrics.last7Days[5].count, 1);
  assert.equal(metrics.last7Days[4].count, 1);
  assert.equal(metrics.heatmap84Days.length, 84);
  assert.equal(metrics.totalZenMinutes, 25);
  assert.equal(metrics.zenSessionCount, 1);
  assert.equal(metrics.financialSummary.completedCost, 5);
  assert.equal(metrics.financialSummary.pendingCost, 1.5);
});

test('getSnoozeDate and formatRelativeDueDate handle snooze presets and Spanish labels', () => {
  const wednesday = new Date(2026, 4, 13, 18, 45, 0); // Wed May 13, 2026
  assert.equal(getLocalDateKey(getSnoozeDate('today', wednesday)), '2026-05-13');
  assert.equal(getLocalDateKey(getSnoozeDate('tomorrow', wednesday)), '2026-05-14');
  assert.equal(getLocalDateKey(getSnoozeDate('weekend', wednesday)), '2026-05-16'); // Sat
  assert.equal(getLocalDateKey(getSnoozeDate('next_week', wednesday)), '2026-05-18'); // Mon

  const saturday = new Date(2026, 4, 16, 10, 0, 0); // Sat May 16, 2026 -> next Saturday
  assert.equal(getLocalDateKey(getSnoozeDate('weekend', saturday)), '2026-05-23');

  const monday = new Date(2026, 4, 18, 10, 0, 0); // Mon May 18, 2026 -> next Monday
  assert.equal(getLocalDateKey(getSnoozeDate('next_week', monday)), '2026-05-25');

  assert.equal(formatRelativeDueDate(new Date(2026, 4, 13, 9, 0).toISOString(), wednesday), 'Hoy');
  assert.equal(formatRelativeDueDate(new Date(2026, 4, 14, 9, 0).toISOString(), wednesday), 'Mañana');
  assert.equal(formatRelativeDueDate(new Date(2026, 4, 12, 9, 0).toISOString(), wednesday), 'Ayer');
  assert.ok(formatRelativeDueDate(new Date(2026, 5, 20, 12, 0).toISOString(), wednesday).includes('20'));
  assert.ok(formatRelativeDueDate(new Date(2027, 0, 5, 12, 0).toISOString(), wednesday).includes('2027'));
});
