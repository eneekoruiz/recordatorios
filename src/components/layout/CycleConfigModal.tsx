import { useState } from 'react';
import { AnimatePresence } from 'framer-motion';
import { Circle } from 'lucide-react';
import { CURATED_MODAL_PALETTE } from '../../constants/colors';
import { CYCLE_ICON_MAP } from '../../constants/icons';
import { HapticService } from '../../services/HapticService';
import { SoundService } from '../../services/SoundService';
import { useAppStore } from '../../store/useAppStore';
import { AppearanceFields, NameHero } from '../ui/AppearanceFields';
import { notify } from '../ui/confirmDialog';
import { Chips, FormGroup, NumberRow } from '../ui/FormRows';
import { FormSheet } from '../ui/FormSheet';

interface CycleConfigModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSuccess: (cycleId: string) => void;
}

const PRESETS = [
  { label: 'Quincenal', value: 15 }, { label: 'Bimestral', value: 60 }, { label: 'Trimestral', value: 90 },
  { label: 'Semestral', value: 180 }, { label: 'Bienal', value: 730 },
];
const STARTS = [{ value: 1, label: 'Lunes' }, { value: 5, label: 'Viernes' }, { value: 6, label: 'Sábado' }, { value: 0, label: 'Domingo' }];
const ICONS = Object.fromEntries(['star', 'rocket', 'sparkles', 'flame', 'sun', 'moon', 'globe', 'calendar', 'circle'].map((name) => [name, CYCLE_ICON_MAP[name] ?? Circle]));

/** Una frecuencia propia: cada cuántos días vuelven a quedar pendientes sus recordatorios. */
export function CycleConfigModal({ isOpen, onClose, onSuccess }: CycleConfigModalProps) {
  return <AnimatePresence>{isOpen && <CycleForm onClose={onClose} onSuccess={onSuccess} />}</AnimatePresence>;
}

function CycleForm({ onClose, onSuccess }: Omit<CycleConfigModalProps, 'isOpen'>) {
  const addCycle = useAppStore((state) => state.addCycle);
  const weekStart = useAppStore((state) => state.weeklyTasksDay ?? 1);
  const setWeekStart = useAppStore((state) => state.setWeeklyTasksDay);
  const [name, setName] = useState('');
  const [days, setDays] = useState<number | undefined>(90);
  const [color, setColor] = useState<string>(CURATED_MODAL_PALETTE[0]);
  const [icon, setIcon] = useState('star');
  const every = Math.floor(days ?? 0);
  const valid = Boolean(name.trim()) && every > 0;

  const save = () => {
    if (!valid) return;
    HapticService.notification('success');
    SoundService.playPop();
    const id = `cycle_${Date.now()}`;
    addCycle({ id, name: name.trim(), daysValue: every, isPinned: true, icon, color });
    notify(`Frecuencia «${name.trim()}» creada`);
    onSuccess(id);
  };

  return (
    <FormSheet title="Nueva frecuencia" onClose={onClose} onConfirm={save} confirmLabel="Crear" confirmDisabled={!valid} tint={color}>
      <NameHero icon={ICONS[icon]} color={color} value={name} onChange={setName} onEnter={save} label="Nombre de la frecuencia" />
      <FormGroup title="Cada cuánto" note={every > 0 ? `Sus recordatorios vuelven a quedar pendientes cada ${every === 1 ? 'día' : `${every} días`}.` : 'Di cada cuántos días se repite.'}>
        <div className="form-row is-stack">
          <Chips
            label="Frecuencias habituales" options={PRESETS} selected={[days]}
            onToggle={(value) => {
              setDays(value);
              if (!name.trim() || PRESETS.some((p) => p.label === name.trim())) setName(PRESETS.find((p) => p.value === value)!.label);
            }}
          />
        </div>
        <NumberRow title="Días" unit="días" value={days} onChange={setDays} placeholder="90" />
      </FormGroup>
      <AppearanceFields colors={CURATED_MODAL_PALETTE} color={color} onColor={setColor} icons={ICONS} icon={icon} onIcon={setIcon} />
      <FormGroup title="Tu semana empieza el" note="Vale para todo lo semanal, no solo para esta frecuencia.">
        <div className="form-row is-stack"><Chips label="Día en que empieza la semana" options={STARTS} selected={[weekStart]} onToggle={setWeekStart} /></div>
      </FormGroup>
    </FormSheet>
  );
}
