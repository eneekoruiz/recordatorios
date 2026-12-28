import { useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence } from 'framer-motion';
import { Archive, ArchiveRestore, Copy, Dumbbell, Ellipsis, Feather, Pause, Pencil, Play, Plus, Scale, TextCursorInput, Trash2 } from 'lucide-react';
import { BodyEvolution } from '../body/BodyEvolution';
import { AppleSegmentedControl } from '../ui/AppleSegmentedControl';
import { ServicePage } from '../ui/ServicePage';
import { FormSheet } from '../ui/FormSheet';
import { FormGroup, LinkRow } from '../ui/FormRows';
import { MenuDivider, MenuItem, MenuSurface } from '../ui/MenuSurface';
import { Meter } from '../ui/Meter';
import { confirmDialog } from '../ui/confirmDialog';
import { useMediaQuery } from '../../hooks/useMediaQuery';
import { useTrainingStore } from '../../store/useTrainingStore';
import { useAppStore } from '../../store/useAppStore';
import type { Routine, RoutineSplit, TrainingDay } from '../../models/Training';
import { SPLIT_LABELS, buildRoutine } from '../../data/routineTemplates';
import { MUSCLE_LABELS } from '../../data/exerciseLibrary';
import { weeklyVolume } from '../../utils/strength';
import { fmtDuration } from '../../utils/patternEngine';
import { plural } from '../../utils/format';
import { InsightCard } from './InsightCard';
import { RoutineEditor } from './RoutineEditor';
import { TrainingSession } from './TrainingSession';
import './Training.css';

const SPLITS: RoutineSplit[] = ['ppl', 'torso_pierna', 'full_body', 'five_day', 'custom'];
/** «Torso / Pierna (4 días)» → el nombre a la izquierda y los días a la derecha. */
const splitParts = (split: RoutineSplit) => { const [, name, days] = /^(.*?)(?: \((.*)\))?$/.exec(SPLIT_LABELS[split]) ?? [, SPLIT_LABELS[split]]; return { name: name as string, days }; };
const fmtDate = (at: number) => new Date(at).toLocaleDateString('es-ES', { weekday: 'short', day: 'numeric', month: 'short' }).replace('.', '');

