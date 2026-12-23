import { useState, useEffect, useRef } from 'react';
import { useAppStore } from '../store/useAppStore';
import { 
  formatSectionTitle, 
  getTaskPeriodicity, 
  getSectionPeriodicity,
  stripPeriodicityPrefix,
  getPeriodicityFromPrefix
} from '../utils/sectionRoutine';
import { normalizeTaskPrices } from '../utils/priceExtractor';
import { ensureLimpiezaSections, getRoomForCleaningTask, isGymList } from '../utils/specialLists';
import { semanticKey, normalizeTitle } from '../utils/taskDeduplication';
import { runContentMigrations } from '../utils/contentMigrations';
import type { TaskItem } from '../models/Task';
import { createDefaultGymRoutine, ensureAllGymRoutinesExist } from '../utils/gymExercises';
import { planGymRestsForSection } from '../utils/gymRests';
import { getStartOfWeek, getStartOfNextWeek } from '../services/TaskService';

export function planCompraTaskNormalization(
  t: TaskItem,
  compraListId: string,
  nowIso: string = new Date().toISOString()
): TaskItem | null {
  let targetSec: string | undefined;
  let targetCycle: string | undefined;
  if (t.sectionId === 'compra_cuanto_antes' || t.sectionId === 'sec_compra_cuanto_antes') {
    targetSec = `sec_${compraListId}_cuanto_antes`;
  } else if (t.sectionId === 'compra_wish_list' || t.sectionId === 'sec_compra_wish_list') {
    targetSec = `sec_${compraListId}_wish_list`;
  } else if (t.sectionId === 'compra_mensual' || t.sectionId === 'sec_compra_mensual' || t.sectionId === 'sec_compra_mensuales') {
    targetSec = `sec_${compraListId}_mensuales`;
    targetCycle = 'cycle_month';
  } else if (t.sectionId === 'compra_anual' || t.sectionId === 'sec_compra_anual' || t.sectionId === 'sec_compra_anuales') {
    targetSec = `sec_${compraListId}_anuales`;
    targetCycle = 'cycle_year';
  }
  if (!targetSec) return null;
  if (targetSec === t.sectionId && (!targetCycle || t.cycle_id === targetCycle)) {
    return null;
  }
  return {
    ...t,
    sectionId: targetSec,
    ...(targetCycle ? { cycle_id: targetCycle } : {}),
    updated_at: nowIso,
    _is_dirty: true,
  };
}

/** Semana (o día) nuevo: los ejercicios vuelven a estar pendientes, con su historial intacto. */
function renewGymProgress(allGymTasks: TaskItem[], updateTask: (id: string, updates: Partial<TaskItem>) => void) {
  const now = new Date();
  const currentWeekStart = getStartOfWeek(now).getTime();
  const currentWeekEnd = getStartOfNextWeek(now).getTime();
  const todayStr = now.toDateString();

  allGymTasks.forEach(t => {
    const isDaily = t.sectionId === 'sec_gym_diaria' || /diari|core|estiramiento/i.test(t.sectionId || '') || /diari|core|estiramiento/i.test(t.title || '');
    const expectedCycle = isDaily ? 'cycle_day' : 'cycle_week';

    const cycleUpdate: Partial<TaskItem> = {};
    if (t.cycle_id !== expectedCycle) {
      cycleUpdate.cycle_id = expectedCycle;
    }

    const history = t.completionHistory;
    const hasHistory = Array.isArray(history) && history.length > 0;

    if (expectedCycle === 'cycle_week') {
      const doneThisWeek = hasHistory && history.some(ts => {
        const time = typeof ts === 'number' ? ts : new Date(ts).getTime();
        return time >= currentWeekStart && time < currentWeekEnd;
      });
      const updatedTime = t.updated_at ? new Date(t.updated_at).getTime() : 0;
      const updatedThisWeek = updatedTime >= currentWeekStart && updatedTime < currentWeekEnd;

      // Si no se ha completado esta semana pero arrastra status 'completed' o series de semanas pasadas:
      if (!doneThisWeek) {
        if (t.status === 'completed') {
          cycleUpdate.status = 'pending';
        }
        if ((t.currentCount || 0) > 0 && !updatedThisWeek) {
          cycleUpdate.currentCount = 0;
        }
      }
    } else if (expectedCycle === 'cycle_day') {
      const doneToday = hasHistory && history.some(ts => new Date(ts).toDateString() === todayStr);
      const updatedToday = t.updated_at ? new Date(t.updated_at).toDateString() === todayStr : false;

      if (!doneToday) {
        if (t.status === 'completed') {
          cycleUpdate.status = 'pending';
        }
        if ((t.currentCount || 0) > 0 && !updatedToday) {
          cycleUpdate.currentCount = 0;
        }
      }
    }

    if (Object.keys(cycleUpdate).length > 0) {
      updateTask(t.id, cycleUpdate);
    }
  });
}

/** Cuenta sin estrenar: ni listas ni recordatorios, y todavía no se ha elegido con cuáles empezar. */
export function isBrandNewAccount(state: { lists: unknown[]; tasks: Record<string, TaskItem>; accountSetup?: string }): boolean {
  return state.accountSetup !== 'chosen' && !state.lists.length && !Object.values(state.tasks || {}).some((t) => !t.deleted_at);
}

/** Las pruebas antiguas parten de las listas de siempre; las del alta lo desactivan con __E2E_NEW_ACCOUNT__. */
const wantsClassicSeed = () => {
  const w = window as unknown as { __E2E__?: boolean; __E2E_NEW_ACCOUNT__?: boolean };
  return Boolean(w.__E2E__ && !w.__E2E_NEW_ACCOUNT__);
};

