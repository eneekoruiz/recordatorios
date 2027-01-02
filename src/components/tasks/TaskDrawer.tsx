import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence } from 'framer-motion';
import { Clock, Flag, Hourglass, Image as ImageIcon, Link2, ListChecks, Lock, Mic, MicOff, Hash, SignalHigh, Timer, Users, WashingMachine, X } from 'lucide-react';
import { SoundService } from '../../services/SoundService';
import { HapticService } from '../../services/HapticService';
import { useAppStore } from '../../store/useAppStore';
import { focusOnMount } from '../../utils/focusOnMount';
import { collectTags, parseTags } from '../../utils/listOptions';
import { doesListSupportDuration, getListType, isGymList, isLifeLibraryList, isShoppingList } from '../../utils/specialLists';
import { blankForm, formFromTask, taskFromForm, withTitle, type Priority, type TaskForm } from '../../utils/taskForm';
import { detectTaskSmartSuggestion } from '../../utils/taskSmartSuggestions';
import { showUndoToast } from '../../utils/undoToast';
import { notify } from '../ui/confirmDialog';
import { DurationRow } from '../ui/DurationRow';
import { ChipsRow, FormGroup, LinkRow, NumberRow, RowLabel, StepperRow, SwitchRow, TextRow } from '../ui/FormRows';
import { FormSheet } from '../ui/FormSheet';
import { TaskPicker } from '../ui/TaskPicker';
import { TokenRow } from '../ui/TokenRow';
import { ExpiryGroup } from './editor/ExpiryGroup';
import { GymGroup } from './editor/GymGroup';
import { LibraryGroup } from './editor/LibraryGroup';
import { ListRowField } from './editor/ListRowField';
import { PlaceRows } from './editor/PlaceRows';
import { WhenGroup } from './editor/WhenGroup';

interface TaskDrawerProps {
  isOpen: boolean;
  onClose: () => void;
  defaultCategoryId?: string;
  defaultSectionId?: string;
  taskId?: string;
  /** Campo que se quiere tocar: la hoja se abre en su fila. */
  initialFocus?: string;
  /** Texto ya escrito en la barra de añadir al abrir el editor completo. */
  initialTitle?: string;
}

export function TaskDrawer({ isOpen, ...props }: TaskDrawerProps) {
  const loaded = useAppStore((state) => !props.taskId || Boolean(state.tasks[props.taskId]));
  // Se vuelve a cargar solo si cambia qué se edita: una sincronización a mitad no borra lo escrito.
  const key = [props.taskId ?? 'nuevo', loaded, props.defaultCategoryId, props.defaultSectionId, props.initialFocus, props.initialTitle].join('|');
  return <AnimatePresence>{isOpen && <Editor key={key} {...props} />}</AnimatePresence>;
}

const PRIORITIES = [{ value: 'low', label: 'Baja' }, { value: 'medium', label: 'Media' }, { value: 'high', label: 'Alta' }] as const;
/** Cómo se guarda y cómo se enseña: los datos antiguos llevan un emoji delante. */
const MOODS = ['✨ Especial', '🏔️ Aventura', '🎉 Celebración', '💼 Logro', '🍕 Relax', '💪 Deporte', '❤️ Familia'].map((value) => ({ value, label: value.replace(/^\S+\s/, '') }));
const parsePeople = (text: string) => text.split(/,| y /).map((name) => name.trim().replace(/^@/, '')).filter(Boolean);

function useDictation(onText: (text: string) => void) {
  const [listening, setListening] = useState(false);
  const start = () => {
    const speech = window as unknown as Record<string, (new () => { lang: string; onstart: () => void; onresult: (e: { results: { transcript: string }[][] }) => void; onerror: () => void; onend: () => void; start: () => void }) | undefined>;
    const Recognition = speech.SpeechRecognition ?? speech.webkitSpeechRecognition;
    if (!Recognition) { notify('Este navegador no deja dictar'); return; }
    if (listening) return;
    const recognition = new Recognition();
    recognition.lang = 'es-ES';
    recognition.onstart = () => setListening(true);
    recognition.onresult = (e) => onText(e.results[0][0].transcript);
    recognition.onerror = () => setListening(false);
    recognition.onend = () => setListening(false);
    recognition.start();
  };
  return { listening, start };
}

