import React, { useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { ArrowLeftRight, Check, Dumbbell, Plus, Search, X } from 'lucide-react';
import type { GymMuscleGroup, TaskItem } from '../../models/Task';
import {
  MUSCLE_GROUP_LABELS,
  classifyGymMuscleGroup,
  getExercisesForMuscleGroup,
} from '../../domain/listModules/gimnasioModule';
import { useAppStore } from '../../store/useAppStore';
import { syncManager, isOfflineToken } from '../../sync/syncManager';
import { HapticService } from '../../services/HapticService';
import { useModalFocus } from '../../hooks/useModalFocus';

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

  const dialogRef = useRef<HTMLDivElement>(null);
  useModalFocus(dialogRef, isOpen, onClose);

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

  const handleSaveCustomExercise = (e: React.FormEvent) => {
    e.preventDefault();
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

  return createPortal(
    <div className="apple-sheet-backdrop" onClick={onClose}>
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="exercise-swap-title"
        data-testid="exercise-swap-modal"
        className="apple-sheet-card"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="apple-sheet-header">
          <div style={{ minWidth: 0 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
              <span className="apple-sheet-badge-icon apple-sheet-badge-icon--danger" aria-hidden="true">
                <ArrowLeftRight size={16} />
              </span>
              <h2 id="exercise-swap-title" className="apple-sheet-title">
                Sustituir ejercicio
              </h2>
              <span
                data-testid="swap-muscle-group-badge"
                className="swap-pill-badge"
              >
                {groupLabel}
              </span>
            </div>
            <p className="apple-sheet-subtitle">
              ¿Máquina ocupada para <strong>{activeTitle}</strong>? Elige otra opción de{' '}
              <strong>{groupLabel}</strong> o añade una propia.
            </p>
          </div>
          <button
            type="button"
            aria-label="Cerrar selector de sustitución"
            className="apple-sheet-close"
            onClick={onClose}
          >
            <X size={16} />
          </button>
        </div>

        {/* Scope toggle + search */}
        <div className="apple-search-wrap" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
          <div style={{ display: 'flex', gap: 6 }}>
            <button
              type="button"
              onClick={() => setPermanent(false)}
              className={`apple-btn ${!permanent ? 'apple-btn--tinted' : 'apple-btn--secondary'}`}
              style={{ flex: 1, minHeight: 36, fontSize: '0.8rem', padding: '6px 10px' }}
            >
              Solo hoy (sesión actual)
            </button>
            <button
              type="button"
              onClick={() => setPermanent(true)}
              className={`apple-btn ${permanent ? 'apple-btn--tinted' : 'apple-btn--secondary'}`}
              style={{ flex: 1, minHeight: 36, fontSize: '0.8rem', padding: '6px 10px' }}
            >
              Cambiar en la rutina
            </button>
          </div>

          <div style={{ position: 'relative' }}>
            <Search
              size={15}
              style={{ position: 'absolute', insetInlineStart: 11, top: '50%', transform: 'translateY(-50%)', color: 'var(--text-secondary)', pointerEvents: 'none' }}
            />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder={`Buscar alternativa de ${groupLabel}...`}
              aria-label={`Buscar alternativa de ${groupLabel}`}
              className="apple-field-input apple-field-input--search"
            />
          </div>
        </div>

        {/* Alternatives list */}
        <div className="apple-sheet-body">
          {sameGroupOptions.length === 0 ? (
            <div style={{ padding: '18px 12px', textAlign: 'center', fontSize: '0.84rem', color: 'var(--text-secondary)' }}>
              No hay coincidencias en {groupLabel}. Añádelo abajo para guardarlo en tu perfil.
            </div>
          ) : (
            sameGroupOptions.map((opt) => (
              <button
                key={opt.id}
                type="button"
                data-testid="swap-option-btn"
                data-muscle-group={opt.muscleGroup}
                onClick={() => handleSelectOption(opt.name, opt.isCustom ? opt.id : undefined)}
                className="swap-option-btn"
              >
                <div style={{ minWidth: 0, flex: 1 }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                    <Dumbbell size={14} color={opt.isCustom ? 'var(--accent-indigo, #5856d6)' : 'var(--accent-blue)'} />
                    <span style={{ fontWeight: 650, fontSize: '0.9rem' }}>{opt.name}</span>
                    {opt.isCustom && (
                      <span className="swap-pill-badge swap-pill-badge--custom">
                        Tu perfil
                      </span>
                    )}
                  </div>
                  <div style={{ fontSize: '0.76rem', color: 'var(--text-secondary)', marginTop: 3 }}>
                    {opt.equipment} · {opt.note}
                  </div>
                </div>
                <span style={{ fontSize: '0.78rem', fontWeight: 650, color: 'var(--accent-blue)', whiteSpace: 'nowrap' }}>
                  Usar
                </span>
              </button>
            ))
          )}
        </div>

        {/* Add custom exercise section */}
        <div className="apple-sheet-footer">
          {!isCreatingCustom ? (
            <button
              type="button"
              data-testid="custom-exercise-toggle-btn"
              onClick={() => setIsCreatingCustom(true)}
              className="apple-btn apple-btn--tinted apple-btn--full"
            >
              <Plus size={16} />
              <span>¿No está en la lista? Añadir ejercicio de {groupLabel}</span>
            </button>
          ) : (
            <form onSubmit={handleSaveCustomExercise} style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
                <span style={{ fontSize: '0.82rem', fontWeight: 700, display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                  <Dumbbell size={14} color="var(--accent-blue)" />
                  Nuevo ejercicio para tu perfil ({groupLabel})
                </span>
                <button
                  type="button"
                  onClick={() => setIsCreatingCustom(false)}
                  className="apple-btn apple-btn--ghost"
                  style={{ minHeight: 28, padding: '4px 8px', fontSize: '0.78rem' }}
                >
                  Cancelar
                </button>
              </div>
              <input
                type="text"
                data-testid="custom-exercise-name-input"
                value={customName}
                onChange={(e) => setCustomName(e.target.value)}
                placeholder="Nombre (ej. Remo Seal en banco)"
                required
                className="apple-field-input"
              />
              <div style={{ display: 'flex', gap: 8 }}>
                <input
                  type="text"
                  value={customEquipment}
                  onChange={(e) => setCustomEquipment(e.target.value)}
                  placeholder="Material (opcional)"
                  className="apple-field-input apple-field-input--sm"
                />
                <input
                  type="text"
                  value={customNotes}
                  onChange={(e) => setCustomNotes(e.target.value)}
                  placeholder="Nota breve (opcional)"
                  className="apple-field-input apple-field-input--sm"
                />
              </div>
              {formError && (
                <div style={{ fontSize: '0.76rem', color: 'var(--accent-red)', fontWeight: 600 }}>{formError}</div>
              )}
              <button
                type="submit"
                data-testid="custom-exercise-save-btn"
                className="apple-btn apple-btn--primary apple-btn--full"
              >
                <Check size={16} />
                <span>Guardar en mi perfil y usar ahora</span>
              </button>
            </form>
          )}
        </div>
      </div>
    </div>,
    document.body
  );
};
