import { useState } from 'react';
import { FormGroup, SwitchRow } from '../ui/FormRows';
import { FormSheet } from '../ui/FormSheet';
import { AnimatePresence } from 'framer-motion';
import { Check, ChevronRight } from 'lucide-react';
import { useAppStore } from '../../store/useAppStore';
import { HapticService } from '../../services/HapticService';
import { getSectionGymSplit, type GymRoutineSplit } from '../../utils/gymExercises';
import { GymRoutineDetailSheet } from './GymRoutineDetailSheet';
import { GYM_SPLIT_ORDER, getGymSplitDaysLabel, getGymSplitTagline, getGymSplitTitle, splitGymDayName } from './gymRoutineData';
import './gym-routines.css';

interface GymRoutineModalProps {
  isOpen: boolean;
  onClose: () => void;
  listId: string;
}

/**
 * Ajustes de la rutina del Gimnasio, al estilo de Ajustes de iOS: qué día toca hoy, qué rutina se
 * usa (cada una se abre completa antes de activarla) y si se ven los descansos entre ejercicios.
 */
export function GymRoutineModal({ isOpen, onClose, listId }: GymRoutineModalProps) {
  const [detailSplit, setDetailSplit] = useState<GymRoutineSplit | null>(null);
  // Hoy, fijado al abrir: una elección de día solo vale para el día en que se hizo.
  const [todayKey] = useState(() => new Date().toDateString());

  const lists = useAppStore(state => state.lists);
  const listSections = useAppStore(state => state.listSections);
  const updateList = useAppStore(state => state.updateList);
  const currentList = lists.find(l => l.id === listId);

  if (!currentList) return null;

  const currentSplit: GymRoutineSplit = (currentList.activeRoutineSplit as GymRoutineSplit) || 'torso_pierna_4d';
  const pickedDayId = currentList.activeGymDaySectionId && currentList.activeGymDaySetAt
    && new Date(currentList.activeGymDaySetAt).toDateString() === todayKey
    ? currentList.activeGymDaySectionId : undefined;
  const showRestPeriods = currentList.showRestPeriods ?? false;

  // Solo los días de la rutina en uso (las otras rutinas también viven en la lista).
  const daySections = listSections
    .filter(s => {
      if (s.listId !== listId || s.deleted_at) return false;
      const split = getSectionGymSplit(s);
      return split === currentSplit || (split === 'other' && /d[ií]a\s*\d/i.test(s.name));
    })
    .sort((a, b) => (a.order ?? 0) - (b.order ?? 0));

  const handleSelectDay = (sectionId?: string) => {
    HapticService.selection();
    updateList(listId, sectionId
      ? { activeGymDaySectionId: sectionId, activeGymDaySetAt: Date.now() }
      : { activeGymDaySectionId: undefined, activeGymDaySetAt: undefined });
  };

  return (
    <>
      <AnimatePresence>
        {isOpen && (
          <FormSheet title="Rutina de gimnasio" onClose={onClose} onConfirm={onClose} confirmLabel="Listo" cancelLabel={null} testId="gym-routine-modal">
          <div>
            <p className="form-group-label">Entreno de hoy</p>
            <div className="form-group" role="radiogroup" aria-label="Entreno de hoy">
              <button type="button" className="form-row" role="radio" aria-checked={!pickedDayId} onClick={() => handleSelectDay(undefined)}>
                <span className="form-row-text">
                  <span className="form-row-title">Automático</span>
                  <span className="form-row-sub">Sigue el orden de la rutina según lo que ya has entrenado.</span>
                </span>
                {!pickedDayId && <Check size={18} strokeWidth={2.6} color="var(--accent)" aria-hidden="true" />}
              </button>
              {daySections.map(sec => {
                const isSelected = pickedDayId === sec.id;
                const name = splitGymDayName(sec.name);
                return (
                  <button key={sec.id} type="button" className="form-row" role="radio" aria-checked={isSelected} onClick={() => handleSelectDay(sec.id)}>
                    <span className="form-row-text">
                      <span className="form-row-title">{name.label ? `${name.label} · ${name.focus}` : sec.name}</span>
                      {name.detail && <span className="form-row-sub">{name.detail}</span>}
                    </span>
                    {isSelected && <Check size={18} strokeWidth={2.6} color="var(--accent)" aria-hidden="true" />}
                  </button>
                );
              })}
            </div>
            <p className="form-group-footer">Elegir un día lo deja como entreno de hoy; mañana vuelve el orden automático.</p>
          </div>

          <div>
            <p className="form-group-label">Rutina</p>
            <div className="form-group">
              {GYM_SPLIT_ORDER.map(split => {
                const isCurrent = split === currentSplit;
                return (
                  <button
                    key={split}
                    type="button"
                    className="form-row"
                    data-testid={`gym-routine-row-${split}`}
                    aria-label={`${getGymSplitTitle(split)}, ${getGymSplitDaysLabel(split)}${isCurrent ? ', en uso' : ''}. Ver rutina completa`}
                    onClick={() => {
                      HapticService.selection();
                      setDetailSplit(split);
                    }}
                  >
                    <span className="form-row-text">
                      <span className="form-row-title">{getGymSplitTitle(split)}</span>
                      <span className="form-row-sub">{getGymSplitDaysLabel(split)} · {getGymSplitTagline(split)}</span>
                    </span>
                    {isCurrent && <span className="form-row-sub" style={{ marginTop: 0 }}>En uso</span>}
                    <ChevronRight size={17} strokeWidth={2.4} style={{ color: 'var(--ink-3)', flexShrink: 0 }} aria-hidden="true" />
                  </button>
                );
              })}
            </div>
            <p className="form-group-footer">Abre una rutina para ver todos sus días y ejercicios antes de usarla.</p>
          </div>

          <FormGroup title="Descansos">
            <SwitchRow title="Mostrar descansos" sub="Una fila con cronómetro entre ejercicios" checked={showRestPeriods} onChange={(on) => { HapticService.selection(); updateList(listId, { showRestPeriods: on }); }} />
          </FormGroup>
          </FormSheet>
        )}
      </AnimatePresence>
      <GymRoutineDetailSheet split={isOpen ? detailSplit : null} listId={listId} currentSplit={currentSplit} onClose={() => setDetailSplit(null)} />
    </>
  );
}
