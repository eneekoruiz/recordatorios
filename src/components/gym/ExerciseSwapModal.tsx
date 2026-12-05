import React, { useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { ArrowLeftRight, Check, Dumbbell, Plus, Search, Sparkles, X } from 'lucide-react';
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
    <div
      style={{
        position: 'fixed',
        inset: 0,
        zIndex: 999997,
        background: 'rgba(0, 0, 0, 0.48)',
        backdropFilter: 'blur(8px)',
        WebkitBackdropFilter: 'blur(8px)',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        padding: 16,
      }}
      onClick={onClose}
    >
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="exercise-swap-title"
        data-testid="exercise-swap-modal"
        onClick={(e) => e.stopPropagation()}
        style={{
          width: '100%',
          maxWidth: 460,
          maxHeight: '88dvh',
          display: 'flex',
          flexDirection: 'column',
          borderRadius: 18,
          background: 'var(--bg-card, #1c1c1e)',
          border: '1px solid var(--border-subtle)',
          boxShadow: '0 24px 60px rgba(0, 0, 0, 0.35)',
          color: 'var(--text-primary)',
          overflow: 'hidden',
        }}
      >
        {/* Header */}
        <div
          style={{
            padding: '16px 18px 12px',
            borderBottom: '1px solid var(--border-subtle)',
            display: 'flex',
            alignItems: 'flex-start',
            justifyContent: 'space-between',
            gap: 12,
          }}
        >
          <div style={{ minWidth: 0 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
              <ArrowLeftRight size={17} color="#ff3b30" />
              <h2 id="exercise-swap-title" style={{ margin: 0, fontSize: '1.04rem', fontWeight: 700 }}>
                Sustituir ejercicio
              </h2>
              <span
                data-testid="swap-muscle-group-badge"
                style={{
                  fontSize: '0.72rem',
                  fontWeight: 700,
                  padding: '2px 8px',
                  borderRadius: 999,
                  background: 'rgba(255, 59, 48, 0.14)',
                  color: '#ff3b30',
                }}
              >
                Grupo: {groupLabel}
              </span>
            </div>
            <p style={{ margin: '5px 0 0', fontSize: '0.82rem', color: 'var(--text-secondary)', lineHeight: 1.35 }}>
              ¿Máquina ocupada para <strong>{activeTitle}</strong>? Elige otro ejercicio de{' '}
              <strong>{groupLabel}</strong> o añade uno propio.
            </p>
          </div>
          <button
            type="button"
            aria-label="Cerrar selector de sustitución"
            onClick={onClose}
            style={{
              width: 34,
              height: 34,
              borderRadius: '50%',
              border: 'none',
              background: 'var(--bg-elevated, rgba(142,142,147,0.14))',
              color: 'var(--text-secondary)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              cursor: 'pointer',
              flexShrink: 0,
            }}
          >
            <X size={16} />
          </button>
        </div>

        {/* Scope toggle + search */}
        <div style={{ padding: '12px 18px', display: 'flex', flexDirection: 'column', gap: 10, borderBottom: '1px solid var(--border-subtle)' }}>
          <div style={{ display: 'flex', gap: 6 }}>
            <button
              type="button"
              onClick={() => setPermanent(false)}
              style={{
                flex: 1,
                padding: '7px 10px',
                borderRadius: 10,
                border: `1px solid ${!permanent ? 'var(--accent-primary)' : 'var(--border-subtle)'}`,
                background: !permanent ? 'color-mix(in srgb, var(--accent-primary) 14%, transparent)' : 'transparent',
                color: !permanent ? 'var(--accent-primary)' : 'var(--text-secondary)',
                fontSize: '0.78rem',
                fontWeight: 650,
                cursor: 'pointer',
              }}
            >
              Solo hoy (sesión actual)
            </button>
            <button
              type="button"
              onClick={() => setPermanent(true)}
              style={{
                flex: 1,
                padding: '7px 10px',
                borderRadius: 10,
                border: `1px solid ${permanent ? 'var(--accent-primary)' : 'var(--border-subtle)'}`,
                background: permanent ? 'color-mix(in srgb, var(--accent-primary) 14%, transparent)' : 'transparent',
                color: permanent ? 'var(--accent-primary)' : 'var(--text-secondary)',
                fontSize: '0.78rem',
                fontWeight: 650,
                cursor: 'pointer',
              }}
            >
              Cambiar en la rutina
            </button>
          </div>

          <div style={{ position: 'relative' }}>
            <Search
              size={15}
              color="var(--text-tertiary)"
              style={{ position: 'absolute', left: 11, top: '50%', transform: 'translateY(-50%)', pointerEvents: 'none' }}
            />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder={`Buscar alternativa de ${groupLabel}...`}
              aria-label={`Buscar alternativa de ${groupLabel}`}
              style={{
                width: '100%',
                boxSizing: 'border-box',
                padding: '9px 12px 9px 34px',
                borderRadius: 10,
                border: '1px solid var(--border-subtle)',
                background: 'var(--bg-surface)',
                color: 'var(--text-primary)',
                fontSize: '0.88rem',
                outline: 'none',
              }}
            />
          </div>
        </div>

        {/* Alternatives list */}
        <div
          style={{
            flex: 1,
            overflowY: 'auto',
            padding: '10px 14px',
            display: 'flex',
            flexDirection: 'column',
            gap: 6,
          }}
        >
          {sameGroupOptions.length === 0 ? (
            <div style={{ padding: '18px 12px', textAlign: 'center', fontSize: '0.84rem', color: 'var(--text-secondary)' }}>
              No hay coincidencias en {groupLabel}. Puedes añadirlo abajo y quedará guardado para futuros entrenamientos.
            </div>
          ) : (
            sameGroupOptions.map((opt) => (
              <button
                key={opt.id}
                type="button"
                data-testid="swap-option-btn"
                data-muscle-group={opt.muscleGroup}
                onClick={() => handleSelectOption(opt.name, opt.isCustom ? opt.id : undefined)}
                style={{
                  width: '100%',
                  textAlign: 'left',
                  padding: '10px 12px',
                  borderRadius: 12,
                  border: '1px solid var(--border-subtle)',
                  background: 'var(--bg-surface)',
                  color: 'var(--text-primary)',
                  cursor: 'pointer',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: 10,
                }}
              >
                <div style={{ minWidth: 0, flex: 1 }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                    <Dumbbell size={14} color={opt.isCustom ? '#af52de' : 'var(--accent-primary)'} />
                    <span style={{ fontWeight: 650, fontSize: '0.9rem' }}>{opt.name}</span>
                    {opt.isCustom && (
                      <span
                        style={{
                          fontSize: '0.68rem',
                          fontWeight: 700,
                          padding: '1px 6px',
                          borderRadius: 999,
                          background: 'rgba(175, 82, 222, 0.14)',
                          color: '#af52de',
                        }}
                      >
                        Tu perfil
                      </span>
                    )}
                  </div>
                  <div style={{ fontSize: '0.76rem', color: 'var(--text-secondary)', marginTop: 3 }}>
                    {opt.equipment} · {opt.note}
                  </div>
                </div>
                <span style={{ fontSize: '0.76rem', fontWeight: 700, color: 'var(--accent-primary)', whiteSpace: 'nowrap' }}>
                  Usar
                </span>
              </button>
            ))
          )}
        </div>

        {/* Add custom exercise section */}
        <div style={{ padding: '12px 18px 16px', borderTop: '1px solid var(--border-subtle)', background: 'var(--bg-elevated, rgba(0,0,0,0.03))' }}>
          {!isCreatingCustom ? (
            <button
              type="button"
              data-testid="custom-exercise-toggle-btn"
              onClick={() => setIsCreatingCustom(true)}
              style={{
                width: '100%',
                minHeight: 42,
                padding: '9px 12px',
                borderRadius: 12,
                border: '1px dashed var(--accent-primary)',
                background: 'color-mix(in srgb, var(--accent-primary) 8%, transparent)',
                color: 'var(--accent-primary)',
                fontWeight: 650,
                fontSize: '0.86rem',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                gap: 6,
                cursor: 'pointer',
              }}
            >
              <Plus size={16} />
              <span>¿No está en la lista? Añadir ejercicio de {groupLabel}</span>
            </button>
          ) : (
            <form onSubmit={handleSaveCustomExercise} style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                <span style={{ fontSize: '0.82rem', fontWeight: 700, display: 'inline-flex', alignItems: 'center', gap: 5 }}>
                  <Sparkles size={14} color="#af52de" />
                  Nuevo ejercicio para tu perfil ({groupLabel})
                </span>
                <button
                  type="button"
                  onClick={() => setIsCreatingCustom(false)}
                  style={{ background: 'none', border: 'none', color: 'var(--text-secondary)', fontSize: '0.78rem', cursor: 'pointer' }}
                >
                  Cancelar
                </button>
              </div>
              <input
                type="text"
                data-testid="custom-exercise-name-input"
                value={customName}
                onChange={(e) => setCustomName(e.target.value)}
                placeholder={`Nombre (ej. Remo Seal en banco)`}
                required
                style={{
                  width: '100%',
                  boxSizing: 'border-box',
                  padding: '9px 11px',
                  borderRadius: 10,
                  border: '1px solid var(--border-subtle)',
                  background: 'var(--bg-surface)',
                  color: 'var(--text-primary)',
                  fontSize: '0.88rem',
                }}
              />
              <div style={{ display: 'flex', gap: 8 }}>
                <input
                  type="text"
                  value={customEquipment}
                  onChange={(e) => setCustomEquipment(e.target.value)}
                  placeholder="Material (opcional)"
                  style={{
                    flex: 1,
                    minWidth: 0,
                    padding: '8px 10px',
                    borderRadius: 10,
                    border: '1px solid var(--border-subtle)',
                    background: 'var(--bg-surface)',
                    color: 'var(--text-primary)',
                    fontSize: '0.82rem',
                  }}
                />
                <input
                  type="text"
                  value={customNotes}
                  onChange={(e) => setCustomNotes(e.target.value)}
                  placeholder="Nota breve (opcional)"
                  style={{
                    flex: 1,
                    minWidth: 0,
                    padding: '8px 10px',
                    borderRadius: 10,
                    border: '1px solid var(--border-subtle)',
                    background: 'var(--bg-surface)',
                    color: 'var(--text-primary)',
                    fontSize: '0.82rem',
                  }}
                />
              </div>
              {formError && (
                <div style={{ fontSize: '0.76rem', color: '#ff3b30', fontWeight: 600 }}>{formError}</div>
              )}
              <button
                type="submit"
                data-testid="custom-exercise-save-btn"
                style={{
                  minHeight: 42,
                  borderRadius: 10,
                  border: 'none',
                  background: 'var(--accent-primary)',
                  color: '#ffffff',
                  fontWeight: 700,
                  fontSize: '0.86rem',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: 6,
                  cursor: 'pointer',
                }}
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