export function TrainingView({ onBack, initialView = 'routines' }: { onBack: () => void; initialView?: 'routines' | 'evolution' }) {
  const routines = useTrainingStore((s) => s.routines);
  const sessions = useTrainingStore((s) => s.sessions);
  const activeSession = useTrainingStore((s) => s.activeSession);
  const store = useTrainingStore.getState;
  const userId = useAppStore((s) => s.userId);
  useEffect(() => { useTrainingStore.getState().ensureOwner(userId); }, [userId]);
  const phone = useMediaQuery('(max-width: 768px)');
  const [editing, setEditing] = useState<Routine | null>(null);
  const [running, setRunning] = useState<{ routine: Routine; day: TrainingDay; resume?: boolean } | null>(null);
  const [menuId, setMenuId] = useState<string | null>(null);
  const anchor = useRef<HTMLButtonElement | null>(null);
  const [creating, setCreating] = useState(false);
  const [renaming, setRenaming] = useState<{ id: string; name: string } | null>(null);
  const [showArchived, setShowArchived] = useState(false);
  const [viewMode, setViewMode] = useState<'routines' | 'evolution'>(initialView);

  const active = routines.find((r) => r.status === 'active');
  const saved = routines.filter((r) => r.status === 'saved' || r.status === 'paused');
  const archived = routines.filter((r) => r.status === 'archived');
  const volume = useMemo(() => Object.entries(weeklyVolume(sessions)).sort((a, b) => b[1] - a[1]), [sessions]);
  const recent = [...sessions].sort((a, b) => b.endedAt - a.endedAt).slice(0, 5);
  const resumable = activeSession ? routines.find((r) => r.id === activeSession.routineId) : undefined;
  const inMenu = routines.find((r) => r.id === menuId);

  const create = (split: RoutineSplit) => {
    const routine = buildRoutine(split);
    // La primera rutina que se crea pasa a ser la que está en curso.
    const status = routines.some((r) => r.status === 'active') ? 'saved' : 'active';
    store().addRoutine({ ...routine, status });
    setCreating(false);
    if (split === 'custom') setEditing({ ...routine, status });
  };
  const rename = () => {
    if (renaming?.name.trim()) store().updateRoutine(renaming.id, { name: renaming.name.trim() });
    setRenaming(null);
  };
  /** Cierra el menú y hace lo que se ha elegido. */
  const pick = (action: () => void) => () => { setMenuId(null); action(); };
  const remove = async (routine: Routine) => {
    const ok = await confirmDialog({ title: `¿Eliminar «${routine.name}»?`, message: 'Las sesiones que ya has hecho se conservan.', confirmText: 'Eliminar', tone: 'danger' });
    if (ok) store().deleteRoutine(routine.id);
  };

  const moreButton = (routine: Routine) => (
    <button
      type="button" className="form-row-icon-btn" aria-label={`Opciones de ${routine.name}`} aria-haspopup="dialog"
      onClick={(e) => { anchor.current = e.currentTarget; setMenuId(routine.id); }}
    ><Ellipsis size={19} aria-hidden="true" /></button>
  );
  const about = (routine: Routine) => {
    const { name, days } = splitParts(routine.split);
    return [name.startsWith(routine.name) ? days : SPLIT_LABELS[routine.split], routine.status === 'paused' && 'pausada', routine.deload && 'semana de descarga'].filter(Boolean).join(', ');
  };
  const savedRow = (routine: Routine) => (
    <div key={routine.id} className="form-row">
      <span className="form-row-text"><span className="form-row-title">{routine.name}</span><span className="form-row-sub">{about(routine)}</span></span>
      {routine.status !== 'archived' && <button type="button" className="form-chip" onClick={() => store().setRoutineStatus(routine.id, 'active')}>Activar</button>}
      {moreButton(routine)}
    </div>
  );

  return (
    <ServicePage
      title="Entrenamiento" icon={Dumbbell} tint="#ff6b35" onBack={onBack}
      controls={(
        <AppleSegmentedControl<'routines' | 'evolution'>
          ariaLabel="Entrenamiento" value={viewMode} onChange={setViewMode}
          options={[
            { value: 'routines', label: 'Rutinas', icon: <Dumbbell size={15} aria-hidden="true" /> },
            { value: 'evolution', label: 'Peso y medidas', icon: <Scale size={15} aria-hidden="true" /> },
          ]}
        />
      )}
    >
      {viewMode === 'evolution' ? <BodyEvolution /> : (
        <>
          {activeSession && resumable && (
            <section className="form-group" aria-label="Entrenamiento sin terminar">
              <div className="form-row">
                <span className="form-row-text"><span className="form-row-title">{activeSession.day.name}, a medias</span><span className="form-row-sub">{plural(activeSession.sets.length, 'serie hecha', 'series hechas')}</span></span>
                <button type="button" className="form-chip" onClick={() => store().setActiveSession(null)}>Descartar</button>
                <button type="button" className="play-btn is-next" onClick={() => setRunning({ routine: resumable, day: activeSession.day, resume: true })}>Continuar</button>
              </div>
            </section>
          )}

          <InsightCard scope={['training']} />

          {active && (
            <section aria-label="Rutina en curso">
              <div className="form-group">
                <div className="form-row routine-top">
                  <span className="form-row-text"><strong>{active.name}</strong><span className="form-row-sub">{about(active)}</span></span>
                  {moreButton(active)}
                </div>
                {active.days.map((day, i) => {
                  const isNext = i === active.nextDayIndex;
                  return (
                    <div key={day.id} className="form-row">
                      <span className="form-row-text"><span className="form-row-title">{day.name}</span><span className="form-row-sub">{plural(day.exercises.length, 'ejercicio')}{isNext ? ' · te toca' : ''}</span></span>
                      <button type="button" className={`play-btn${isNext ? ' is-next' : ''}`} disabled={!day.exercises.length} aria-label={`Empezar ${day.name}`} onClick={() => setRunning({ routine: active, day })}>
                        <Play size={14} fill="currentColor" aria-hidden="true" />{isNext && 'Empezar'}
                      </button>
                    </div>
                  );
                })}
              </div>
            </section>
          )}

          <FormGroup title={active ? 'Otras rutinas' : undefined} note={active ? undefined : 'Parte de un esquema ya hecho o monta la tuya. Aquí verás qué día te toca y cuánto llevas.'}>
            {saved.map(savedRow)}
            <button type="button" className="form-row is-action" onClick={() => setCreating(true)}>
              <span className="form-row-icon"><Plus size={20} /></span><span className="form-row-text">Nueva rutina</span>
            </button>
          </FormGroup>

          {volume.length > 0 && (
            <FormGroup title="Series esta semana">
              {volume.map(([muscle, sets]) => (
                <div key={muscle} className="form-row bar-row">
                  <span className="form-row-text"><span className="form-row-title">{MUSCLE_LABELS[muscle as keyof typeof MUSCLE_LABELS]}</span><Meter share={sets / volume[0][1]} /></span>
                  <span className="form-row-value">{sets.toLocaleString('es-ES', { maximumFractionDigits: 1 })}</span>
                </div>
              ))}
            </FormGroup>
          )}

          {recent.length > 0 && (
            <FormGroup title="Últimas sesiones">
              {recent.map((s) => (
                <div key={s.id} className="form-row">
                  <span className="form-row-text">
                    <span className="form-row-title">{s.dayName}</span>
                    <span className="form-row-sub">{[fmtDate(s.endedAt), fmtDuration(s.durationSec), s.prs.length && plural(s.prs.length, 'récord')].filter(Boolean).join(' · ')}</span>
                  </span>
                  <span className="form-row-value">{s.tonnageKg.toLocaleString('es-ES')} kg</span>
                </div>
              ))}
            </FormGroup>
          )}

          {archived.length > 0 && (
            <FormGroup>
              <LinkRow icon={<Archive />} title="Archivadas" value={archived.length} open={showArchived} onClick={() => setShowArchived((open) => !open)} />
              {showArchived && archived.map(savedRow)}
            </FormGroup>
          )}
        </>
      )}

      <MenuSurface open={Boolean(inMenu)} onClose={() => setMenuId(null)} asSheet={phone} anchorRef={anchor} label={`Opciones de «${inMenu?.name ?? ''}»`} title={inMenu?.name}>
        {inMenu && (
          <>
            <MenuItem icon={Pencil} onClick={pick(() => setEditing(inMenu))}>Editar</MenuItem>
            <MenuItem icon={TextCursorInput} onClick={pick(() => setRenaming({ id: inMenu.id, name: inMenu.name }))}>Cambiar nombre</MenuItem>
            <MenuItem icon={Copy} onClick={pick(() => store().duplicateRoutine(inMenu.id))}>Duplicar</MenuItem>
            {inMenu.status === 'active' && (
              <>
                <MenuItem icon={Feather} onClick={pick(() => store().updateRoutine(inMenu.id, { deload: !inMenu.deload }))}>{inMenu.deload ? 'Terminar la semana de descarga' : 'Semana de descarga'}</MenuItem>
                <MenuItem icon={Pause} onClick={pick(() => store().setRoutineStatus(inMenu.id, 'paused'))}>Pausar</MenuItem>
              </>
            )}
            {inMenu.status === 'archived'
              ? <MenuItem icon={ArchiveRestore} onClick={pick(() => store().setRoutineStatus(inMenu.id, 'saved'))}>Recuperar</MenuItem>
              : <MenuItem icon={Archive} onClick={pick(() => store().setRoutineStatus(inMenu.id, 'archived'))}>Archivar</MenuItem>}
            <MenuDivider />
            <MenuItem icon={Trash2} danger onClick={pick(() => { void remove(inMenu); })}>Eliminar</MenuItem>
          </>
        )}
      </MenuSurface>

      <AnimatePresence>
        {editing && <RoutineEditor key="editor" routine={editing} onClose={() => setEditing(null)} onSave={(r) => { store().updateRoutine(r.id, r); setEditing(null); }} />}
        {creating && (
          <FormSheet key="nueva" title="Nueva rutina" onClose={() => setCreating(false)}>
            <FormGroup note="Luego puedes cambiar los días y los ejercicios.">
              {SPLITS.map((split) => { const { name, days } = splitParts(split); return <LinkRow key={split} title={name} value={days} onClick={() => create(split)} />; })}
            </FormGroup>
          </FormSheet>
        )}
        {renaming && (
          <FormSheet key="nombre" title="Cambiar nombre" onClose={() => setRenaming(null)} onConfirm={rename} confirmLabel="Guardar" confirmDisabled={!renaming.name.trim()}>
            <FormGroup>
              <input
                className="form-input" autoFocus value={renaming.name} maxLength={60} aria-label="Nombre de la rutina"
                onChange={(e) => setRenaming({ ...renaming, name: e.target.value })} onKeyDown={(e) => { if (e.key === 'Enter') rename(); }}
              />
            </FormGroup>
          </FormSheet>
        )}
      </AnimatePresence>
      {running && <TrainingSession routine={running.routine} day={running.day} resume={running.resume ? activeSession : null} onClose={() => setRunning(null)} />}
    </ServicePage>
  );
}