export function useDataHygiene(hasHydrated: boolean, canSeedDefaults = true): boolean {
  const [isDone, setIsDone] = useState(false);
  const initDoneRef = useRef(false);
  const seededAfterSyncRef = useRef(false);
  useEffect(() => {
    if (!hasHydrated || !canSeedDefaults) return;
    if (initDoneRef.current && seededAfterSyncRef.current) {
      setIsDone(true);
      return;
    }
    initDoneRef.current = true;
    seededAfterSyncRef.current = true;
    const state = useAppStore.getState();
    const lists = state.lists;

    // Una cuenta nueva elige sus listas en la bienvenida, y quien ya eligió no recibe contenido añadido.
    // Lo de abajo solo mantiene al día las cuentas anteriores a esa pantalla.
    if (state.accountSetup === 'chosen' || (isBrandNewAccount(state) && !wantsClassicSeed())) {
      const gymIds = new Set(lists.filter((l) => isGymList(l.id, l)).map((l) => l.id));
      if (gymIds.size) {
        renewGymProgress(Object.values(state.tasks).filter((t) => !t.deleted_at && gymIds.has(t.categoryId || '')), state.updateTask);
      }
      state.cleanupDataHygiene();
      setIsDone(true);
      return;
    }

    // Verificar si la guía ya fue ocultada o completada (localmente o en la nube)
    const isCloudHidden = false; // la preferencia de la nube llega vía User.preferences (hideOnboarding)
    const isLocalHidden = localStorage.getItem('hide_onboarding_guide') === 'true';

    // Comprobar si el usuario ya es un usuario con datos reales (tareas o listas personalizadas)
    const existingTasksList = Object.values(state.tasks || {});
    const hasRealTasks = existingTasksList.some(t => !t.deleted_at && t.categoryId !== 'primeros_pasos');
    const hasCustomLists = (lists || []).some(l => 
      l.id !== 'primeros_pasos' && 
      l.id !== 'inbox' && 
      !l.id.startsWith('user_preferences_') &&
      !['compras', 'personal', 'trabajo', 'care', 'quehaceres', 'limpieza', 'caducidades', 'que_he_hecho'].includes(l.id)
    );
    const isEstablishedUser = hasRealTasks || hasCustomLists;
    const isHidden = isLocalHidden || isCloudHidden || isEstablishedUser;

    if (isEstablishedUser && !isLocalHidden) {
      localStorage.setItem('hide_onboarding_guide', 'true');
    }

    if (isHidden) {
      if (state.pinnedSmartLists?.includes('smart_primeros_pasos')) {
        const cleaned = state.pinnedSmartLists.filter(id => id !== 'smart_primeros_pasos');
        useAppStore.setState({ pinnedSmartLists: cleaned });
      }
      if (lists?.some(l => l.id === 'primeros_pasos')) {
        state.removeList('primeros_pasos');
      }
      existingTasksList.forEach(t => {
        if (t.categoryId === 'primeros_pasos' || t.id.startsWith('task_onboarding_')) {
          state.deleteTask(t.id);
        }
      });
    }

    const activeTasks = Object.values(state.tasks || {}).filter((t: any) => !t.deleted_at);

    // Hygiene: eliminar duración por completo de "¿Te aburres?" y micro-hábitos recurrentes (agua, dientes, manos)
    activeTasks.forEach((t: any) => {
      const secId = t.sectionId || (t as any).section_id;
      const secObj = secId ? (state.listSections || []).find(s => s.id === secId) : null;
      const secName = (secObj?.name || '').toLowerCase();
      const clean = (t.title || '').toLowerCase();
      const isBoredom = clean.includes('aburr') || secName.includes('aburr') || secId === 'sec_quehaceres_te_aburres';
      const isHabit = /\b(beber agua|vaso de agua|lavarse los dientes|lavar los dientes|cepillarse los dientes|lavarse las manos|lavar las manos)\b/i.test(clean) || secName.includes('recurrent');
      if ((isBoredom || isHabit) && (t.duration || t.parallelDuration)) {
        state.updateTask(t.id, { duration: undefined, parallelDuration: undefined });
      }
      if (isBoredom && t.cycle_id) {
        state.updateTask(t.id, { cycle_id: undefined });
      }
      if (/\b(lavarse los dientes|cepillarse los dientes|lavar los dientes)\b/i.test(clean)) {
        if (!t.targetCount || t.targetCount !== 3 || t.cycle_id !== 'cycle_day' || t.title !== 'Lavarse los dientes') {
          state.updateTask(t.id, { title: 'Lavarse los dientes', targetCount: 3, cycle_id: 'cycle_day' });
        }
      }
      if (/\b(lavarse las manos|lavar las manos)\b/i.test(clean)) {
        if (!t.targetCount || t.targetCount !== 4 || t.cycle_id !== 'cycle_day' || t.title !== 'Lavarse las manos') {
          state.updateTask(t.id, { title: 'Lavarse las manos', targetCount: 4, cycle_id: 'cycle_day' });
        }
      }
    });

    const parentIdsWithActiveChildren = new Set<string>(
      activeTasks.map((t: any) => t.parentId).filter((pid: any): pid is string => typeof pid === 'string' && pid.length > 0)
    );
    const targetCategories = ['care', 'limpieza', 'compra', 'quehaceres'];
    for (const cat of targetCategories) {
      // Re-filter active tasks after pruning known redundant items
      const catTasks = Object.values(state.tasks || {}).filter(
        (t: any) => !t.deleted_at && (t.categoryId || (t as any).category_id) === cat
      );
      const titleGroups = new Map<string, any[]>();
      for (const t of catTasks) {
        const key = semanticKey(t.title) || normalizeTitle(t.title);
        if (!key) continue;
        if (!titleGroups.has(key)) {
          titleGroups.set(key, []);
        }
        titleGroups.get(key)!.push(t);
      }
      for (const [, items] of titleGroups.entries()) {
        if (items.length > 1) {
          items.sort((a, b) => {
            const score = (p: any) => {
              let s = 0;
              // Higher frequency tasks take precedence over lower frequency tasks when cross-frequency duplicates occur
              const sec = (p.sectionId || '').toLowerCase();
              if (sec.includes('diari')) s += 80;
              else if (sec.includes('seman')) s += 60;
              else if (sec.includes('mensu')) s += 40;
              else if (sec.includes('anual')) s += 20;

              if (parentIdsWithActiveChildren.has(p.id)) s += 200;
              if (p.status === 'completed') s += 100;
              if (p.notes || (p.description && p.description.length > 15)) s += 50;
              if (p.parentId) s += 40;
              if (p.price && Number(p.price) > 0) s += 30;
              if (p.cycle_id) s += 20;
              if (p.alerts && p.alerts.length > 0) s += 10;
              if (p.completionHistory && p.completionHistory.length > 0) s += 10;
              s += (p.version || 1);
              return s;
            };
            const diff = score(b) - score(a);
            if (diff !== 0) return diff;
            const tA = new Date(a.created_at || a.createdAt || 0).getTime();
            const tB = new Date(b.created_at || b.createdAt || 0).getTime();
            return tA - tB;
          });
          const duplicates = items.slice(1);
          duplicates.forEach(dup => {
            if (!parentIdsWithActiveChildren.has(dup.id)) {
              state.deleteTask(dup.id);
            }
          });
        }
      }
    }

    // Las listas por defecto llevan fecha "epoch": si la cuenta ya tiene esas listas en la nube
    // (personalizadas), el Last-Write-Wins del servidor conserva las suyas en lugar de estas.
    const EPOCH = new Date(0).toISOString();
    if (!lists || lists.length === 0) {
      const initial = [
        ...(isHidden ? [] : [{ id: 'primeros_pasos', name: 'Primeros pasos', color: '#ff2d55', icon: 'rocket', isPinned: false }]),
        { id: 'compras', name: 'Compras', color: '#ff9500', icon: 'shopping-cart' },
        { id: 'personal', name: 'Personal', color: '#af52de', icon: 'heart' },
        { id: 'trabajo', name: 'Trabajo', color: '#0a84ff', icon: 'briefcase' },
        { id: 'limpieza', name: 'Limpieza', color: '#32ade6', icon: 'sparkles' },
        { id: 'quehaceres', name: 'Quehaceres', color: '#ff9500', icon: 'check-square' },
        { id: 'care', name: 'Care', color: '#af52de', icon: 'heart' },
      ];
      initial.forEach((l) => state.addList({ ...l, updated_at: EPOCH, _is_dirty: false }));
      state.addListSection({ id: 'sec_limpieza_diaria', listId: 'limpieza', name: 'Diarias', order: 0, updated_at: EPOCH, _is_dirty: false });
      state.addListSection({ id: 'sec_limpieza_semanal', listId: 'limpieza', name: 'Semanales', order: 1, updated_at: EPOCH, _is_dirty: false });
      state.addListSection({ id: 'sec_limpieza_mensual', listId: 'limpieza', name: 'Mensuales', order: 2, updated_at: EPOCH, _is_dirty: false });
      state.addListSection({ id: 'sec_limpieza_anual', listId: 'limpieza', name: 'Anuales', order: 3, updated_at: EPOCH, _is_dirty: false });
      state.addListSection({ id: 'sec_quehaceres_diarias', listId: 'quehaceres', name: 'Diarias', order: 0, updated_at: EPOCH, _is_dirty: false });
      state.addListSection({ id: 'sec_quehaceres_semanales', listId: 'quehaceres', name: 'Semanales', order: 1, updated_at: EPOCH, _is_dirty: false });
      state.addListSection({ id: 'sec_quehaceres_mensuales', listId: 'quehaceres', name: 'Mensuales', order: 2, updated_at: EPOCH, _is_dirty: false });
      state.addListSection({ id: 'sec_quehaceres_anuales', listId: 'quehaceres', name: 'Anuales', order: 3, updated_at: EPOCH, _is_dirty: false });
      state.addListSection({ id: 'sec_care_diarias', listId: 'care', name: 'Diarias', order: 0, updated_at: EPOCH, _is_dirty: false });
      state.addListSection({ id: 'sec_care_semanales', listId: 'care', name: 'Semanales', order: 1, updated_at: EPOCH, _is_dirty: false });
      state.addListSection({ id: 'sec_care_mensuales', listId: 'care', name: 'Mensuales', order: 2, updated_at: EPOCH, _is_dirty: false });
      state.addListSection({ id: 'sec_care_anuales', listId: 'care', name: 'Anuales', order: 3, updated_at: EPOCH, _is_dirty: false });
      state.addListSection({ id: 'sec_compras_diarias', listId: 'compras', name: 'Diarias', order: 0, updated_at: EPOCH, _is_dirty: false });
      state.addListSection({ id: 'sec_compras_semanales', listId: 'compras', name: 'Semanales', order: 1, updated_at: EPOCH, _is_dirty: false });
      state.addListSection({ id: 'sec_compras_mensuales', listId: 'compras', name: 'Mensuales', order: 2, updated_at: EPOCH, _is_dirty: false });
      state.addListSection({ id: 'sec_compras_anuales', listId: 'compras', name: 'Anuales', order: 3, updated_at: EPOCH, _is_dirty: false });
    } else {
      // Secciones de listas unificadas
      const sections = state.listSections || [];

      // Secciones de Caducidades (solo si la lista existe en la cuenta)
      const hasCaducidades = lists.some(l => l.id === 'caducidades');
      if (hasCaducidades) {
        if (!sections.some(s => s.id === 'sec_tarjetas' || (s.listId === 'caducidades' && (s.name || '').toLowerCase().includes('tarjeta')))) {
          state.addListSection({
            id: 'sec_tarjetas',
            listId: 'caducidades',
            name: 'Tarjetas y Documentos',
            order: 0, updated_at: EPOCH
          });
        }
        if (!sections.some(s => s.id === 'sec_suscripciones' || (s.listId === 'caducidades' && (s.name || '').toLowerCase().includes('suscrip')))) {
          state.addListSection({
            id: 'sec_suscripciones',
            listId: 'caducidades',
            name: 'Suscripciones',
            order: 1, updated_at: EPOCH
          });
        }
      }

      // Asegurar que Limpieza esté unificada como una lista única con sus 4 secciones
      const limpiezaList = lists.find(l => l.id === 'limpieza');
      if (limpiezaList) {
        if (limpiezaList.isFolder || limpiezaList.icon === 'folder' || limpiezaList.icon === 'list' || limpiezaList.parentId) {
          state.updateList('limpieza', { isFolder: false, icon: 'sparkles', color: limpiezaList.color || '#32ade6', parentId: undefined });
        }
      } else if (!isHidden) {
        state.addList({ id: 'limpieza', name: 'Limpieza', color: '#32ade6', icon: 'sparkles', isFolder: false, updated_at: EPOCH });
      }

      // Secciones de Limpieza (Diarias, Semanales, Mensuales, Anuales y subgrupos de estancia)
      ensureLimpiezaSections('limpieza', state.listSections || [], (sec) => {
        state.addListSection({ ...sec, updated_at: EPOCH });
      }, (id, updates) => {
        const sec = (state.listSections || []).find(s => s.id === id);
        if (sec) {
          state.addListSection({ ...sec, ...updates, updated_at: EPOCH });
        }
      });

      // Normalizar parentId en subsecciones de limpieza existentes
      const allAppSecs = state.listSections || [];
      const legacyRootMap: Record<string, string> = {
        'sec_limp_diaria': 'sec_limpieza_diaria',
        'sec_limp_semanal': 'sec_limpieza_semanal',
        'sec_limp_mensual': 'sec_limpieza_mensual',
        'sec_limp_anual': 'sec_limpieza_anual',
      };
      allAppSecs.forEach(sec => {
        if (sec.parentId && legacyRootMap[sec.parentId]) {
          const rootTarget = legacyRootMap[sec.parentId];
          if (allAppSecs.some(s => s.id === rootTarget)) {
            state.addListSection({ ...sec, parentId: rootTarget, updated_at: EPOCH });
          }
        }
      });

      // Secciones unificadas para Quehaceres si existe la lista
      const quehaceresList = lists.find(l => l.id === 'quehaceres' || (l.name || '').toLowerCase() === 'quehaceres');
      if (quehaceresList) {
        const qSections = [
          { id: `sec_${quehaceresList.id}_diarias`, name: 'Diarias', order: 0, root: 'diari' },
          { id: `sec_${quehaceresList.id}_semanales`, name: 'Semanales', order: 1, root: 'seman' },
          { id: `sec_${quehaceresList.id}_mensuales`, name: 'Mensuales', order: 2, root: 'mensu' },
          { id: `sec_${quehaceresList.id}_anuales`, name: 'Anuales', order: 3, root: 'anual' },
        ];
        qSections.forEach(qSec => {
          if (!sections.some(s => s.listId === quehaceresList.id && (s.name || '').toLowerCase().includes(qSec.root))) {
            state.addListSection({
              id: qSec.id,
              listId: quehaceresList.id,
              name: qSec.name,
              order: qSec.order,
              updated_at: EPOCH
            });
          }
        });
      }

      // Asegurar que Bienestar (Care) esté presente como lista de rutinas de cuidado personal (facial, corporal, higiene, bienestar)
      const careList = lists.find(l => l.id === 'care' || (l.name || '').toLowerCase() === 'care' || (l.name || '').toLowerCase() === 'bienestar' || (l.name || '').toLowerCase() === 'skincare' || (l.name || '').toLowerCase() === 'cuidado personal');
      const careListId = careList ? careList.id : 'care';
      if (!careList) {
        state.addList({
          id: 'care',
          name: 'Bienestar',
          color: '#af52de',
          icon: 'heart',
          isFolder: false,
          listType: 'routines',
          updated_at: EPOCH
        });
      } else if (careList.name === 'Care') {
        state.updateList(careList.id, { name: 'Bienestar' });
      }

      // Secciones unificadas para Bienestar (Care)
      const careSections = [
        { id: `sec_${careListId}_habitos_vitales`, name: 'Hábitos vitales', order: 0, root: 'vital' },
        { id: `sec_${careListId}_diarias`, name: 'Diarias', order: 1, root: 'diari' },
        { id: `sec_${careListId}_semanales`, name: 'Semanales', order: 2, root: 'seman' },
        { id: `sec_${careListId}_mensuales`, name: 'Mensuales', order: 3, root: 'mensu' },
        { id: `sec_${careListId}_anuales`, name: 'Anuales', order: 4, root: 'anual' },
      ];
      careSections.forEach(cSec => {
        if (!sections.some(s => s.listId === careListId && (s.name || '').toLowerCase().includes(cSec.root))) {
          state.addListSection({
            id: cSec.id,
            listId: careListId,
            name: cSec.name,
            order: cSec.order,
            updated_at: EPOCH
          });
        }
      });

      // Secciones unificadas para Compra si existe la lista
      const compraList = lists.find(l => l.id === 'compra' || l.id === 'compras' || (l.name || '').toLowerCase().includes('compra'));
      const compraListId = compraList ? compraList.id : 'compra';
      if (compraList) {
        const compraSections = [
          { id: `sec_${compraListId}_cuanto_antes`, name: 'Cuanto antes', order: 0, root: 'cuanto' },
          { id: `sec_${compraListId}_diarias`, name: 'Diarias', order: 1, root: 'diari' },
          { id: `sec_${compraListId}_semanales`, name: 'Semanales', order: 2, root: 'seman' },
          { id: `sec_${compraListId}_mensuales`, name: 'Mensuales', order: 3, root: 'mensu' },
          { id: `sec_${compraListId}_anuales`, name: 'Anuales', order: 4, root: 'anual' },
          { id: `sec_${compraListId}_wish_list`, name: 'Wish list', order: 5, root: 'wish' },
        ];
        compraSections.forEach(cSec => {
          if (!sections.some(s => s.listId === compraListId && (s.id === cSec.id || (s.name || '').toLowerCase().includes(cSec.root)))) {
            state.addListSection({
              id: cSec.id,
              listId: compraListId,
              name: cSec.name,
              order: cSec.order,
              updated_at: EPOCH
            });
          }
        });
      }


            // Asegurar que Gimnasio esté presente con su rutina completa y sección diaria
      const gymList = lists.find(l => l.id === 'gimnasio' || (l.name || '').toLowerCase() === 'gimnasio');
      if (!gymList && !isCloudHidden) {
        const { list: defaultGymList, sections: defaultGymSecs, tasks: defaultGymTasks } = createDefaultGymRoutine(state.userId || '');
        state.addList({ ...defaultGymList, updated_at: EPOCH });
        defaultGymSecs.forEach(sec => state.addListSection({ ...sec, updated_at: EPOCH }));
        defaultGymTasks.forEach(task => state.addTask({ ...task, updated_at: EPOCH }));
      } else if (gymList) {
        const gymSections = (state.listSections || []).filter(s => s.listId === gymList.id);
        if (gymSections.length === 0) {
          const { sections: defaultGymSecs, tasks: defaultGymTasks } = createDefaultGymRoutine(state.userId || '');
          defaultGymSecs.forEach(sec => state.addListSection({ ...sec, listId: gymList.id, updated_at: EPOCH }));
          const hasGymTasks = Object.values(state.tasks || {}).some((t: any) => !t.deleted_at && (t.categoryId === gymList.id || t.category_id === gymList.id));
          if (!hasGymTasks) {
            defaultGymTasks.forEach(task => state.addTask({ ...task, categoryId: gymList.id, updated_at: EPOCH }));
          }
        }

        // Asegurar que las rutinas completas (4 días, PPL 3 días, Full Body 3 días) y sus secciones existan
        ensureAllGymRoutinesExist(gymList.id, state.userId || '');

        // Asegurar que los descansos intermedios (isRest) existan entre TODOS los ejercicios de cada día
        // de entrenamiento (nunca en la sección diaria) y respetar los que el usuario borró.
        // Se leen secciones y tareas frescas: `state` es una foto anterior a ensureAllGymRoutinesExist.
        {
          const fresh = useAppStore.getState();
          const allTasksIncludingDeleted = Object.values(fresh.tasks || {});
          (fresh.listSections || [])
            .filter(s => s.listId === gymList.id && !s.deleted_at)
            .forEach(sec => {
              const plan = planGymRestsForSection(sec, allTasksIncludingDeleted, { listId: gymList.id, userId: fresh.userId || '', createdAt: EPOCH });
              plan.reorder.forEach(({ id, order }) => state.updateTask(id, { order }));
              plan.create.forEach(rest => state.addTask(rest));
              plan.remove.forEach(id => state.deleteTask(id));
            });
        }

                // Asegurar la sección diaria en Gimnasio: 'Diaria: Core y Estiramientos'
        let diariaSec = gymSections.find(s => s.id === 'sec_gym_diaria' || /diaria|core/i.test(s.name));
        if (!diariaSec) {
          diariaSec = { id: 'sec_gym_diaria', listId: gymList.id, name: 'Diaria: Core y Estiramientos', order: 0, updated_at: EPOCH };
          state.addListSection(diariaSec);
        }

        const allTasks = state.tasks || {};

        // Mudar tareas existentes de curl, abs 50, estiramientos y pajita a Gimnasio > Diaria
        for (const t of Object.values(allTasks)) {
          if (t && !t.deleted_at) {
            const norm = (t.title || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
            const isAbs50 = norm.includes('abs') || norm.includes('abdominal');
            const isCurl = norm.includes('curl') && !norm.includes('femoral') && !norm.includes('pierna');
            const isEstiramiento = (norm.includes('estiramiento') || norm.includes('movilidad')) && t.categoryId !== gymList.id;
            const isPajita = norm.includes('pajita');

            if ((isAbs50 || isCurl || isEstiramiento || isPajita) && (t.categoryId !== gymList.id || (isPajita && t.sectionId !== diariaSec.id))) {
              state.updateTask(t.id, {
                categoryId: gymList.id,
                sectionId: diariaSec.id,
                cycle_id: 'cycle_day',
                ...(isAbs50 && !t.targetCount ? { targetCount: 50, currentCount: t.currentCount ?? 0 } : {})
              });
            }
          }
        }

        // Asegurar que las tareas clave diarias existen en Gimnasio
        const currentGymTasks = Object.values(state.tasks || {}).filter(t => !t.deleted_at && (t.categoryId === gymList.id || t.sectionId === diariaSec!.id));
        const hasPrevios = currentGymTasks.some(t => /estiramiento.*previo|calentamiento|movilidad/i.test(t.title));
        const hasAbs = currentGymTasks.some(t => /abs|abdominal/i.test(t.title));
        const hasCurl = currentGymTasks.some(t => /curl/i.test(t.title) && !/femoral/i.test(t.title));
        const hasPosteriores = currentGymTasks.some(t => /estiramiento.*posterior|descarga|relajaci/i.test(t.title));

        if (!hasPrevios) {
          state.addTask({
            id: 'task_gym_daily_estiramientos_previos',
            user_id: state.userId || '',
            type: 'task',
            categoryId: gymList.id,
            sectionId: diariaSec.id,
            title: 'Estiramientos previos y movilidad',
            description: 'Movilidad articular dinámica (hombros, caderas, tobillos) antes de comenzar el entrenamiento.',
            duration: 5,
            cycle_id: 'cycle_day',
            status: 'pending',
            order: 0,
            version: 1,
            created_at: EPOCH,
            updated_at: EPOCH
          });
        }
        if (!hasAbs) {
          state.addTask({
            id: 'task_gym_daily_abs',
            user_id: state.userId || '',
            type: 'task',
            categoryId: gymList.id,
            sectionId: diariaSec.id,
            title: 'Abs 50 (Abdominales)',
            description: '50 repeticiones diarias de core / abdominales.',
            targetCount: 50,
            currentCount: 0,
            duration: 5,
            cycle_id: 'cycle_day',
            status: 'pending',
            order: 1,
            version: 1,
            created_at: EPOCH,
            updated_at: EPOCH
          });
        }
        if (!hasCurl) {
          state.addTask({
            id: 'task_gym_daily_curl',
            user_id: state.userId || '',
            type: 'task',
            categoryId: gymList.id,
            sectionId: diariaSec.id,
            title: 'Curl de bíceps',
            description: '3 series de curl con mancuernas, barra Z o polea.',
            targetCount: 3,
            currentCount: 0,
            duration: 3,
            restDuration: 60,
            cycle_id: 'cycle_day',
            status: 'pending',
            order: 2,
            version: 1,
            created_at: EPOCH,
            updated_at: EPOCH
          });
        }
        if (!hasPosteriores) {
          state.addTask({
            id: 'task_gym_daily_estiramientos_posteriores',
            user_id: state.userId || '',
            type: 'task',
            categoryId: gymList.id,
            sectionId: diariaSec.id,
            title: 'Estiramientos posteriores y descarga',
            description: 'Estiramientos estáticos y relajación de los músculos trabajados tras la sesión.',
            duration: 5,
            cycle_id: 'cycle_day',
            status: 'pending',
            order: 3,
            version: 1,
            created_at: EPOCH,
            updated_at: EPOCH
          });
        }
        const hasLinfaticos = currentGymTasks.some(t => /linf[aá]tico/i.test(t.title));
        if (!hasLinfaticos) {
          state.addTask({
            id: 'task_gym_daily_linfaticos',
            user_id: state.userId || '',
            type: 'task',
            categoryId: gymList.id,
            sectionId: diariaSec.id,
            title: 'Ejercicios linfáticos',
            description: 'Ayuda al sistema linfático a transportar desechos y toxinas del cuerpo.',
            duration: 1,
            cycle_id: 'cycle_day',
            status: 'pending',
            order: 4,
            version: 1,
            created_at: EPOCH,
            updated_at: EPOCH
          });
        }
        const hasGolf = currentGymTasks.some(t => /golf/i.test(t.title));
        if (!hasGolf) {
          state.addTask({
            id: 'task_gym_daily_rotaciones_golf',
            user_id: state.userId || '',
            type: 'task',
            categoryId: gymList.id,
            sectionId: diariaSec.id,
            title: 'Rotaciones de golf',
            description: 'Moviliza los hombros y la columna torácica y activa la circulación sanguínea por todo el cuerpo.',
            targetCount: 20,
            currentCount: 0,
            duration: 1,
            cycle_id: 'cycle_day',
            status: 'pending',
            order: 5,
            version: 1,
            created_at: EPOCH,
            updated_at: EPOCH
          });
        }
        const hasSentadillaProfunda = currentGymTasks.some(t => /sentadilla.*profunda/i.test(t.title));
        if (!hasSentadillaProfunda) {
          state.addTask({
            id: 'task_gym_daily_sentadilla_profunda',
            user_id: state.userId || '',
            type: 'task',
            categoryId: gymList.id,
            sectionId: diariaSec.id,
            title: 'Sentadilla profunda',
            description: 'Ideal para mejorar la movilidad de las caderas después de dormir.',
            duration: 1,
            cycle_id: 'cycle_day',
            status: 'pending',
            order: 6,
            version: 1,
            created_at: EPOCH,
            updated_at: EPOCH
          });
        }
        const hasRespiraciones = currentGymTasks.some(t => /respiraci[oó]n/i.test(t.title));
        if (!hasRespiraciones) {
          state.addTask({
            id: 'task_gym_daily_respiraciones',
            user_id: state.userId || '',
            type: 'task',
            categoryId: gymList.id,
            sectionId: diariaSec.id,
            title: 'Respiraciones',
            description: 'Oxigena tu cuerpo y regula tu sistema nervioso.',
            targetCount: 20,
            currentCount: 0,
            duration: 2,
            cycle_id: 'cycle_day',
            status: 'pending',
            order: 7,
            version: 1,
            created_at: EPOCH,
            updated_at: EPOCH
          });
        }

        // Actualizar tareas de tren inferior por defecto a la rutina real del usuario (Jaca, Leg curl, Máquina de glúteos, Extensiones de cuádriceps)
        const legacyGymMap: Record<string, { title: string; desc: string; rest: number; duration: number; order?: number; targetCount?: number }> = {
          'task_gym_2_sentadilla': {
            title: 'Sentadilla Jaca',
            desc: '4 series pesadas en máquina Jaca / Hack. Coloca los pies en ancho medio y desciende controlado. Descanso amplio.',
            rest: 120,
            duration: 2
          },
          'task_gym_2_peso_muerto_rumano': {
            title: 'Curl femoral en máquina',
            desc: '4 series de 10-12 reps en leg curl. Controla la fase excéntrica y aprieta en contracción.',
            rest: 60,
            duration: 1
          },
          'task_gym_2_prensa': {
            title: 'Máquina de glúteos',
            desc: '3 series de 12 reps (máquina de culo / glute drive). Extensión completa con glúteo bloqueado.',
            rest: 60,
            duration: 1
          },
          'task_gym_2_extensiones_cuadriceps': {
            title: 'Extensiones de cuádriceps',
            desc: '3 series de 12-15 reps (leg extension). Control en todo el recorrido con 1s de pausa.',
            rest: 60,
            duration: 1
          },
          'task_gym_4_prensa_pesada': {
            title: 'Sentadilla Jaca',
            desc: '4 series pesadas en Jaca. Foco en empujar con fuerza desde los talones y controlar la bajada. Descanso amplio.',
            rest: 120,
            duration: 2
          },
          'task_gym_4_sentadilla': {
            title: 'Curl femoral en máquina',
            desc: '4 series de 10-12 reps en leg curl.',
            rest: 60,
            duration: 1
          },
          'task_gym_4_peso_muerto_rumano': {
            title: 'Máquina de glúteos',
            desc: '3 series de 12 reps con contracción pico en cada repetición.',
            rest: 60,
            duration: 1
          },
          'task_gym_4_extensiones_cuadriceps': {
            title: 'Extensiones de cuádriceps',
            desc: '3 series de 12 reps (leg extension).',
            rest: 60,
            duration: 1
          },
          'task_gym_3_fondos': {
            title: 'Face pull con cuerda',
            desc: '3 series en polea alta con cuerda acercándola a la cara para espalda alta y deltoides posterior (30x8, 35x8, 45x3).',
            rest: 60,
            duration: 1,
            targetCount: 3,
            order: 4
          },
          'task_gym_3_remo_gironda': {
            title: 'Remo horizontal en polea',
            desc: '4 series en polea sentado. Espalda erguida, tracción horizontal al ombligo y retracción escapular (en vez de remo gironda).',
            rest: 75,
            duration: 1,
            targetCount: 4,
            order: 2
          },
          'task_gym_3_dominadas': {
            title: 'Intentar practicar dominadas',
            desc: 'Práctica libre al final del todo sin presión. Colgarse, negativas o dominadas asistidas para ir cogiendo fuerza.',
            rest: 120,
            duration: 1,
            targetCount: 2,
            order: 9
          }
        };

        for (const [legacyId, spec] of Object.entries(legacyGymMap)) {
          const t = allTasks[legacyId];
          if (t && !t.deleted_at) {
            const needsUpdate = t.title === 'Sentadilla' || t.title === 'Peso muerto rumano' || t.title === 'Prensa' || 
              t.title === 'Extensiones de cuádriceps' || t.title === 'Fondos' || t.title === 'Remo gironda' || 
              (t.title === 'Dominadas' && t.sectionId === 'sec_gym_sup_b') || (t.duration && t.duration > 2);
            if (needsUpdate) {
              state.updateTask(legacyId, {
                title: spec.title,
                description: spec.desc,
                restDuration: spec.rest,
                duration: spec.duration,
                ...(spec.order !== undefined ? { order: spec.order } : {}),
                ...(spec.targetCount !== undefined ? { targetCount: spec.targetCount } : {})
              });
            }
          }
        }

        // Ajustar duraciones de ejercicios de gimnasio: 1 min (máquinas/aislamiento) o 2 min (peso libre/compuestos pesados)
        const allGymTasks = Object.values(allTasks).filter(t => !t.deleted_at && (t.categoryId === gymList.id || (t as any).category_id === gymList.id));
        allGymTasks.forEach(t => {
          if (!t.isRest && typeof t.duration === 'number' && t.duration >= 3 && !/estiramiento|cardio|caminar|correr/i.test(t.title)) {
            const isHeavyFreeWeight = /sentadilla|peso muerto|hip thrust|press.*banca|remo.*barra/i.test(t.title);
            state.updateTask(t.id, { duration: isHeavyFreeWeight ? 2 : 1 });
          }
        });

        // Asegurar que Día 3 tiene Press horizontal, Tríceps y Bíceps
        const day3Tasks = Object.values(allTasks).filter(t => !t.deleted_at && t.sectionId === 'sec_gym_sup_b');
        const hasPressH = day3Tasks.some(t => t.title.includes('Press horizontal') || t.title.includes('Press de banca') || t.id === 'task_gym_3_press_banca');
        const hasTriceps = day3Tasks.some(t => t.title.includes('tríceps') || t.title.includes('triceps') || t.id === 'task_gym_3_extension_triceps');
        const hasBiceps = day3Tasks.some(t => t.title.includes('bíceps') || t.title.includes('biceps') || t.id === 'task_gym_3_curl_biceps');

        if (!hasPressH) {
          state.addTask({
            id: 'task_gym_3_press_banca',
            user_id: state.userId || '',
            type: 'task',
            categoryId: gymList.id,
            sectionId: 'sec_gym_sup_b',
            title: 'Press horizontal en máquina (Press de banca)',
            description: '4 series en banco plano. Trabajo horizontal de pecho junto al press inclinado (2 de pecho y 2 de espalda).',
            targetCount: 4,
            currentCount: 0,
            duration: 1,
            restDuration: 75,
            cycle_id: 'cycle_week',
            status: 'pending',
            order: 1,
            version: 1,
            created_at: EPOCH,
            updated_at: EPOCH
          });
        }
        if (!hasTriceps) {
          state.addTask({
            id: 'task_gym_3_extension_triceps',
            user_id: state.userId || '',
            type: 'task',
            categoryId: gymList.id,
            sectionId: 'sec_gym_sup_b',
            title: 'Extensión de tríceps en polea',
            description: '3 series unilaterales con cable de polea estirándolo y con giro de muñeca al final para mayor presión (15x10, 20x5 en cada brazo).',
            targetCount: 3,
            currentCount: 0,
            duration: 1,
            restDuration: 75,
            weightLogs: [
              { set: 1, weightKg: 15, reps: 10, date: EPOCH },
              { set: 2, weightKg: 20, reps: 5, date: EPOCH }
            ],
            cycle_id: 'cycle_week',
            status: 'pending',
            order: 6,
            version: 1,
            created_at: EPOCH,
            updated_at: EPOCH
          });
        }
        if (!hasBiceps) {
          state.addTask({
            id: 'task_gym_3_curl_biceps',
            user_id: state.userId || '',
            type: 'task',
            categoryId: gymList.id,
            sectionId: 'sec_gym_sup_b',
            title: 'Curl de bíceps',
            description: '3 series de curl con mancuernas, barra o polea para completar el trabajo de brazos.',
            targetCount: 3,
            currentCount: 0,
            duration: 1,
            restDuration: 75,
            cycle_id: 'cycle_week',
            status: 'pending',
            order: 7,
            version: 1,
            created_at: EPOCH,
            updated_at: EPOCH
          });
        }

        renewGymProgress(allGymTasks, state.updateTask);
      }

      // Unificación homogénea de nombres de secciones en todas las listas (Quehaceres, Limpieza, etc.)
      // Asegura estilo limpio y coherente estilo Apple (Diarias, Semanales, Mensuales, Anuales) sin mayúsculas agresivas
      const existingSections = state.listSections || [];
      existingSections.forEach(sec => {
        const unified = formatSectionTitle(sec.name);
        if (unified && unified !== sec.name) {
          state.updateListSection(sec.id, unified);
        }
      });

      // Migrar tareas de sublistas de limpieza a la lista unificada con su sección
      const allTasksList = Object.values(state.tasks || {});
      const sublistMapping: Record<string, { secId: string; cycleId: string }> = {
        'limpieza_diaria': { secId: 'sec_limpieza_diaria', cycleId: 'cycle_day' },
        'limpieza_semanal': { secId: 'sec_limpieza_semanal', cycleId: 'cycle_week' },
        'limpieza_mensual': { secId: 'sec_limpieza_mensual', cycleId: 'cycle_month' },
        'limpieza_anual': { secId: 'sec_limpieza_anual', cycleId: 'cycle_year' }
      };

      allTasksList.forEach(t => {
        const cat = t.categoryId || (t as any).category_id;
        const mapping = cat ? sublistMapping[cat] : undefined;
        if (mapping) {
          const room = getRoomForCleaningTask(t.title);
          const freq = mapping.cycleId === 'cycle_day' ? 'diaria' : mapping.cycleId === 'cycle_week' ? 'semanal' : mapping.cycleId === 'cycle_month' ? 'mensual' : 'anual';
          const roomSlug = room === 'Pasillo / Entrada' ? 'pasillo' :
                           room === 'Habitación' ? 'hab' :
                           room === 'Baño' ? 'bano' :
                           room === 'Balcón' ? 'balcon' :
                           room === 'Cocina' ? 'cocina' : 'general';
          state.updateTaskRaw({
            ...t,
            categoryId: 'limpieza',
            sectionId: `sec_limp_${freq}_${roomSlug}`,
            cycle_id: t.cycle_id || mapping.cycleId,
            updated_at: new Date().toISOString(),
            _is_dirty: true
          });
        } else if (cat === 'limpieza') {
          const secNorm = `${t.sectionId || ''} ${t.cycle_id || ''}`.toLowerCase();
          let freq = 'diaria';
          if (secNorm.includes('anual') || t.cycle_id === 'cycle_year') freq = 'anual';
          else if (secNorm.includes('mensu') || t.cycle_id === 'cycle_month') freq = 'mensual';
          else if (secNorm.includes('seman') || t.cycle_id === 'cycle_week') freq = 'semanal';

          const isGenericSection = !t.sectionId ||
            t.sectionId === 'sec_limpieza_diaria' || t.sectionId === 'sec_limp_diaria' ||
            t.sectionId === 'sec_limpieza_semanal' || t.sectionId === 'sec_limp_semanal' ||
            t.sectionId === 'sec_limpieza_mensual' || t.sectionId === 'sec_limp_mensual' ||
            t.sectionId === 'sec_limpieza_anual' || t.sectionId === 'sec_limp_anual';

          if (isGenericSection) {
            const room = getRoomForCleaningTask(t.title);
            const roomSlug = room === 'Pasillo / Entrada' ? 'pasillo' :
                             room === 'Habitación' ? 'hab' :
                             room === 'Baño' ? 'bano' :
                             room === 'Balcón' ? 'balcon' :
                             room === 'Cocina' ? 'cocina' : 'general';
            const cycleId = freq === 'diaria' ? 'cycle_day' : freq === 'semanal' ? 'cycle_week' : freq === 'mensual' ? 'cycle_month' : 'cycle_year';
            state.updateTaskRaw({
              ...t,
              sectionId: `sec_limp_${freq}_${roomSlug}`,
              cycle_id: t.cycle_id || cycleId,
              updated_at: new Date().toISOString(),
              _is_dirty: true
            });
          }
        } else if (t.categoryId === 'compra' || t.categoryId === 'compras') {
          const patched = planCompraTaskNormalization(t, compraListId);
          if (patched) {
            state.updateTaskRaw(patched);
          }
        }
      });

      // Migrar tareas de cuidado personal / facial que quedaron erróneamente en Quehaceres a la lista Care
      const careKeywords = [
        'aseo básico', 'aseo basico',
        'tónico facial', 'tonico facial',
        'serum', 'sérum',
        'contorno de ojos',
        'crema hidratante', 'crema facial',
        'protector solar',
        'banda facial',
        'lavar rostro', 'limpieza facial', 'doble limpieza',
        'cuidado labial', 'bálsamo labial', 'balsamo labial',
        'crema de noche', 'mascarilla nocturna',
        'piedra de alumbre', 'desodorante',
        'cepillado en seco',
        'exfoliar el rostro', 'exfoliar el cuerpo',
        'mascarilla facial', 'mascarilla capilar',
        'arreglar uñas', 'cortar y arreglar uñas',
        'piedra pómez', 'piedra pomez',
        'baño de pies',
        'crema en los pies', 'crema en las manos',
        'ejercicios faciales', 'gimnasia facial', 'pómulo', 'pomulo', 'poner morritos',
        'skin-care', 'skincare'
      ];

      allTasksList.forEach(t => {
        const title = (t.title || '').toLowerCase();
        const desc = (t.description || '').toLowerCase();
        const url = (t.url || '').toLowerCase();
        const isQuehaceres = t.categoryId === 'quehaceres' || (quehaceresList && t.categoryId === quehaceresList.id);
        const isCareUrl = url.includes('care') || url.includes('skincare');
        const isCareContent = careKeywords.some(kw => title.includes(kw) || desc.includes(kw));

        if (isQuehaceres && (isCareUrl || isCareContent)) {
          const targetSection = t.cycle_id === 'cycle_week' ? `sec_${careListId}_semanales` :
                                t.cycle_id === 'cycle_month' ? `sec_${careListId}_mensuales` :
                                t.cycle_id === 'cycle_year' ? `sec_${careListId}_anuales` :
                                `sec_${careListId}_diarias`;
          state.updateTaskRaw({
            ...t,
            categoryId: careListId,
            sectionId: targetSection,
            cycle_id: t.cycle_id || (targetSection === `sec_${careListId}_diarias` ? 'cycle_day' : targetSection === `sec_${careListId}_semanales` ? 'cycle_week' : targetSection === `sec_${careListId}_mensuales` ? 'cycle_month' : 'cycle_year'),
            updated_at: new Date().toISOString(),
            _is_dirty: true
          });
        } else if (t.categoryId === careListId && !t.sectionId) {
          const sec = t.cycle_id === 'cycle_week' ? `sec_${careListId}_semanales` :
                      t.cycle_id === 'cycle_month' ? `sec_${careListId}_mensuales` :
                      t.cycle_id === 'cycle_year' ? `sec_${careListId}_anuales` :
                      `sec_${careListId}_diarias`;
          state.updateTaskRaw({
            ...t,
            sectionId: sec,
            cycle_id: t.cycle_id || (sec === `sec_${careListId}_diarias` ? 'cycle_day' : sec === `sec_${careListId}_semanales` ? 'cycle_week' : sec === `sec_${careListId}_mensuales` ? 'cycle_month' : 'cycle_year'),
            updated_at: new Date().toISOString(),
            _is_dirty: true
          });
        }
      });

      // Asegurar que las subtareas de cualquier tarea que se mueva a Care también se muevan a Care
      const careTaskIds = new Set(
        allTasksList
          .filter(t => t.categoryId === careListId)
          .map(t => t.id)
      );

      allTasksList.forEach(t => {
        if (t.parentId && careTaskIds.has(t.parentId) && t.categoryId !== careListId) {
          state.updateTaskRaw({
            ...t,
            categoryId: careListId,
            updated_at: new Date().toISOString(),
            _is_dirty: true
          });
        }
      });

      // Normalización y migración automática de precios en tareas existentes (ej. "Ropa interior 100 e", "Zapatillas 200 e", notas "50 e")
      allTasksList.forEach(t => {
        const { task: normalized, modified } = normalizeTaskPrices(t);
        if (modified) {
          state.updateTaskRaw(normalized);
        }
      });

      // Asegurar que cualquier tarea con prefijo explícito [D], [S], [M], [A] tenga su cycle_id
      // y sección correcta en listas de rutina (Care, Limpieza, Quehaceres), y eliminar el prefijo del título
      allTasksList.forEach(t => {
        const title = (t.title || '').trim();
        const p = getTaskPeriodicity(t, state.listSections, state.lists);
        const prefixP = getPeriodicityFromPrefix(title);
        const hasPrefix = Boolean(prefixP);

        const effectiveP = prefixP || p;
        if (!effectiveP && !hasPrefix) return;

        const expectedCycleId = effectiveP === 'day' ? 'cycle_day' :
                                effectiveP === 'week' ? 'cycle_week' :
                                effectiveP === 'month' ? 'cycle_month' :
                                effectiveP === 'year' ? 'cycle_year' : undefined;

        let needsUpdate = false;
        let newTitle = t.title;
        let newCycleId = t.cycle_id;
        let newSectionId = t.sectionId;

        // Si tiene prefijo en el título, limpiarlo para dejar el título natural
        if (hasPrefix) {
          const stripped = stripPeriodicityPrefix(t.title);
          if (stripped && stripped !== t.title) {
            newTitle = stripped;
            needsUpdate = true;
          }
          if (expectedCycleId && t.cycle_id !== expectedCycleId) {
            newCycleId = expectedCycleId;
            needsUpdate = true;
          }
        }

        // Si pertenece a una lista de rutinas periódicas (Care, Limpieza, Quehaceres)
        const isRoutineList = t.categoryId === careListId ||
                              t.categoryId === 'limpieza' ||
                              t.categoryId === 'quehaceres' ||
                              (quehaceresList && t.categoryId === quehaceresList.id);

        if (isRoutineList && effectiveP) {
          const currentSecPeriodicity = t.sectionId
            ? getSectionPeriodicity(t.sectionId, undefined, state.listSections, state.lists)
            : null;

          // Si no tiene sección o está en una sección de periodicidad distinta (ej. tarea diaria en sección Semanal)
          if (!t.sectionId || (hasPrefix && currentSecPeriodicity && currentSecPeriodicity !== effectiveP)) {
            const listSectionsForThisList = (state.listSections || []).filter(s => s.listId === t.categoryId);
            const targetSec = listSectionsForThisList.find(s => {
              const secP = getSectionPeriodicity(s.id, s.name, state.listSections, state.lists);
              return secP === effectiveP;
            });

            if (targetSec && targetSec.id !== t.sectionId) {
              newSectionId = targetSec.id;
              newCycleId = expectedCycleId;
              needsUpdate = true;
            }
          }
        }

        if (needsUpdate) {
          state.updateTaskRaw({
            ...t,
            title: newTitle,
            cycle_id: newCycleId,
            sectionId: newSectionId,
            updated_at: new Date().toISOString(),
            _is_dirty: true
          });
        }
      });

      // Eliminar sublistas obsoletas ahora que sus tareas están en Limpieza
      const obsoleteSublistIds = ['limpieza_diaria', 'limpieza_semanal', 'limpieza_mensual', 'limpieza_anual'];
      obsoleteSublistIds.forEach(id => {
        if (lists.some(l => l.id === id)) {
          state.removeList(id);
        }
      });
    }

    // Inicializar tareas de Primeros Pasos si no se ha ocultado la guía
    if (!isHidden) {
      const existingTasks = Object.values(state.tasks);
      
      // Limpiar tareas de primeros pasos existentes que tuvieran cycle_day accidentalmente asignado
      existingTasks.forEach(t => {
        if (t.categoryId === 'primeros_pasos' && t.cycle_id) {
          const updated = { ...t };
          delete updated.cycle_id;
          state.updateTaskRaw(updated);
        }
      });

      const hasOnboardingTasks = existingTasks.some(t => t.categoryId === 'primeros_pasos');
      if (!hasOnboardingTasks) {
        const defaultTasks: Partial<TaskItem>[] = [
          {
            id: 'task_onboarding_1',
            categoryId: 'primeros_pasos',
            title: 'Escribe tu primer recordatorio',
            description: 'Prueba abajo con «Reunión mañana a las 10:00 !alta @Trabajo»: la fecha, la hora y la lista se rellenan solas.',
            priority: 'high',
            status: 'pending',
            created_at: new Date().toISOString(),
            updated_at: EPOCH,
          },
          {
            id: 'task_onboarding_2',
            categoryId: 'primeros_pasos',
            title: 'Encuentra cualquier cosa al instante',
            description: 'Pulsa Ctrl+K (⌘K en Mac) para buscar entre tus recordatorios, listas y ciclos.',
            priority: 'medium',
            status: 'pending',
            created_at: new Date().toISOString(),
            updated_at: EPOCH,
          },
          {
            id: 'task_onboarding_3',
            categoryId: 'primeros_pasos',
            title: 'Concéntrate con el Modo Zen',
            description: 'Abre las opciones de un recordatorio (clic derecho o pulsación larga) y elige «Modo Enfoque Zen».',
            priority: 'low',
            status: 'pending',
            created_at: new Date().toISOString(),
            updated_at: EPOCH,
          },
          {
            id: 'task_onboarding_4',
            categoryId: 'primeros_pasos',
            title: 'Ordena con listas y prioridades',
            description: 'Crea listas desde la barra lateral y marca lo importante escribiendo !alta, !media o !baja.',
            priority: 'medium',
            status: 'pending',
            created_at: new Date().toISOString(),
            updated_at: EPOCH,
          },
          {
            id: 'task_onboarding_5',
            categoryId: 'primeros_pasos',
            title: 'Llévalos a todos tus dispositivos',
            description: 'Todo se guarda en este dispositivo. Al crear una cuenta, se sincroniza solo con tu móvil y tu ordenador.',
            priority: 'none',
            status: 'pending',
            created_at: new Date().toISOString(),
            updated_at: EPOCH,
          },
        ];
        defaultTasks.forEach((t) => state.addTask(t));
      }
    }

    runContentMigrations(state);
    state.cleanupDataHygiene();
    setIsDone(true);
  }, [hasHydrated, canSeedDefaults]);
  return !canSeedDefaults ? hasHydrated : isDone;
}
