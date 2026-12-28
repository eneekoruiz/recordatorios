import { useState, useRef, useEffect, useLayoutEffect } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { Sparkles, SlidersHorizontal, ArrowUp, Calendar, Clock, Flag, Hash, List as ListIcon, Repeat, Users, Coins, Loader2, X } from 'lucide-react';
import { useAppStore } from '../../store/useAppStore';
import { parseNaturalLanguage } from '../../utils/nlp';
import { SoundService } from '../../services/SoundService';
import { extractPeopleFromText, getAnticipationAlerts } from '../../services/TaskService';
import { isCaducidadesList } from '../../utils/specialLists';
import { formatEuro } from '../../utils/format';
import { useCalendarStore } from '../../store/useCalendarStore';
import { parseDayKey } from '../../utils/calendar';
import { withTime } from '../../utils/dueTime';
import { AIService, type ProposedBatch } from '../../services/AIService';
import { smartViewDefaults, withoutTags } from '../../utils/listOptions';
import { HapticService } from '../../services/HapticService';
import type { TaskItem, CustomList } from '../../models/Task';
import { buildTasksFromBatch, canAutoApply, isConversationalRequest, plainReply, summarizeCreated } from '../../utils/aiQuickAdd';
import { readFrequency, stripAddRequest } from '../../utils/aiIntent';
import { sendToAssistant, type AssistantRequest } from '../../utils/aiAssistantInbox';

interface QuickAddBarProps {
  currentView: string;
  /** Abre el editor completo; recibe lo ya escrito para no perderlo. */
  onExpandDrawer: (initialTitle?: string) => void;
}

const PRIORITY_LABELS: Record<string, string> = { high: 'alta', medium: 'media', low: 'baja' };

const shortDate = (date: Date) => date.toLocaleDateString('es-ES', { weekday: 'short', day: 'numeric', month: 'short' });

/**
 * La barra de abajo, la misma en toda la app. Se escribe o se dicta como a una persona: un recordatorio se
 * apunta al momento (con «Deshacer») y una pregunta sigue en el chat.
 */
