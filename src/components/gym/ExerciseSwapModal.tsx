import React, { useMemo, useState } from 'react';
import { ChevronRight, Dumbbell, Plus, Search } from 'lucide-react';
import type { GymMuscleGroup, TaskItem } from '../../models/Task';
import {
  MUSCLE_GROUP_LABELS,
  classifyGymMuscleGroup,
  getExercisesForMuscleGroup,
} from '../../domain/listModules/gimnasioModule';
import { useAppStore } from '../../store/useAppStore';
import { syncManager, isOfflineToken } from '../../sync/syncManager';
import { HapticService } from '../../services/HapticService';
import { FormSheet } from '../ui/FormSheet';
import { AppleSegmentedControl } from '../ui/AppleSegmentedControl';
import { focusOnMount } from '../../utils/focusOnMount';

interface ExerciseSwapModalProps {
  task: TaskItem;
  isOpen: boolean;
  onClose: () => void;
}

export const ExerciseSwapModal: React.FC<ExerciseSwapModalProps> = ({ task, isOpen, onClose }) => {
  const customExercises = useAppStore((s) => s.customExercises || []);
  const token = useAppStore((s) => s.token);
  const addCustomExercise = useAppStore((s) => s.addCustomExercise);
  const substituteGymExercise = useAppStore((s) => s.substituteGymExercise);

  const activeTitle = task.activeSubstitution?.substitutedTitle || task.title;
  const subMuscleGroup = task.activeSubstitution?.muscleGroup;
  const resolvedMuscleGroup: GymMuscleGroup = useMemo(
    () => subMuscleGroup || classifyGymMuscleGroup(activeTitle, customExercises, task.muscleGroup),
    [subMuscleGroup, activeTitle, customExercises, task.muscleGroup]
  );

  const [searchQuery, setSearchQuery] = useState('');
  const [permanent, setPermanent] = useState(false);
  const [isCreatingCustom, setIsCreatingCustom] = useState(false);
  const [customName, setCustomName] = useState('');
  const [customEquipment, setCustomEquipment] = useState('');
  const [customNotes, setCustomNotes] = useState('');
  const [formError, setFormError] = useState<string | null>(null);


  const sameGroupOptions = useMemo(() => {
    const options = getExercisesForMuscleGroup(resolvedMuscleGroup, customExercises, activeTitle);
    const q = searchQuery.trim().toLowerCase();
    if (!q) return options;
    return options.filter(
      (opt) =>
        opt.name.toLowerCase().includes(q) ||
        opt.equipment.toLowerCase().includes(q) ||
        opt.note.toLowerCase().includes(q)
    );
  }, [resolvedMuscleGroup, customExercises, activeTitle, searchQuery]);

  if (!isOpen) return null;

  const groupLabel = MUSCLE_GROUP_LABELS[resolvedMuscleGroup] || resolvedMuscleGroup;

  const handleSelectOption = (name: string, exerciseId?: string) => {
    HapticService.impact('medium');
    substituteGymExercise(task.id, {
      newTitle: name,
      exerciseId,
      muscleGroup: resolvedMuscleGroup,
      permanent,
      reason: 'Sustitución rápida durante el entrenamiento',
    });
    if (typeof window !== 'undefined') {
      window.dispatchEvent(
        new CustomEvent('show-toast', {
          detail: permanent
            ? `Ejercicio actualizado a «${name}» (${groupLabel})`
            : `Hoy haces «${name}» en lugar de «${task.activeSubstitution?.originalTitle || task.title}»`,
        })
      );
    }
    onClose();
  };

  const handleSaveCustomExercise = () => {
    const trimmed = customName.trim();
    if (trimmed.length < 2) {
      setFormError('Escribe un nombre de al menos 2 caracteres.');
      return;
    }
    setFormError(null);
    HapticService.notification('success');
    const created = addCustomExercise({
      name: trimmed,
      muscleGroup: resolvedMuscleGroup,
      equipment: customEquipment.trim() || undefined,
      notes: customNotes.trim() || undefined,
      isCompound: resolvedMuscleGroup === 'multiarticular',
      defaultSets: task.targetCount,
      defaultRestSec: task.restDuration,
    });
    substituteGymExercise(task.id, {
      newTitle: created.name,
      exerciseId: created.id,
      muscleGroup: resolvedMuscleGroup,
      permanent,
      reason: 'Ejercicio personalizado creado durante la sesión',
    });
    if (token && !isOfflineToken(token)) {
      setTimeout(() => {
        void syncManager.syncNow();
      }, 30);
    }
    if (typeof window !== 'undefined') {
      window.dispatchEvent(
        new CustomEvent('show-toast', {
          detail: `«${created.name}» guardado en tu perfil (${groupLabel}) y aplicado ahora`,
        })
      );
    }
    setCustomName('');
    setCustomEquipment('');
    setCustomNotes('');
    setIsCreatingCustom(false);
    onClose();
  };

  const canSave = customName.trim().length >= 2;
  const originalTitle = task.activeSubstitution?.originalTitle;

  if (isCreatingCustom) {
    return (
      <FormSheet
        title="Nuevo ejercicio"
        testId="exercise-swap-modal"
        onClose={onClose}
        onCancel={() => { setIsCreatingCustom(false); setFormError(null); }}
        cancelLabel="Atrás"
        onConfirm={() => handleSaveCustomExercise()}
        confirmLabel="Guardar"
        confirmDisabled={!canSave}
      >
        <form onSubmit={(e) => { e.preventDefault(); handleSaveCustomExercise(); }}>
          <p className="form-group-label">{groupLabel}</p>
          <div className="form-group">
            <input
              type="text"
              data-testid="custom-exercise-name-input"
              value={customName}
              onChange={(e) => setCustomName(e.target.value)}
              placeholder="Nombre"
              aria-label="Nombre del ejercicio"
              required
              className="form-input"
              ref={focusOnMount}
            />
            <input
              type="text"
              value={customEquipment}
              onChange={(e) => setCustomEquipment(e.target.value)}
              placeholder="Material (opcional)"
              aria-label="Material"
              className="form-input"
            />
            <input
              type="text"
              value={customNotes}
              onChange={(e) => setCustomNotes(e.target.value)}
              placeholder="Nota (opcional)"
              aria-label="Nota"
              className="form-input"
            />
          </div>
          <p className="form-group-footer" role={formError ? 'alert' : undefined} style={formError ? { color: 'var(--accent-red)' } : undefined}>
            {formError ?? `Se guarda en tu perfil y sustituye ahora a «${activeTitle}».`}
          </p>
          <button type="submit" data-testid="custom-exercise-save-btn" hidden disabled={!canSave} />
        </form>
      </FormSheet>
    );
  }

  return (
    <FormSheet title="Cambiar ejercicio" testId="exercise-swap-modal" onClose={onClose}>
      <div>
        <p className="form-group-label">Ahora</p>
        <div className="form-group">
          <div className="form-row" style={{ cursor: 'default' }}>
            <span className="form-row-icon" style={{ background: 'var(--accent-red, #ff3b30)' }} aria-hidden="true">
              <Dumbbell size={16} />
            </span>
            <span className="form-row-text">
              <span className="form-row-title">{activeTitle}</span>
              {originalTitle && originalTitle !== activeTitle && (
                <span className="form-row-sub">En lugar de {originalTitle}</span>
              )}
            </span>
            <span data-testid="swap-muscle-group-badge" className="form-tag">{groupLabel}</span>
          </div>
        </div>
      </div>

      <div className="form-segment">
        <AppleSegmentedControl<'today' | 'routine'>
          ariaLabel="Alcance del cambio"
          fullWidth
          options={[
            { value: 'today', label: 'Solo hoy' },
            { value: 'routine', label: 'En la rutina' },
          ]}
          value={permanent ? 'routine' : 'today'}
          onChange={(v) => setPermanent(v === 'routine')}
        />
        <p className="form-group-footer">
          {permanent ? 'Cambia el ejercicio en la rutina para las próximas sesiones.' : 'Solo para esta sesión; la rutina no cambia.'}
        </p>
      </div>

      <div>
        <div className="form-group form-search">
          <Search size={16} aria-hidden="true" />
          <input
            type="search"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder={`Buscar en ${groupLabel}`}
            aria-label={`Buscar alternativa de ${groupLabel}`}
            className="form-input"
          />
        </div>
      </div>

      <div>
        <p className="form-group-label">Alternativas</p>
        <div className="form-group">
          {sameGroupOptions.length === 0 && (
            <div className="form-row" style={{ cursor: 'default', color: 'var(--text-secondary)' }}>
              Nada coincide en {groupLabel}.
            </div>
          )}
          {sameGroupOptions.map((opt) => (
            <button
              key={opt.id}
              type="button"
              data-testid="swap-option-btn"
              data-muscle-group={opt.muscleGroup}
              onClick={() => handleSelectOption(opt.name, opt.isCustom ? opt.id : undefined)}
              className="form-row"
            >
              <span className="form-row-text">
                <span className="form-row-title">{opt.name}</span>
                {(opt.equipment || opt.note) && (
                  <span className="form-row-sub">{[opt.equipment, opt.note].filter(Boolean).join(' · ')}</span>
                )}
              </span>
              {opt.isCustom && <span className="form-tag" style={{ ['--tag-color' as string]: 'var(--accent-indigo, #5856d6)' }}>Tuyo</span>}
              <ChevronRight size={17} className="form-row-chevron" aria-hidden="true" />
            </button>
          ))}
          <button
            type="button"
            data-testid="custom-exercise-toggle-btn"
            onClick={() => setIsCreatingCustom(true)}
            className="form-row is-action"
          >
            <span className="form-row-icon" aria-hidden="true"><Plus size={18} /></span>
            <span className="form-row-text"><span className="form-row-title">Añadir otro ejercicio</span></span>
          </button>
        </div>
      </div>
    </FormSheet>
  );
};
