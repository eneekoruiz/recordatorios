import React, { useState } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { Repeat } from 'lucide-react';
import { SectionTrailing } from './SectionTrailing';
import { CustomSelect } from '../../ui/CustomSelect';
import type { CustomCycle, ListSection } from '../../../models/Task';
import { formatSectionTitle, getSectionPeriodicity } from '../../../utils/sectionRoutine';
import { focusOnMount } from '../../../utils/focusOnMount';
import { useAppStore } from '../../../store/useAppStore';

interface DrawerRecurrenceSectionProps {
  cardRepeatOpen: boolean;
  setCardRepeatOpen: (open: boolean) => void;
  cycleId?: string;
  setCycleId: (cycleId?: string) => void;
  cycles: CustomCycle[];
  sectionId?: string;
  setSectionId: (sectionId?: string) => void;
  category: string;
  listSections: ListSection[];
  showInlineInput: boolean;
  setShowInlineInput: (show: boolean) => void;
  inlineInputValue: string;
  setInlineInputValue: (val: string) => void;
  onAddListSection: (name: string) => void;
  children?: React.ReactNode;
}

export const DrawerRecurrenceSection: React.FC<DrawerRecurrenceSectionProps> = ({
  cardRepeatOpen,
  setCardRepeatOpen,
  cycleId,
  setCycleId,
  cycles,
  sectionId,
  setSectionId,
  category,
  listSections,
  showInlineInput,
  setShowInlineInput,
  inlineInputValue,
  setInlineInputValue,
  onAddListSection,
  children
}) => {
  const [isCustomDaysOpen, setIsCustomDaysOpen] = useState(false);
  const [customDaysVal, setCustomDaysVal] = useState(2);

  const ensureAndSetCycle = (id: string, name: string, daysValue: number) => {
    const existing = cycles.find(c => c.id === id);
    if (!existing) {
      useAppStore.getState().addCycle({
        id,
        name,
        daysValue,
        isPinned: false,
        icon: 'repeat',
        color: '#007aff'
      });
    }
    setCycleId(id);
  };

  // Opciones de ciclo combinando canónicas, presets frecuentes (cada 2, 3, 5, 15 días) y custom
  const PRESET_INTERVALS = [
    { id: 'cycle_cada_2_dias', name: 'Cada 2 días', days: 2 },
    { id: 'cycle_cada_3_dias', name: 'Cada 3 días', days: 3 },
    { id: 'cycle_cada_5_dias', name: 'Cada 5 días', days: 5 },
    { id: 'cycle_cada_15_dias', name: 'Cada 15 días', days: 15 },
  ];

  const cycleOptions = [
    { value: '', label: 'Nunca' },
    { value: 'cycle_day', label: 'Diario', color: '#ff9500' },
    { value: 'cycle_cada_2_dias', label: 'Cada 2 días', color: '#007aff' },
    { value: 'cycle_cada_3_dias', label: 'Cada 3 días', color: '#007aff' },
    { value: 'cycle_cada_5_dias', label: 'Cada 5 días', color: '#007aff' },
    { value: 'cycle_week', label: 'Semanal', color: '#007aff' },
    { value: 'cycle_cada_15_dias', label: 'Cada 15 días', color: '#5856d6' },
    { value: 'cycle_month', label: 'Mensual', color: '#af52de' },
    { value: 'cycle_year', label: 'Anual', color: '#34c759' },
  ];

  // Añadir cualquier ciclo personalizado adicional presente en `cycles` que no esté ya en las opciones fijas
  const knownIds = new Set(cycleOptions.map(o => o.value));
  (cycles || []).forEach(c => {
    if (c && c.id && !knownIds.has(c.id) && !c.deleted_at) {
      cycleOptions.push({
        value: c.id,
        label: c.name,
        color: c.color || '#007aff'
      });
    }
  });

  cycleOptions.push({
    value: '__custom_days__',
    label: '+ Cada X días (personalizado)...',
    color: '#007aff'
  });

  return (
    <div id="drawer-recurrence-card" className="section-card">
      <button
        type="button"
        className="section-card-header"
        onClick={() => setCardRepeatOpen(!cardRepeatOpen)}
        aria-expanded={cardRepeatOpen}
      >
        <span style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <Repeat size={16} color="var(--accent-green)" />
          Repetición y ubicación
        </span>
        <SectionTrailing open={cardRepeatOpen} summary={cycleId ? (cycles.find((c) => c.id === cycleId)?.name ?? '') : ''} />
      </button>
      <AnimatePresence>
        {cardRepeatOpen && (
          <motion.div initial={{ height: 0, opacity: 0 }} animate={{ height: 'auto', opacity: 1 }} exit={{ height: 0, opacity: 0 }} transition={{ height: { duration: 0.3, ease: [0.22, 1, 0.36, 1] }, opacity: { duration: 0.2 } }} style={{ overflow: 'hidden' }}>
            <div className="section-card-content">
              <div id="drawer-recurrence-row" className="detail-row" style={{ padding: '8px 0' }}>
                <span className="detail-label">Repetir (Ciclo)</span>
                <CustomSelect
                  id="drawer-recurrence-select"
                  className="detail-select"
                  value={cycleId || ''}
                  onChange={val => {
                    if (val === '__custom_days__') {
                      setIsCustomDaysOpen(true);
                      return;
                    }
                    const preset = PRESET_INTERVALS.find(p => p.id === val);
                    if (preset) {
                      ensureAndSetCycle(preset.id, preset.name, preset.days);
                    } else {
                      setCycleId(val || undefined);
                    }
                  }}
                  options={cycleOptions} aria-label="Repetir (ciclo)"
                />
              </div>

              {isCustomDaysOpen && (
                <div style={{ margin: '8px 0 12px', padding: '12px', background: 'var(--bg-elevated)', borderRadius: '10px', border: '1px solid var(--border-subtle)', display: 'flex', flexDirection: 'column', gap: '8px' }}>
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                    <span style={{ fontSize: '0.84rem', fontWeight: 600, color: 'var(--text-primary)' }}>Repetir cada X días</span>
                    <span style={{ fontSize: '0.74rem', color: 'var(--text-secondary)' }}>Sin saturar barra lateral</span>
                  </div>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                    <button
                      type="button"
                      onClick={() => setCustomDaysVal(prev => Math.max(2, prev - 1))}
                      style={{ width: 32, height: 32, borderRadius: 8, border: '1px solid var(--border-subtle)', background: 'var(--bg-card)', color: 'var(--text-primary)', fontSize: '1.1rem', fontWeight: 600, cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center' }}
                      aria-label="Restar un día"
                    >
                      -
                    </button>
                    <input
                      type="number"
                      min={2}
                      max={365}
                      value={customDaysVal}
                      onChange={e => {
                        const v = parseInt(e.target.value, 10);
                        if (!isNaN(v) && v >= 1) setCustomDaysVal(v);
                      }}
                      style={{ width: 56, height: 32, textAlign: 'center', borderRadius: 8, border: '1px solid var(--border-subtle)', background: 'var(--bg-input, var(--bg-card))', color: 'var(--text-primary)', fontSize: '0.94rem', fontWeight: 600 }}
                      aria-label="Número de días"
                    />
                    <span style={{ fontSize: '0.88rem', color: 'var(--text-primary)', fontWeight: 500 }}>días</span>
                    <button
                      type="button"
                      onClick={() => setCustomDaysVal(prev => Math.min(365, prev + 1))}
                      style={{ width: 32, height: 32, borderRadius: 8, border: '1px solid var(--border-subtle)', background: 'var(--bg-card)', color: 'var(--text-primary)', fontSize: '1.1rem', fontWeight: 600, cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center' }}
                      aria-label="Sumar un día"
                    >
                      +
                    </button>
                    <div style={{ flex: 1 }} />
                    <button
                      type="button"
                      onClick={() => {
                        const days = Math.max(2, customDaysVal);
                        ensureAndSetCycle(`cycle_cada_${days}_dias`, `Cada ${days} días`, days);
                        setIsCustomDaysOpen(false);
                      }}
                      style={{ background: 'var(--accent-primary)', color: 'white', border: 'none', borderRadius: 8, padding: '0 12px', height: 32, fontWeight: 600, fontSize: '0.82rem', cursor: 'pointer' }}
                    >
                      Aplicar
                    </button>
                    <button
                      type="button"
                      onClick={() => setIsCustomDaysOpen(false)}
                      style={{ background: 'transparent', color: 'var(--text-secondary)', border: 'none', padding: '0 6px', height: 32, fontSize: '0.82rem', cursor: 'pointer' }}
                    >
                      Cancelar
                    </button>
                  </div>
                </div>
              )}

              <div className="divider"></div>

              <div className="detail-row" style={{ padding: '8px 0' }}>
                <span className="detail-label">Sección de Lista</span>
                <CustomSelect
                  className="detail-select"
                  value={sectionId || ''}
                  onChange={val => {
                    if (val === 'new') {
                      setShowInlineInput(true);
                      setInlineInputValue('');
                    } else {
                      const nextSectionId = val || undefined;
                      setSectionId(nextSectionId);
                      if (nextSectionId) {
                        const secObj = listSections.find(s => s.id === nextSectionId);
                        const secPeriod = getSectionPeriodicity(nextSectionId, secObj?.name, listSections, useAppStore.getState().lists);
                        if (secPeriod) {
                          setCycleId(`cycle_${secPeriod}`);
                        } else if (nextSectionId.toLowerCase().includes('aburr')) {
                          setCycleId(undefined);
                        }
                      } else {
                        setCycleId(undefined);
                      }
                    }
                  }}
                  options={[
                    { value: '', label: 'Sin sección' },
                    { value: 'new', label: '+ Crear nueva sección...' },
                    ...listSections
                      .filter(s => s.listId === category && !s.deleted_at)
                      .map(s => {
                        const parent = s.parentId ? listSections.find(p => p.id === s.parentId) : null;
                        const label = parent ? `${formatSectionTitle(parent.name)} › ${formatSectionTitle(s.name)}` : formatSectionTitle(s.name);
                        return { value: s.id, label };
                      })
                  ]} aria-label="Sección de lista"
                />

                {showInlineInput && (
                  <div style={{ marginTop: '12px', padding: '12px', background: 'var(--bg-elevated)', borderRadius: '8px', border: '1px solid var(--border-subtle)', display: 'flex', gap: '8px', flexDirection: 'column' }}>
                    <span style={{ fontSize: '0.8rem', fontWeight: 500 }}>Nueva sección</span>
                    <div style={{ display: 'flex', gap: '8px' }}>
                      <input
                        ref={focusOnMount}
                        value={inlineInputValue}
                        onChange={e => setInlineInputValue(e.target.value)}
                        placeholder="Nombre de sección"
                        style={{ flex: 1, padding: '6px 12px', borderRadius: '6px', border: '1px solid var(--border-subtle)', fontSize: '0.9rem' }} aria-label="Nombre de la nueva sección"
                      />
                      <button
                        type="button"
                        onClick={() => {
                          if (inlineInputValue.trim()) {
                            onAddListSection(inlineInputValue.trim());
                            setShowInlineInput(false);
                          }
                        }}
                        style={{ background: 'var(--accent-primary)', color: 'white', border: 'none', borderRadius: '6px', padding: '6px 12px', fontWeight: 600, cursor: 'pointer' }}
                      >
                        Guardar
                      </button>
                      <button
                        type="button"
                        onClick={() => setShowInlineInput(false)}
                        style={{ background: 'transparent', color: 'var(--text-secondary)', border: 'none', padding: '6px 8px', cursor: 'pointer' }}
                      >
                        Cancelar
                      </button>
                    </div>
                  </div>
                )}
              </div>

              {children}
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
};