export function QuickAddBar({ currentView: view, onExpandDrawer }: QuickAddBarProps) {
  const [text, setText] = useState('');
  // La barra es la conversación con la IA: mientras piensa, y lo que responde después.
  const [isThinking, setIsThinking] = useState(false);
  const [aiReply, setAiReply] = useState<{ text: string; detail?: string; createdIds: string[]; request?: AssistantRequest } | null>(null);
  const replyTimerRef = useRef<number | null>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const addTasksBatch = useAppStore(state => state.addTasksBatch);
  const deleteTask = useAppStore(state => state.deleteTask);
  const lists = useAppStore(state => state.lists);
  const cycles = useAppStore(state => state.cycles);
  const listSections = useAppStore(state => state.listSections);
  // Una etiqueta o una lista inteligente no guarda nada: lo escrito va a su lista real con lo que haga falta para verse aquí.
  const smartView = smartViewDefaults(view, lists);
  const currentView = smartView ? 'smart_custom' : view;
  const calendarDay = useCalendarStore(state => state.selectedDay);
  // En el calendario, lo que se escribe va al día elegido (salvo que diga otra fecha).
  const calendarDate = currentView === 'smart_calendar' ? (calendarDay ? parseDayKey(calendarDay) : new Date()) : null;

  const nlp = parseNaturalLanguage(text);
  // «@Compras» es una lista, no una persona: evitamos mostrarlo dos veces.
  const matchedList = nlp.suggestedCategory
    ? lists.find((l) => (l.name || '').toLowerCase() === (nlp.suggestedCategory || '').toLowerCase())
    : undefined;
  const extractedPeople = extractPeopleFromText(text).filter(
    (person) => (person || '').toLowerCase() !== (nlp.suggestedCategory || '').toLowerCase()
  );

  // El intérprete propio de la barra: «!alta», «@Compras», precios, caducidades, horas…
  // Sin un modelo de lenguaje configurado es más fiable que el extractor local para un solo
  // recordatorio, así que se usa para eso; la IA entra con varios a la vez o con preguntas.
  const buildLocalTask = (): Partial<TaskItem> | null => {
    const hasExplicitCycleTag = text.includes('#') || /^\[[dsmadSMA]\]/i.test(text.trim());
    const cleanTitle = hasExplicitCycleTag || !nlp.suggestedCycleId ? (nlp.cleanTitle || text.trim()) : text.trim();
    if (!cleanTitle) return null;

    // Determinar categoría / lista por defecto
    let targetCategory = 'inbox';
    if (currentView.startsWith('list_')) {
      targetCategory = currentView.replace('list_', '');
    } else if (nlp.suggestedCategory) {
      // Buscar si coincide con alguna lista existente
      const matchingList = lists.find(l => (l.name || '').toLowerCase() === (nlp.suggestedCategory || '').toLowerCase());
      if (matchingList) {
        targetCategory = matchingList.id;
      }
    }

    // Auto-detección para Caducidades y Suscripciones
    let expirationType: 'card' | 'subscription' | 'other' | undefined = undefined;
    let targetSectionId: string | undefined = undefined;

    const isCad = isCaducidadesList(targetCategory) || /caduca|tarjeta|suscrip|renovaci/i.test(text);
    if (isCad) {
      if (!isCaducidadesList(targetCategory)) {
        targetCategory = 'caducidades';
      }
      const isSub = /suscrip|netflix|spotify|gimnasio|cloud|hosting|mensualidad|seguro|alquiler|cuota|disney|prime|apple|hbo|youtube/i.test(text);
      expirationType = isSub ? 'subscription' : 'card';
      
      const matchingSec = listSections.find(s => 
        s.listId === targetCategory && 
        (isSub ? /suscrip|recurrente/i.test(s.name) : /tarjeta|doc|banco/i.test(s.name))
      );
      targetSectionId = matchingSec?.id || (isSub 
        ? (targetCategory === 'caducidades' ? 'sec_suscripciones' : `sec_suscripciones_${targetCategory}`)
        : (targetCategory === 'caducidades' ? 'sec_tarjetas' : `sec_tarjetas_${targetCategory}`)
      );
    }

    // Si tiene menciones de personas y estamos en que_he_hecho o no hay categoría fija
    const people = extractedPeople;
    if (targetCategory === 'inbox' && people.length > 0 && currentView === 'list_que_he_hecho') {
      targetCategory = 'que_he_hecho';
    }

    // Determinar ciclo por defecto
    let targetCycleId: string | undefined = undefined;
    if (currentView.startsWith('cycle_')) {
      targetCycleId = currentView;
    } else if (hasExplicitCycleTag && nlp.suggestedCycleId) {
      targetCycleId = nlp.suggestedCycleId;
    }

    // Determinar dueDate: manda la fecha escrita («mañana», «el viernes»…); si no hay,
    // la de la vista (Hoy, o el día elegido en el calendario, a mediodía).
    let targetDueDate: string | undefined = undefined;
    if (nlp.suggestedDueDate) {
      targetDueDate = nlp.suggestedDueDate.toISOString();
    } else if (currentView === 'smart_today') {
      targetDueDate = withTime(new Date()).toISOString();
    } else if (currentView === 'smart_calendar') {
      const day = calendarDay ? parseDayKey(calendarDay) : new Date();
      targetDueDate = withTime(day).toISOString();
    }

    // Alertas por hora
    let alerts: import('../../models/Task').AlertDef[] = nlp.times.map(t => ({
      id: `alert_${Date.now()}_${t}`,
      type: 'at_time' as const,
      time: t
    }));

    // Alertas preventivas automáticas para tarjetas y suscripciones
    if (expirationType && targetDueDate) {
      const autoAlerts = getAnticipationAlerts(expirationType).map(a => ({
        ...a,
        id: `alert_auto_${Date.now()}_${a.offsetMinutes}`
      }));
      alerts = [...alerts, ...autoAlerts];
    }

    return {
      id: crypto.randomUUID(),
      title: cleanTitle,
      categoryId: targetCategory,
      sectionId: targetSectionId,
      cycle_id: targetCycleId,
      dueDate: targetDueDate,
      priority: nlp.suggestedPriority || 'none',
      price: nlp.suggestedPrice !== undefined && nlp.suggestedPrice > 0 ? nlp.suggestedPrice : undefined,
      alerts: alerts.length > 0 ? alerts : undefined,
      people: people.length > 0 ? people : undefined,
      expirationType,
      status: 'pending',
      created_at: new Date().toISOString()
    };
  };

  useEffect(() => () => {
    if (replyTimerRef.current) window.clearTimeout(replyTimerRef.current);
  }, []);

  const showReply = (reply: { text: string; detail?: string; createdIds: string[]; request?: AssistantRequest }, ms = 8000) => {
    if (replyTimerRef.current) window.clearTimeout(replyTimerRef.current);
    setAiReply(reply);
    replyTimerRef.current = window.setTimeout(() => setAiReply(null), ms);
  };

  // Valores de la vista para lo que la IA no diga: la lista abierta, el día de Hoy o del
  // calendario y la frecuencia de la vista de frecuencia.
  const viewDefaults = () => {
    const defaultListId = currentView.startsWith('list_') ? currentView.replace('list_', '') : undefined;
    let defaultDueDate: string | undefined;
    if (currentView === 'smart_today') defaultDueDate = withTime(new Date()).toISOString();
    else if (currentView === 'smart_calendar') {
      const day = calendarDay ? parseDayKey(calendarDay) : new Date();
      defaultDueDate = withTime(day).toISOString();
    }
    const defaultCycleId = currentView.startsWith('cycle_') ? currentView : undefined;
    return { defaultListId, defaultDueDate, defaultCycleId };
  };

  const handleSubmit = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    if (isThinking) return;
    const raw = text.trim();
    if (!raw) {
      onExpandDrawer();
      return;
    }
    setAiReply(null);

    // Una pregunta no es un recordatorio: se continúa en el chat de la IA.
    if (isConversationalRequest(raw)) {
      sendToAssistant({ text: raw });
      setText('');
      return;
    }

    const usesModel = AIService.hasLanguageModel();
    const localTask = buildLocalTask();
    let batch: ProposedBatch | null = null;
    setIsThinking(true);
    try {
      batch = await AIService.processPrompt(raw, lists, [], useAppStore.getState().tasks, undefined, listSections);
    } catch {
      batch = null; // sin IA disponible: se apunta con el intérprete de la barra
    } finally {
      setIsThinking(false);
    }

    // La IA necesita hablarlo (aclarar algo, cambiar o agrupar recordatorios que ya existen):
    // se abre el chat con su respuesta, sin volver a preguntar.
    if (batch && !canAutoApply(batch) && (usesModel || batch.tasks.length === 0 || Boolean(batch.taskUpdates?.length) || Boolean(batch.action) || Boolean(batch.review))) {
      sendToAssistant({ text: raw, batch });
      setText('');
      return;
    }

    const proposedCount = batch ? batch.tasks.filter(t => t.selected !== false).length : 0;
    let payload: Partial<TaskItem>[] = [];
    let createList: CustomList | undefined;
    if (!batch || (!usesModel && proposedCount <= 1)) {
      payload = localTask ? [localTask] : [];
      // El intérprete de la barra no quita «quiero añadir…» ni «una vez al mes o así»: si el título
      // los conserva, se usa la lectura del asistente (título limpio, frecuencia y lista adecuada).
      const proposal = batch?.tasks.find(t => t.selected !== false);
      if (localTask && proposal && proposedCount === 1) {
        const title = String(localTask.title || '');
        if (stripAddRequest(title) !== title || readFrequency(title)) {
          localTask.title = proposal.title;
          if (!localTask.cycle_id && proposal.cycle) localTask.cycle_id = proposal.cycle;
          if (!localTask.targetCount && proposal.targetCount) localTask.targetCount = proposal.targetCount;
        }
        if (localTask.categoryId === 'inbox' && !currentView.startsWith('list_') && proposal.listId && proposal.listId !== 'inbox' && lists.some(l => l.id === proposal.listId)) {
          localTask.categoryId = proposal.listId;
          localTask.sectionId = proposal.sectionId;
        }
      }
    } else {
      const built = buildTasksFromBatch(batch, lists, { ...viewDefaults(), fallbackListId: 'inbox', sourceText: raw });
      payload = built.tasks;
      createList = built.createList;
    }
    if (payload.length === 0) {
      onExpandDrawer(raw);
      setText('');
      return;
    }

    // Etiquetas escritas con # y, en una etiqueta o lista inteligente, lo que hace falta para verlo en ella.
    payload = payload.map(t => {
      const tags = Array.from(new Set([...(t.tags ?? []), ...(nlp.tags ?? []), ...(smartView?.tags ?? [])]));
      const given = Object.fromEntries(Object.entries(t).filter(([key, value]) => value !== undefined && !(key === 'priority' && value === 'none') && !(key === 'categoryId' && value === 'inbox')));
      return { categoryId: 'inbox', priority: 'none' as const, ...smartView, ...given, title: withoutTags(String(t.title ?? '')) || t.title, tags: tags.length ? tags : undefined };
    });

    const before = useAppStore.getState().tasks;
    addTasksBatch(payload, createList ? { createList } : undefined);
    const after = useAppStore.getState().tasks;
    const created = payload.filter(t => t.id && after[t.id] && !before[t.id]);

    SoundService.playPop();
    HapticService.selection();
    setText('');
    inputRef.current?.blur();

    const summary = summarizeCreated(created, useAppStore.getState().lists);
    const modelReply = usesModel && batch ? plainReply(batch.reply) : '';
    showReply({
      text: summary,
      detail: modelReply && modelReply !== summary ? modelReply : undefined,
      createdIds: created.map(t => t.id!).filter(Boolean),
      // «Abrir chat» continúa esta misma conversación (lo apuntado ya no se vuelve a proponer).
      request: { text: raw, batch: { ...(batch || { reply: '', tasks: [] }), tasks: [], reply: `${batch?.reply ? `${batch.reply}\n\n` : ''}✅ ${summary}` } },
    });
  };

  const undoLastReply = () => {
    if (!aiReply) return;
    aiReply.createdIds.forEach(id => deleteTask(id));
    HapticService.selection();
    showReply({ text: 'Deshecho.', createdIds: [] }, 2500);
  };

  // El campo crece con el texto, hasta cinco líneas.
  useLayoutEffect(() => {
    const field = inputRef.current;
    if (!field) return;
    field.style.height = 'auto';
    field.style.height = `${Math.min(field.scrollHeight, 132)}px`;
  }, [text]);

  // Una lista pegada: un recordatorio por línea, y se pueden deshacer juntos.
  const addLines = (lines: string[]) => {
    const categoryId = currentView.startsWith('list_') ? currentView.replace('list_', '') : 'inbox';
    const created = lines.map((line): Partial<TaskItem> => {
      const read = parseNaturalLanguage(line);
      return { id: crypto.randomUUID(), title: read.cleanTitle || line, categoryId, type: 'task', status: 'pending', priority: read.suggestedPriority || 'none', dueDate: read.suggestedDueDate?.toISOString(), ...smartView, created_at: new Date().toISOString() };
    });
    addTasksBatch(created);
    SoundService.playPop();
    showReply({ text: summarizeCreated(created, lists), createdIds: created.map((t) => t.id!) });
  };

  const openChat = () => {
    const draft = text.trim();
    HapticService.selection();
    sendToAssistant({ text: draft });
    if (draft) setText('');
  };

  const showCalendarDay = Boolean(calendarDate && text.trim() && !nlp.suggestedDueDate);
  const chips: { key: string; icon: typeof Calendar; label: string }[] = [];
  if (nlp.suggestedDueDate) chips.push({ key: 'date', icon: Calendar, label: shortDate(nlp.suggestedDueDate) });
  else if (showCalendarDay && calendarDate) chips.push({ key: 'date', icon: Calendar, label: shortDate(calendarDate) });
  nlp.times.forEach((time) => chips.push({ key: `time-${time}`, icon: Clock, label: time }));
  if (nlp.suggestedPriority) chips.push({ key: 'priority', icon: Flag, label: `Prioridad ${PRIORITY_LABELS[nlp.suggestedPriority] || nlp.suggestedPriority}` });
  if (nlp.suggestedCategory) chips.push({ key: 'list', icon: ListIcon, label: matchedList?.name || nlp.suggestedCategory });
  if (nlp.suggestedCycleId) chips.push({ key: 'cycle', icon: Repeat, label: 'Se repite' });
  nlp.tags?.forEach((tag) => chips.push({ key: `tag-${tag}`, icon: Hash, label: tag }));
  if (extractedPeople.length) chips.push({ key: 'people', icon: Users, label: extractedPeople.join(', ') });
  if (nlp.suggestedPrice) chips.push({ key: 'price', icon: Coins, label: formatEuro(nlp.suggestedPrice) });

  // El campo dice adónde va lo que se escriba.
  const placeholder = isThinking ? 'Pensando…'
    : view === 'smart_home' ? 'Apunta algo o pregunta'
    : view === 'smart_today' ? 'Añadir para hoy'
    : calendarDate ? `Añadir para el ${calendarDate.toLocaleDateString('es-ES', { weekday: 'long', day: 'numeric' }).replace(',', '')}`
    : view === 'list_inbox' ? 'Añadir a la bandeja'
    : view.startsWith('list_') ? `Añadir a ${lists.find((l) => l.id === view.slice(5))?.name ?? 'la lista'}`
    : view.startsWith('cycle_') ? `Añadir a ${cycles.find((c) => c.id === view)?.name ?? 'la frecuencia'}`
    : 'Nuevo recordatorio';
  const ready = Boolean(text.trim());

  return (
    <div className="ask">
      <AnimatePresence>
        {aiReply && (
          <motion.div
            key="reply" className="ask-reply" role="status" aria-live="polite"
            initial={{ opacity: 0, y: 10, scale: 0.98 }} animate={{ opacity: 1, y: 0, scale: 1 }} exit={{ opacity: 0, y: 6, scale: 0.98 }} transition={{ duration: 0.2, ease: [0.2, 0.8, 0.2, 1] }}
          >
            <div className="ask-reply-text">
              <p>{aiReply.text}</p>
              {aiReply.detail && <small>{aiReply.detail}</small>}
            </div>
            {aiReply.createdIds.length > 0 && <button type="button" onClick={undoLastReply}>Deshacer</button>}
            {aiReply.request && !aiReply.createdIds.length && <button type="button" onClick={() => { const request = aiReply.request!; setAiReply(null); sendToAssistant(request); }}>Abrir chat</button>}
            <button type="button" className="ask-reply-close" aria-label="Cerrar respuesta" onClick={() => setAiReply(null)}><X size={16} aria-hidden="true" /></button>
          </motion.div>
        )}
      </AnimatePresence>

      <form className="ask-bar" data-ready={ready || undefined} onSubmit={handleSubmit}>
        <AnimatePresence initial={false}>
          {chips.length > 0 && (
            <motion.div className="ask-chips" aria-label="Entendido" initial={{ opacity: 0, height: 0 }} animate={{ opacity: 1, height: 'auto' }} exit={{ opacity: 0, height: 0 }} transition={{ duration: 0.18 }}>
              {chips.map(({ key, icon: Icon, label }) => <span key={key}><Icon size={14} strokeWidth={2.2} aria-hidden="true" />{label}</span>)}
            </motion.div>
          )}
        </AnimatePresence>
        <button type="button" className="ask-spark" title="Abrir el chat (Ctrl+J)" aria-label="Abrir el chat de la IA" onClick={openChat}><Sparkles size={19} strokeWidth={2.1} /></button>
        <textarea
          ref={inputRef} rows={1} value={text} readOnly={isThinking} aria-busy={isThinking} placeholder={placeholder}
          aria-label="Nuevo recordatorio o mensaje para la IA" enterKeyHint="send" autoComplete="off"
          onChange={(e) => { setText(e.target.value); if (aiReply) setAiReply(null); }}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); void handleSubmit(); }
            if (e.key === 'Escape') e.currentTarget.blur();
          }}
          onPaste={(e) => {
            const lines = e.clipboardData.getData('text').split('\n').map((l) => l.trim()).filter(Boolean);
            if (lines.length < 2 || text.trim()) return;
            e.preventDefault();
            addLines(lines);
          }}
        />
        <button
          type="button" className="ask-more" title="Con todos los detalles" aria-label="Nuevo recordatorio con todos los detalles"
          onClick={() => { const draft = text.trim(); onExpandDrawer(draft || undefined); if (draft) setText(''); }}
        ><SlidersHorizontal size={19} strokeWidth={2.1} /></button>
        {(ready || isThinking) && (
          <button type="submit" className="ask-send" disabled={isThinking} title="Enviar (Intro)" aria-label={isThinking ? 'La IA está pensando' : 'Enviar'}>
            {isThinking ? <Loader2 size={19} strokeWidth={2.4} className="spin-anim" aria-hidden="true" /> : <ArrowUp size={20} strokeWidth={2.5} aria-hidden="true" />}
          </button>
        )}
      </form>
    </div>
  );
}