function Editor({ onClose, defaultCategoryId, defaultSectionId, taskId, initialFocus, initialTitle }: Omit<TaskDrawerProps, 'isOpen'>) {
  const task = useAppStore((state) => (taskId ? state.tasks[taskId] : undefined));
  const tasks = useAppStore((state) => state.tasks);
  const lists = useAppStore((state) => state.lists);
  const [form, setForm] = useState<TaskForm>(() => {
    if (task) return formFromTask(task);
    const blank = blankForm({ listId: defaultCategoryId, sectionId: defaultSectionId, focus: initialFocus });
    return initialTitle ? withTitle(blank, initialTitle) : blank;
  });
  const set = (patch: Partial<TaskForm>) => setForm((current) => ({ ...current, ...patch }));
  const setTitle = (title: string) => setForm((current) => withTitle(current, title));
  const { listening, start } = useDictation((text) => setTitle(form.title ? `${form.title} ${text}` : text));
  const [dismissed, setDismissed] = useState(false);
  const [picking, setPicking] = useState(false);
  const titleRef = useRef<HTMLTextAreaElement | null>(null);
  const blockersRef = useRef<HTMLButtonElement>(null);
  const body = useRef<HTMLDivElement>(null);

  useLayoutEffect(() => {
    const field = titleRef.current;
    if (!field) return;
    field.style.height = 'auto';
    field.style.height = `${field.scrollHeight}px`;
  }, [form.title]);

  // Qué filas tienen sentido en esta lista; las demás esperan en «Más».
  const list = lists.find((l) => l.id === form.categoryId);
  const listType = getListType(list, form.categoryId);
  const gym = isGymList(form.categoryId, list);
  const timed = doesListSupportDuration(listType);
  const diary = form.categoryId === 'que_he_hecho' || form.type === 'log';
  const buys = isShoppingList(form.categoryId) || listType === 'shopping' || listType === 'caducidades' || Boolean(list?.isFinancial);
  const social = !['routines', 'caducidades', 'shopping', 'gym'].includes(listType);
  const [more, setMore] = useState(() => Boolean(form.url || form.image || form.blockedBy.length || form.locationName || form.location || (!buys && form.price) || (!social && form.people.length)) || ['location', 'price', 'people'].includes(initialFocus ?? ''));

  // Abre en la fila pedida, ya colocada: sin deslizamientos después de la animación.
  useEffect(() => {
    if (!initialFocus) return;
    const row = body.current?.querySelector<HTMLElement>(`#campo-${initialFocus}`);
    if (!row) return;
    row.scrollIntoView({ block: 'center' });
    row.dataset.found = '';
    const field = row.matches('input') ? row : row.querySelector<HTMLElement>('input:not([type="checkbox"])');
    const timer = window.setTimeout(() => field?.focus({ preventScroll: true }), 320);
    return () => window.clearTimeout(timer);
  }, [initialFocus]);

  const suggestion = useMemo(() => (dismissed ? null : detectTaskSmartSuggestion({
    title: form.title, targetCount: form.targetCount, cycle_id: form.cycleId, duration: form.duration, price: form.price, people: form.people, locationName: form.locationName,
  })), [dismissed, form]);
  const accept = () => {
    if (!suggestion) return;
    const { cycle_id, duration, targetCount, price, people, locationName } = suggestion.patch;
    set({
      title: suggestion.cleanTitle,
      ...(cycle_id && { cycleId: cycle_id }), ...(duration && { duration }), ...(targetCount && { targetCount }), ...(price && { price }), ...(people && { people }), ...(locationName && { locationName }),
    });
    SoundService.playPop();
    HapticService.impact('medium');
  };

  const remove = () => {
    if (!task) return;
    useAppStore.getState().deleteTask(task.id);
    showUndoToast(`«${task.title}» eliminado`, () => useAppStore.getState().restoreTask(task.id));
    onClose();
  };
  const save = () => {
    const store = useAppStore.getState();
    const data = taskFromForm(form, task);
    if (task) {
      store.updateTask(task.id, data);
      if (form.duration && form.duration !== task.duration) store.setLearnedDuration(task.id, form.duration);
    } else store.addTask(data as Parameters<typeof store.addTask>[0], { allowDuplicate: true });
    onClose();
  };

  const knownTags = useMemo(() => collectTags(tasks).map((t) => t.tag), [tasks]);
  const knownPeople = useMemo(() => {
    const seen = new Map<string, number>();
    Object.values(tasks).forEach((t) => { if (!t.deleted_at) t.people?.forEach((p) => seen.set(p, (seen.get(p) ?? 0) + 1)); });
    return [...seen].sort((a, b) => b[1] - a[1]).map(([name]) => name);
  }, [tasks]);
  const open = useMemo(() => Object.values(tasks).filter((t) => t.status === 'pending' && !t.deleted_at && t.id !== taskId && !form.blockedBy.includes(t.id)), [tasks, taskId, form.blockedBy]);
  const usual = task?.suggestedDuration;

  const priceRows = (
    <>
      <NumberRow id="campo-price" title="Precio" value={form.price} unit="€" placeholder="0,00" onChange={(price) => set({ price })} />
      <StepperRow title="Cantidad" value={form.quantity} min={1} max={999} onChange={(quantity) => set({ quantity })} />
      <TextRow title="Marca" value={form.brand} placeholder="Cualquiera" onChange={(brand) => set({ brand })} />
    </>
  );
  const peopleRow = (
    <TokenRow id="campo-people" icon={<Users />} iconColor="var(--purple)" title="Con quién" tokens={form.people} onChange={(people) => set({ people })} known={knownPeople} parse={parsePeople} label="Añadir persona" placeholder="Nombre" />
  );

  return (
    <FormSheet
      title={task ? 'Detalles' : 'Nuevo recordatorio'} onClose={onClose} className="task-editor"
      onConfirm={save} confirmLabel={task ? 'Listo' : 'Añadir'} confirmDisabled={!form.title.trim()}
    >
      <div ref={body} className="task-editor-body">
        <FormGroup className="task-editor-text">
          <div className="task-editor-title">
            <textarea
              ref={(node) => { titleRef.current = node; if (!task) focusOnMount(node); }}
              rows={1} value={form.title} placeholder="Pastillas mañana a las 9" aria-label="Título del recordatorio" enterKeyHint="done"
              onChange={(e) => { setDismissed(false); setTitle(e.target.value.replace(/\n/g, ' ')); }}
              onKeyDown={(e) => { if (e.key === 'Enter' && !e.nativeEvent.isComposing) { e.preventDefault(); if (form.title.trim()) save(); } }}
            />
            <button type="button" aria-label={listening ? 'Escuchando' : 'Dictar'} aria-pressed={listening} onClick={start}>{listening ? <MicOff size={20} /> : <Mic size={20} />}</button>
          </div>
          <textarea className="form-input" rows={2} value={form.notes} placeholder="Notas" aria-label="Notas" onChange={(e) => set({ notes: e.target.value })} />
        </FormGroup>

        {suggestion && (
          <div className="form-hint">
            <p>{suggestion.prompt}</p>
            <button type="button" onClick={accept}>{suggestion.actionLabel}</button>
            <button type="button" className="is-close" aria-label="No, gracias" onClick={() => setDismissed(true)}><X size={16} /></button>
          </div>
        )}

        <FormGroup>
          <ListRowField form={form} set={set} />
          {diary && <ChipsRow title="Es algo" options={[{ value: 'log', label: 'Que ya hice' }, { value: 'task', label: 'Por hacer' }]} value={form.type} onChange={(type) => set({ type: type ?? form.type })} />}
        </FormGroup>

        {gym && <GymGroup form={form} set={set} logs={form.weightLogs ?? task?.weightLogs ?? []} />}
        {(listType === 'library' || isLifeLibraryList(form.categoryId) || form.mediaType || form.mediaStatus) && <LibraryGroup form={form} set={set} />}
        {(listType === 'caducidades' || form.expirationType) && <ExpiryGroup form={form} set={set} />}
        {buys && <FormGroup title="Compra">{priceRows}</FormGroup>}

        <WhenGroup form={form} set={set} postponed={task?.postponeCount} />
        <ChipsRow title="Patrón especial" value={form.recurrencePattern ? JSON.stringify(form.recurrencePattern) : ''} onChange={(v?:string)=>set({recurrencePattern: v?JSON.parse(v):undefined})} options={[{value:'',label:'Normal'},{value:JSON.stringify({type:'weekdays',days:[1,3,5]}),label:'Lun-mié-vie'},{value:JSON.stringify({type:'interval',days:14}),label:'Cada 2 sem.'},{value:JSON.stringify({type:'interval',days:21}),label:'Cada 3 sem.'},{value:JSON.stringify({type:'seasonal',summerDays:14,winterDays:21}),label:'Estacional plantas'}]} />

        <FormGroup title="Detalles">
          <ChipsRow id="campo-priority" icon={<SignalHigh />} iconColor="var(--red)" title="Prioridad" inline options={PRIORITIES} value={form.priority === 'none' ? undefined : form.priority} onChange={(priority) => set({ priority: (priority ?? 'none') as Priority })} />
          <SwitchRow icon={<Flag />} iconColor="var(--orange)" title="Con marca" checked={form.flagged} onChange={(flagged) => set({ flagged })} />
          <TokenRow id="campo-tags" icon={<Hash />} title="Etiquetas" tokens={form.tags} onChange={(tags) => set({ tags })} known={knownTags} parse={parseTags} prefix="#" splitOnSpace label="Añadir etiqueta" placeholder="casa, trabajo…" testId="drawer-tags" />
          {!gym && (
            <DurationRow
              id="campo-duration" icon={<Timer />} iconColor="var(--indigo)" title="Duración" value={form.duration} onChange={(duration) => set({ duration })}
              sub={usual && usual !== form.duration ? `Sueles tardar ${usual} min` : undefined}
              empty={timed ? 'Automática' : 'Sin poner'} presets={[5, 10, 15, 30, 45, 60]} extra={timed ? { value: 0, label: 'No cuenta' } : undefined} startOpen={initialFocus === 'duration'}
            />
          )}
          {!gym && (timed || form.isParallel) && (
            <SwitchRow
              icon={<WashingMachine />} iconColor="var(--amber-ink)" title="Se hace sola" sub="La lavadora, una mascarilla: mientras tanto sigues con otra cosa"
              checked={form.isParallel} onChange={(isParallel) => set({ isParallel, parallelDuration: isParallel ? form.parallelDuration ?? 30 : form.parallelDuration })}
            />
          )}
          {!gym && form.isParallel && <DurationRow icon={<Hourglass />} iconColor="var(--amber-ink)" title="Tiempo de espera" value={form.parallelDuration} empty="Sin poner" presets={[10, 20, 30, 45, 60, 90, 120]} onChange={(parallelDuration) => set({ parallelDuration })} />}
          {!gym && (
            <StepperRow
              icon={<ListChecks />} iconColor="var(--green)" title="Cuántas veces" value={form.targetCount ?? 1} min={1} max={100}
              sub={form.targetCount && form.targetCount > 1 ? 'Se completa al llegar' : undefined} onChange={(n) => set({ targetCount: n > 1 ? n : undefined })}
            />
          )}
          {!gym && Boolean(form.targetCount && form.targetCount > 1 && form.restDuration) && <DurationRow icon={<Clock />} title="Descanso entre una y otra" value={(form.restDuration ?? 90) / 60} empty="90 s" presets={[1, 1.5, 2, 3]} onChange={(m) => set({ restDuration: m ? Math.round(m * 60) : undefined })} />}
          {social && peopleRow}
          {(diary || form.vibe) && <ChipsRow title="Cómo fue" options={MOODS} value={form.vibe} onChange={(vibe) => set({ vibe })} />}
        </FormGroup>

        {!more && <button type="button" className="form-more" onClick={() => setMore(true)}>Lugar, enlace y más</button>}
        {more && (
          <FormGroup title="Más">
            <PlaceRows form={form} set={set} />
            <TextRow icon={<Link2 />} title="Enlace" type="url" inputMode="url" value={form.url} placeholder="https://" onChange={(url) => set({ url })} />
            <TextRow icon={<ImageIcon />} title="Imagen" type="url" inputMode="url" value={form.image} placeholder="https://" onChange={(image) => set({ image })} />
            {/^https?:\/\/\S+\.\S+/.test(form.image) && <img className="task-editor-image" src={form.image} alt="" onError={(e) => { e.currentTarget.hidden = true; }} onLoad={(e) => { e.currentTarget.hidden = false; }} />}
            <button ref={blockersRef} type="button" className="form-row" onClick={() => setPicking(true)}>
              <RowLabel icon={<Lock />} title="Antes hay que…" sub={form.blockedBy.length ? undefined : 'Bloqueado hasta terminar otro'} />
              <span className="form-row-value">Elegir</span>
            </button>
            {form.blockedBy.length > 0 && (
              <div className="form-row is-stack is-detail">
                <div className="form-chips">
                  {form.blockedBy.map((id) => (
                    <button key={id} type="button" className="form-chip is-token" aria-label={`Quitar «${tasks[id]?.title ?? 'recordatorio'}»`} onClick={() => set({ blockedBy: form.blockedBy.filter((b) => b !== id) })}>{tasks[id]?.title ?? 'Recordatorio borrado'}<X size={13} strokeWidth={2.6} aria-hidden="true" /></button>
                  ))}
                </div>
              </div>
            )}
            {!buys && priceRows}
            {!social && peopleRow}
          </FormGroup>
        )}

        {task && <FormGroup><LinkRow title="Eliminar recordatorio" danger onClick={remove} /></FormGroup>}
      </div>
      <TaskPicker open={picking} onClose={() => setPicking(false)} tasks={open} anchorRef={blockersRef} title="Antes hay que…" onPick={(id) => { set({ blockedBy: [...form.blockedBy, id] }); setPicking(false); }} />
    </FormSheet>
  );
}
