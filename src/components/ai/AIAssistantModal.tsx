import { useState, useRef, useEffect, useEffectEvent, useLayoutEffect, type ReactNode } from 'react';
import { AnimatePresence } from 'framer-motion';
import { ArrowUp, CalendarRange, Check, FileText, ListTodo, Loader2, Luggage, Mic, Paperclip, ShoppingCart, SprayCan, Square, Sunrise, Volume2, X } from 'lucide-react';
import { AIService, type ProposedBatch, type AIConfig } from '../../services/AIService';
import { buildTasksFromBatch } from '../../utils/aiQuickAdd';
import { applyWorkoutToStore } from '../../utils/applyWorkoutToStore';
import { describeSets } from '../../utils/workoutLog';
import { takeAssistantRequest, type AssistantRequest } from '../../utils/aiAssistantInbox';
import { useAppStore } from '../../store/useAppStore';
import { SoundService } from '../../services/SoundService';
import { HapticService } from '../../services/HapticService';
import { joinNatural, plural } from '../../utils/format';
import { showUndoToast } from '../../utils/undoToast';
import { extractTextFromPdf } from '../../utils/pdfExtractor';
import { alertsAfter, rephraseChange } from '../../services/aiChanges';
import { readConfirmation } from '../../utils/aiIntent';
import { renderInlineMarkdown } from '../../utils/inlineMarkdown';
import { FormGroup, LinkRow, RowLabel, TextRow } from '../ui/FormRows';
import { FormSheet } from '../ui/FormSheet';
import './assistant.css';
import { ChangesProposal, GroupingProposal, NewTasksProposal, WorkoutProposal } from './AssistantProposals';

interface AIAssistantModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSelectView?: (view: string) => void;
}

interface ChatMessage {
  id: string;
  sender: 'user' | 'assistant';
  text: string;
  fileName?: string;
  batch?: ProposedBatch;
}

/** Por dónde empezar: lo que más se pregunta y lo que más tiempo ahorra. */
const STARTERS: { label: string; icon: ReactNode; color: string }[] = [
  { label: '¿Qué tengo hoy?', icon: <Sunrise />, color: 'var(--orange)' },
  { label: '¿Por cuál empiezo?', icon: <ListTodo />, color: 'var(--accent)' },
  { label: 'Planifica mi semana', icon: <CalendarRange />, color: 'var(--red)' },
  { label: 'Hazme la compra de siempre', icon: <ShoppingCart />, color: 'var(--green)' },
  { label: 'Ayúdame con la maleta', icon: <Luggage />, color: 'var(--indigo)' },
  { label: 'Ayúdame con la limpieza a fondo', icon: <SprayCan />, color: 'var(--purple)' },
];

const ENGINES: { value: AIConfig['provider']; title: string; sub: string }[] = [
  { value: 'auto', title: 'Este dispositivo', sub: 'Sin clave ni conexión. Nada sale de aquí.' },
  { value: 'gemini', title: 'Gemini', sub: 'Entiende mejor lo complicado. Con tu clave de Google.' },
  { value: 'openai', title: 'OpenAI', sub: 'Con tu clave de OpenAI.' },
];

let nextId = 0;
const message = (sender: ChatMessage['sender'], text: string, extra: Partial<ChatMessage> = {}): ChatMessage => ({ id: `msg_${nextId++}`, sender, text, ...extra });
/** La respuesta, con sus párrafos y sus listas: detrás de cada guion, el nombre y lo que lleva debajo. */
function Answer({ text }: { text: string }) {
  return text.trim().split(/\n{2,}/).map((block, i) => {
    const items = /^- /.test(block) ? block.split(/\n(?=- )/) : null;
    if (!items) {
      const [intro, ...rest] = block.split(/\n(?=- )/);
      return rest.length > 0 ? <div key={i}><p>{renderInlineMarkdown(intro)}</p><Answer text={rest.join('\n')} /></div> : <p key={i}>{renderInlineMarkdown(block)}</p>;
    }
    return (
      <ul key={i}>
        {items.map((item) => {
          const [name, ...detail] = item.replace(/^- /, '').split('\n');
          return <li key={item}>{renderInlineMarkdown(name)}{detail.length > 0 && <span>{renderInlineMarkdown(detail.join(' ').trim())}</span>}</li>;
        })}
      </ul>
    );
  });
}

/** ¿Propone algo que está esperando un sí o un no? */
const isWaiting = (batch?: ProposedBatch) => Boolean(batch && (batch.tasks?.length || batch.taskUpdates?.length || batch.workoutLog || batch.action || batch.keepsPending));

// El "reply" que se muestra en el chat suele ser una frase genérica ("He preparado 1
// recordatorio listo para importar"): lo que de verdad se propuso vive aparte, en
// "batch.tasks"/"batch.taskUpdates" (la tarjeta con título, fecha, precio...). Si solo se
// manda ese "reply" como historial, ni el extractor local ni un LLM real saben qué se
// propuso en el turno anterior, y una corrección ("¿y si mejor a las 11?") no tiene nada
// que corregir. Esto reconstruye un resumen con los detalles reales para el historial.
function summarizeBatchForHistory(batch?: ProposedBatch): string {
  if (!batch) return '';
  const lines: string[] = [];
  for (const t of batch.tasks || []) {
    const parts = [t.title];
    if (t.dueDate) parts.push(`fecha: ${t.dueDate.slice(0, 10)}`);
    if (t.timeOfDay) parts.push(`momento: ${t.timeOfDay}`);
    if (t.price !== undefined) parts.push(`precio: ${t.price}€`);
    if (t.listName) parts.push(`lista: ${t.listName}`);
    lines.push(`- Propuesto: ${parts.join(', ')}`);
  }
  for (const u of batch.taskUpdates || []) {
    const parts = [u.originalTitle];
    if (u.newTitle) parts.push(`nuevo título: ${u.newTitle}`);
    if (u.dueDate) parts.push(`nueva fecha: ${u.dueDate.slice(0, 10)}`);
    if (u.price !== undefined) parts.push(`nuevo precio: ${u.price}€`);
    if (u.status) parts.push(`estado: ${u.status}`);
    if (u.deleted) parts.push('eliminar');
    lines.push(`- Modificación: ${parts.join(', ')}`);
  }
  for (const e of batch.workoutLog?.entries || []) {
    lines.push(`- Entreno propuesto: ${e.exercise}, ${describeSets(e.sets)}${e.notes ? ` (${e.notes})` : ''}`);
  }
  return lines.join('\n');
}

export function AIAssistantModal({ isOpen, onClose, onSelectView }: AIAssistantModalProps) {
  const userId = useAppStore(state => state.userId);
  const sessionGeneration = useAppStore(state => state.sessionGeneration);
  const accountIdentity = `${userId ?? 'anonymous'}:${sessionGeneration}`;
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [input, setInput] = useState('');
  const [loading, setLoading] = useState(false);
  const [isListening, setIsListening] = useState(false);
  const [showSettings, setShowSettings] = useState(false);
  const [config, setConfig] = useState<AIConfig>(() => AIService.getConfig(userId));
  const [configIdentity, setConfigIdentity] = useState(accountIdentity);
  const [tempApiKey, setTempApiKey] = useState(config.apiKey || '');
  const [tempProvider, setTempProvider] = useState(config.provider);
  const [testingConnection, setTestingConnection] = useState(false);
  const [testResult, setTestResult] = useState<{ ok: boolean; message: string } | null>(null);
  const [settingsSaveError, setSettingsSaveError] = useState<string | null>(null);
  // Reset secret-bearing settings before a render can expose them under another account.
  if (configIdentity !== accountIdentity) {
    const nextConfig = AIService.getConfig(userId);
    setConfigIdentity(accountIdentity);
    setConfig(nextConfig);
    setTempApiKey(nextConfig.apiKey || '');
    setTempProvider(nextConfig.provider);
    setTestingConnection(false);
    setTestResult(null);
    setSettingsSaveError(null);
  }
  // El dictado depende del navegador: se sabe desde el primer render.
  const [speechSupported] = useState(() =>
    typeof window !== 'undefined' && Boolean((window as any).SpeechRecognition || (window as any).webkitSpeechRecognition)
  );

  const [attachedFile, setAttachedFile] = useState<{
    name: string;
    size: number;
    text: string;
    type: string;
  } | null>(null);
  const [isExtractingFile, setIsExtractingFile] = useState(false);
  const [isDragging, setIsDragging] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const lists = useAppStore(state => state.lists);
  const listSections = useAppStore(state => state.listSections);
  const tasks = useAppStore(state => state.tasks);
  const addTask = useAppStore(state => state.addTask);
  const updateTask = useAppStore(state => state.updateTask);
  const deleteTask = useAppStore(state => state.deleteTask);
  const nestTask = useAppStore(state => state.nestTask);
  const addTasksBatch = useAppStore(state => state.addTasksBatch);
  const threadRef = useRef<HTMLDivElement>(null);
  const fieldRef = useRef<HTMLTextAreaElement>(null);
  const recognitionRef = useRef<any>(null);

  // Initialize Continuous Speech Recognition if supported
  useEffect(() => {
    const SpeechRecognition = (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;
    if (SpeechRecognition) {
      const recognition = new SpeechRecognition();
      recognition.continuous = true;
      recognition.interimResults = true;
      recognition.lang = 'es-ES';

      recognition.onresult = (event: any) => {
        let currentTranscript = '';
        for (let i = 0; i < event.results.length; ++i) {
          currentTranscript += (currentTranscript ? ' ' : '') + event.results[i][0].transcript.trim();
        }
        if (currentTranscript.trim()) {
          setInput(currentTranscript.trim());
        }
      };

      recognition.onerror = (err: any) => {
        console.warn('Speech recognition status:', err);
        setIsListening(false);
      };
      recognition.onend = () => setIsListening(false);
      recognitionRef.current = recognition;
    }
  }, []);

  const toggleVoiceInput = () => {
    if (!speechSupported || !recognitionRef.current) return;
    if (isListening) {
      try {
        recognitionRef.current.stop();
      } catch (e) {
        console.warn(e);
      }
      setIsListening(false);
      HapticService.selection();
    } else {
      try {
        recognitionRef.current.start();
        setIsListening(true);
        HapticService.impact('medium');
      } catch (err) {
        console.error('Speech error:', err);
      }
    }
  };

  const [speakingMsgId, setSpeakingMsgId] = useState<string | null>(null);

  const toggleSpeak = (msgId: string, text: string) => {
    if (typeof window === 'undefined' || !('speechSynthesis' in window)) return;

    if (speakingMsgId === msgId) {
      window.speechSynthesis.cancel();
      setSpeakingMsgId(null);
      return;
    }

    window.speechSynthesis.cancel();
    const cleanText = text.replace(/[*_#`~✓✅]/g, '').trim();
    const utterance = new SpeechSynthesisUtterance(cleanText);
    utterance.lang = 'es-ES';
    utterance.rate = 1.05;
    utterance.pitch = 1.0;

    const voices = window.speechSynthesis.getVoices();
    const esVoice = voices.find(v => v.lang.startsWith('es'));
    if (esVoice) utterance.voice = esVoice;

    utterance.onend = () => setSpeakingMsgId(null);
    utterance.onerror = () => setSpeakingMsgId(null);

    setSpeakingMsgId(msgId);
    window.speechSynthesis.speak(utterance);
    HapticService.selection();
  };

  useEffect(() => {
    return () => {
      if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
        window.speechSynthesis.cancel();
      }
    };
  }, []);

  const lastAssistantId = [...messages].reverse().find(m => m.sender === 'assistant')?.id;

  // Lo último que se ha dicho, siempre a la vista.
  useEffect(() => {
    // Se baja hasta el final, salvo que la respuesta no quepa: entonces se empieza a leer por la pregunta.
    const thread = threadRef.current;
    const scroller = thread?.closest('.form-sheet-body');
    const asked = [...(thread?.querySelectorAll('.chat-me') ?? [])].at(-1);
    if (!scroller || !asked) return;
    const top = scroller.scrollTop + asked.getBoundingClientRect().top - scroller.getBoundingClientRect().top - 12;
    scroller.scrollTo({ top: Math.min(top, scroller.scrollHeight - scroller.clientHeight), behavior: 'smooth' });
  }, [messages, loading]);
  // El campo crece con lo que se escribe o se dicta.
  useLayoutEffect(() => {
    const field = fieldRef.current;
    if (!field) return;
    field.style.height = 'auto';
    field.style.height = `${field.scrollHeight}px`;
  }, [input, isOpen]);

  const processAttachedFile = async (file: File) => {
    setIsExtractingFile(true);
    try {
      let text = '';
      if (file.name.toLowerCase().endsWith('.pdf') || file.type === 'application/pdf') {
        text = await extractTextFromPdf(file);
      } else {
        text = await file.text();
      }

      if (!text.trim()) {
        window.dispatchEvent(new CustomEvent('show-toast', { detail: 'Ese archivo no tiene texto que se pueda leer.' }));
        return;
      }

      setAttachedFile({
        name: file.name,
        size: file.size,
        text,
        type: file.type || 'text/plain'
      });
      HapticService.selection();
    } catch (err: any) {
      console.error('Error al procesar archivo:', err);
      window.dispatchEvent(new CustomEvent('show-toast', { detail: 'No he podido leer ese archivo.' }));
    } finally {
      setIsExtractingFile(false);
    }
  };

  /** La propuesta ya está hecha (o descartada). Con el botón, se dice en el propio mensaje; con un «sí» escrito, debajo. */
  const settle = (messageId: string, summary: string) => setMessages(prev => {
    const done = prev.map(m => m.id === messageId && m.batch
      ? { ...m, batch: { ...m.batch, tasks: [], taskUpdates: undefined, workoutLog: undefined, action: undefined, suggestedReplies: undefined } }
      : m);
    if (done.at(-1)?.id !== messageId) return [...done, message('assistant', summary)];
    return done.map(m => m.id === messageId ? { ...m, text: `${m.text}\n\n${summary}` } : m);
  });

  const handleImportBatch = (messageId: string) => {
    const msg = messages.find(m => m.id === messageId);
    if (!msg || !msg.batch) return;

    const selectedTasks = msg.batch.tasks.filter(t => t.selected);
    if (selectedTasks.length === 0) return;

    // Misma conversión que usa la barra «Nuevo recordatorio» (utils/aiQuickAdd).
    const { tasks: tasksPayload, createList: targetListToCreate } = buildTasksFromBatch(
      { ...msg.batch, tasks: selectedTasks },
      lists
    );

    // Verificación antes/después: se cuenta lo que de verdad entró en el almacén,
    // no lo que se propuso (antes los duplicados se saltaban en silencio y el
    // mensaje decía igualmente que todo se había añadido).
    const beforeIds = new Set(Object.keys(useAppStore.getState().tasks));
    const result = addTasksBatch(tasksPayload, { createList: targetListToCreate });
    const afterTasks = useAppStore.getState().tasks;
    const reallyAdded = tasksPayload.filter(t => t.id && afterTasks[t.id] && !beforeIds.has(t.id));
    const addedCount = reallyAdded.length;
    const skipped = tasksPayload.length - addedCount;
    if (addedCount > 0) { SoundService.playComplete(); HapticService.notification('success'); }

    const names = [...new Set((addedCount ? reallyAdded : tasksPayload).map(t => targetListToCreate?.name || lists.find(l => l.id === t.categoryId)?.name || 'Bandeja de entrada'))];
    const where = joinNatural(names.map(name => `«${name}»`));
    const summary = addedCount === 0
      ? `No he añadido nada en ${where}: ${skipped === 1 ? 'ya estaba' : 'ya estaban todos'}.`
      : `${plural(addedCount, 'recordatorio')} ${addedCount === 1 ? 'añadido' : 'añadidos'} a ${where}${skipped > 0 ? `. ${skipped === 1 ? 'Uno ya estaba' : `${skipped} ya estaban`}` : ''}`;
    if (addedCount > 0) showUndoToast(summary, () => reallyAdded.forEach((t) => t.id && useAppStore.getState().deleteTask(t.id)));
    else window.dispatchEvent(new CustomEvent('show-toast', { detail: summary }));
    void result;

    settle(messageId, `${summary.replace(/\.$/, '')}.`);

    // If a new list was created or special list was specified, navigate
    if (targetListToCreate && onSelectView) {
      onSelectView(`list_${targetListToCreate.id}`);
    } else if (tasksPayload[0]?.categoryId === 'que_he_hecho' && onSelectView) {
      onSelectView('list_que_he_hecho');
    }

    if (addedCount > 0) onClose();
  };

  const handleSend = async (textToSend?: string) => {
    const rawText = (textToSend || input).trim();
    if ((!rawText && !attachedFile) || loading || isExtractingFile) return;

    if (/^(?:abr(?:e|ir)\s+)?(?:los\s+)?ajustes(?:\s+de\s+(?:la\s+)?ia)?$|^\/(?:settings|ajustes)/i.test(rawText)) {
      setInput('');
      setShowSettings(true);
      return;
    }

    if (/usar extractor local|extractor local/i.test(rawText)) {
      setConfig(prev => ({ ...prev, provider: 'auto' }));
      AIService.saveConfig({ ...config, provider: 'auto' });
      setInput('');
      setMessages(prev => [...prev, message('user', rawText), message('assistant', 'Hecho. A partir de ahora te entiendo sin salir de este dispositivo.')]);
      return;
    }

    // «Sí» o «no» a unos cambios, un entreno o una agrupación: se hace o se descarta aquí mismo.
    const lastAi = [...messages].reverse().find(m => m.sender === 'assistant');
    const answer = attachedFile ? null : readConfirmation(rawText);
    const waiting = lastAi?.batch;
    if (answer && lastAi && waiting && (waiting.taskUpdates?.length || waiting.workoutLog || waiting.action)) {
      setInput('');
      setMessages(prev => [...prev, message('user', rawText)]);
      if (answer === 'no') settle(lastAi.id, 'Vale, lo dejo como está.');
      else if (waiting.workoutLog) handleApplyWorkout(lastAi.id);
      else if (waiting.taskUpdates?.length) handleApplyTaskUpdates(lastAi.id);
      else handleExecuteGroupAction(lastAi.id);
      return;
    }

    const userDisplayTitle = rawText || attachedFile?.name || '';
    const fileName = rawText ? attachedFile?.name : undefined;

    // Construct prompt for AI
    // «Mejor el jueves», con un cambio delante: es ese cambio, con otro día.
    const rephrased = rephraseChange(rawText, waiting?.taskUpdates);
    let fullPrompt = rephrased ?? rawText;
    if (attachedFile) {
      if (fullPrompt) {
        fullPrompt = `${fullPrompt}\n\n[Documento adjunto: ${attachedFile.name}]\n${attachedFile.text}`;
      } else {
        fullPrompt = `Por favor, extrae, organiza y estructura todos los recordatorios y tareas detectadas en este documento adjunto (${attachedFile.name}):\n\n${attachedFile.text}`;
      }
    }

    setMessages(prev => [...prev, message('user', userDisplayTitle, { fileName })]);
    setInput('');
    setAttachedFile(null);
    setLoading(true);
    HapticService.impact('light');

    try {
      const history = messages.map(m => {
        const batchSummary = m.sender === 'assistant' ? summarizeBatchForHistory(m.batch) : '';
        return {
          role: m.sender,
          text: batchSummary ? `${m.text}\n${batchSummary}` : m.text
        };
      });
      // Lo último que se propuso y sigue sin confirmar (al importar, "batch.tasks" se vacía):
      // así un mensaje corto tipo "¿y si mejor a las 11?" puede corregirlo en vez de perderse.
      const lastPending = [...messages].reverse().find(m => m.sender === 'assistant' && m.batch && m.batch.tasks.length > 0);
      // Un «sí» solo vale para lo último que se ha preguntado, no para una propuesta de hace tres mensajes.
      const lastProposedTasks = answer && !isWaiting(lastAi?.batch) ? undefined : lastPending?.batch?.tasks;

      const batch = await AIService.processPrompt(fullPrompt, lists, history, tasks, lastProposedTasks, listSections);

      const aiMsg = message('assistant', batch.reply, { batch });

      // «Sí»: se añade lo propuesto, igual que con el botón.
      if (batch.confirmPending && lastPending) {
        handleImportBatch(lastPending.id);
        return;
      }
      // «No» o una corrección: la propuesta anterior deja de poder añadirse (la corregida la sustituye).
      if (rephrased && lastAi) {
        setMessages(prev => [...prev.map(m => m.id === lastAi.id && m.batch ? { ...m, batch: { ...m.batch, taskUpdates: undefined, suggestedReplies: undefined } } : m), aiMsg]);
      } else if ((batch.discardPending || batch.supersedesPending) && lastPending) {
        setMessages(prev => [
          ...prev.map(m => m.id === lastPending.id && m.batch ? { ...m, batch: { ...m.batch, tasks: [], suggestedReplies: undefined } } : m),
          aiMsg,
        ]);
      } else {
        setMessages(prev => [...prev, aiMsg]);
      }
      SoundService.playPop();
    } catch (err: any) {
      setMessages(prev => [...prev, message('assistant', `No he podido responder${err.message ? ` (${err.message})` : ''}. Inténtalo otra vez.`)]);
    } finally {
      setLoading(false);
    }
  };

  // Lo que llega desde la barra «Nuevo recordatorio». Si la barra ya tiene la respuesta de la IA,
  // se muestra tal cual (sin volver a preguntar); si no, se envía. La petición espera en un buzón
  // porque la primera vez el asistente se monta después del evento que lo abre.
  const askFromOutside = useEffectEvent((request: AssistantRequest) => {
    if (request.batch) {
      setMessages(prev => [...prev, message('user', request.text), message('assistant', request.batch!.reply, { batch: request.batch })]);
      return;
    }
    if (request.text.trim()) handleSend(request.text);
  });
  useEffect(() => {
    const initial = takeAssistantRequest();
    if (initial) queueMicrotask(() => askFromOutside(initial));
    const onOpen = (event: Event) => {
      const detail = (event as CustomEvent<string | undefined>).detail;
      const request = takeAssistantRequest()
        ?? (typeof detail === 'string' && detail.trim() ? { text: detail } : null);
      if (request) askFromOutside(request);
    };
    window.addEventListener('open-ai-assistant', onOpen);
    return () => window.removeEventListener('open-ai-assistant', onOpen);
  }, []);

  const handleToggleTaskSelected = (messageId: string, taskId: string) => {
    setMessages(prev => prev.map(m => {
      if (m.id !== messageId || !m.batch) return m;
      return {
        ...m,
        batch: {
          ...m.batch,
          tasks: m.batch.tasks.map(t => t.id === taskId ? { ...t, selected: !t.selected } : t)
        }
      };
    }));
  };

  const handleToggleAllTasks = (messageId: string) => {
    setMessages(prev => prev.map(m => {
      if (m.id !== messageId || !m.batch) return m;
      const allSelected = m.batch.tasks.every(t => t.selected);
      return {
        ...m,
        batch: {
          ...m.batch,
          tasks: m.batch.tasks.map(t => ({ ...t, selected: !allSelected }))
        }
      };
    }));
  };

  const handleUpdateActionParentTitle = (messageId: string, title: string) => {
    setMessages(prev => prev.map(m => {
      if (m.id !== messageId || !m.batch?.action) return m;
      return {
        ...m,
        batch: {
          ...m.batch,
          action: {
            ...m.batch.action,
            parentTitle: title
          }
        }
      };
    }));
  };

  const handleToggleActionChild = (messageId: string, childId: string) => {
    setMessages(prev => prev.map(m => {
      if (m.id !== messageId || !m.batch?.action) return m;
      return {
        ...m,
        batch: {
          ...m.batch,
          action: {
            ...m.batch.action,
            children: m.batch.action.children.map(c => c.id === childId ? { ...c, selected: !c.selected } : c)
          }
        }
      };
    }));
  };

  const handleExecuteGroupAction = (messageId: string) => {
    const msg = messages.find(m => m.id === messageId);
    if (!msg || !msg.batch?.action) return;

    const { parentTitle, listId, listName, children } = msg.batch.action;
    const selectedChildren = children.filter(c => c.selected);
    if (selectedChildren.length === 0) return;

    let finalCatId = listId;
    if (!finalCatId) {
      const foundList = lists.find(l => (l.name || '').toLowerCase() === (listName || '').toLowerCase());
      finalCatId = foundList?.id || lists[0]?.id || 'inbox';
    }

    const parentTaskId = crypto.randomUUID();
    addTask({
      id: parentTaskId,
      title: parentTitle.trim(),
      categoryId: finalCatId,
      status: 'pending',
      created_at: new Date().toISOString()
    });

    selectedChildren.forEach(child => {
      if (child.isExisting) {
        nestTask(child.id, parentTaskId);
      } else {
        addTask({
          id: child.id.startsWith('ai_child_') ? crypto.randomUUID() : child.id,
          title: child.title,
          parentId: parentTaskId,
          categoryId: finalCatId,
          status: 'pending',
          price: child.price,
          created_at: new Date().toISOString()
        });
      }
    });

    SoundService.playComplete();
    HapticService.notification('success');

    const targetListName = lists.find(l => l.id === finalCatId)?.name || listName || 'tu lista';
    window.dispatchEvent(new CustomEvent('show-toast', { detail: `«${parentTitle}» ya tiene ${plural(selectedChildren.length, 'subtarea')}` }));

    settle(messageId, `Hecho: ${plural(selectedChildren.length, 'subtarea')} en «${parentTitle}», en ${targetListName}.`);

    if (onSelectView) {
      onSelectView(`list_${finalCatId}`);
    }

    onClose();
  };

  const handleToggleTaskUpdateSelected = (messageId: string, taskId: string) => {
    setMessages(prev => prev.map(m => {
      if (m.id !== messageId || !m.batch?.taskUpdates) return m;
      return {
        ...m,
        batch: {
          ...m.batch,
          taskUpdates: m.batch.taskUpdates.map(u => u.taskId === taskId ? { ...u, selected: !u.selected } : u)
        }
      };
    }));
  };

  const handleToggleAllTaskUpdates = (messageId: string) => {
    setMessages(prev => prev.map(m => {
      if (m.id !== messageId || !m.batch?.taskUpdates) return m;
      const allSelected = m.batch.taskUpdates.every(u => u.selected);
      return {
        ...m,
        batch: {
          ...m.batch,
          taskUpdates: m.batch.taskUpdates.map(u => ({ ...u, selected: !allSelected }))
        }
      };
    }));
  };

  const handleToggleWorkoutEntry = (messageId: string, index: number) => {
    setMessages(prev => prev.map(m => {
      if (m.id !== messageId || !m.batch?.workoutLog) return m;
      const entries = m.batch.workoutLog.entries.map((e, i) => i === index ? { ...e, selected: e.selected === false } : e);
      return { ...m, batch: { ...m.batch, workoutLog: { ...m.batch.workoutLog, entries } } };
    }));
  };

  const handleApplyWorkout = (messageId: string) => {
    const msg = messages.find(m => m.id === messageId);
    const log = msg?.batch?.workoutLog;
    if (!log) return;
    const results = applyWorkoutToStore(log);
    if (results.length === 0) return;
    SoundService.playComplete();
    HapticService.notification('success');
    const loose = results.filter(r => r.created).length;
    const summary = `Entreno apuntado: ${plural(results.length, 'ejercicio', 'ejercicios')}${loose ? ` (${loose} en «Qué he hecho»)` : ''}.`;
    settle(messageId, summary);
  };

  const handleApplyTaskUpdates = (messageId: string) => {
    const msg = messages.find(m => m.id === messageId);
    if (!msg || !msg.batch?.taskUpdates) return;

    const selectedUpdates = msg.batch.taskUpdates.filter(u => u.selected);
    if (selectedUpdates.length === 0) return;

    const removedIds: string[] = [];
    selectedUpdates.forEach(update => {
      if (update.deleted) {
        removedIds.push(update.taskId);
        deleteTask(update.taskId);
      } else {
        const patch: any = {};
        if (update.status) {
          patch.status = update.status;
          if (update.status === 'completed') {
            patch.completed_at = new Date().toISOString();
            patch.completedBy = update.completedBy || 'ai';
          }
        }
        if (update.newTitle) patch.title = update.newTitle;
        if (update.description !== undefined) patch.description = update.description;
        if (update.price !== undefined) patch.price = update.price;
        if (update.dueDate !== undefined) patch.dueDate = update.dueDate;
        if (update.timeOfDay) patch.timeOfDay = update.timeOfDay;
        if (update.dueDate !== undefined) { const alerts = alertsAfter(tasks[update.taskId], update); if (alerts) patch.alerts = alerts; }
        if (update.priority) patch.priority = update.priority;
        if (update.listId) patch.categoryId = update.listId;
        if (update.cycle) patch.cycle_id = update.cycle;
        if (update.sectionId !== undefined) patch.sectionId = update.sectionId;
        if (update.mediaStatus) patch.mediaStatus = update.mediaStatus;
        if (update.weightKg !== undefined && update.weightKg > 0) {
          const currentTask = tasks[update.taskId];
          const existingLogs = currentTask?.weightLogs ? [...currentTask.weightLogs] : [];
          existingLogs.push({
            set: existingLogs.length + 1,
            weightKg: update.weightKg,
            reps: update.reps || currentTask?.targetCount || 10,
            date: new Date().toISOString()
          });
          patch.weightLogs = existingLogs;
        }
        updateTask(update.taskId, patch);
      }
    });

    SoundService.playComplete();
    HapticService.notification('success');
    // Lo más delicado que puede hacer el asistente es borrar: siempre se puede deshacer.
    if (removedIds.length > 0) {
      showUndoToast(plural(removedIds.length, 'recordatorio eliminado', 'recordatorios eliminados'), () => removedIds.forEach((id) => useAppStore.getState().restoreTask(id)));
    }
    const names = joinNatural(selectedUpdates.slice(0, 4).map(u => `«${u.newTitle || u.originalTitle}»`));
    const [what, whats] = removedIds.length === selectedUpdates.length ? ['Eliminado', 'Eliminados']
      : selectedUpdates.every(u => u.status === 'completed') ? ['Hecho', 'Hechos'] : ['Cambiado', 'Cambiados'];
    settle(messageId, selectedUpdates.length > 4 ? `${whats} los ${selectedUpdates.length}.` : `${selectedUpdates.length === 1 ? what : whats}: ${names}.`);
  };

  const handleTestConnection = async () => {
    const expectedUserId = userId;
    const expectedGeneration = sessionGeneration;
    const expectedIdentity = accountIdentity;
    const isCurrentAccount = () => {
      const current = useAppStore.getState();
      return current.userId === expectedUserId && current.sessionGeneration === expectedGeneration
        && `${current.userId ?? 'anonymous'}:${current.sessionGeneration}` === expectedIdentity;
    };
    if (!tempApiKey.trim()) {
      setTestResult({ ok: false, message: 'Escribe primero la clave.' });
      return;
    }
    setTestingConnection(true);
    setTestResult(null);
    try {
      const res = await AIService.testGeminiConnection(tempApiKey);
      if (!isCurrentAccount()) return;
      if (res.ok) {
        setTestResult({ ok: true, message: 'Funciona. Ya puedes guardarla.' });
      } else {
        setTestResult({ ok: false, message: res.error || 'No se ha podido conectar.' });
      }
    } catch (e: any) {
      if (!isCurrentAccount()) return;
      setTestResult({ ok: false, message: 'No se ha podido conectar.' });
    } finally {
      if (isCurrentAccount()) setTestingConnection(false);
    }
  };

  const handleSaveSettings = () => {
    const current = useAppStore.getState();
    if (current.userId !== userId || current.sessionGeneration !== sessionGeneration) return;
    // Antes se podía guardar "Gemini"/"OpenAI" sin clave: cada mensaje lo respondía el
    // extractor local en silencio, mientras la cabecera del chat seguía diciendo "Google
    // Gemini LLM" — mejor avisar aquí, al guardar, que descubrirlo mensaje a mensaje.
    if (tempProvider !== 'auto' && !tempApiKey.trim()) {
      window.dispatchEvent(new CustomEvent('show-toast', {
        detail: `Falta la clave de ${tempProvider === 'gemini' ? 'Gemini' : 'OpenAI'}. Sin clave, elige «Este dispositivo».`
      }));
      return;
    }
    const updated: AIConfig = {
      provider: tempProvider,
      apiKey: tempApiKey.trim() || undefined
    };
    if (!AIService.saveConfig(updated, userId)) {
      setSettingsSaveError('No se pudo guardar la configuración. Revisa el almacenamiento e inténtalo de nuevo.');
      return;
    }
    setSettingsSaveError(null);
    setConfig(updated);
    setShowSettings(false);
    HapticService.impact('medium');
  };

  /** Las respuestas rápidas se envían tal cual, salvo las que tocan los ajustes. */
  const pickReply = (reply: string) => {
    if (/^abrir los ajustes$/i.test(reply)) { setShowSettings(true); return; }
    if (/extractor local/i.test(reply)) {
      setConfig(prev => ({ ...prev, provider: 'auto' }));
      AIService.saveConfig({ ...config, provider: 'auto' });
      window.dispatchEvent(new CustomEvent('show-toast', { detail: 'Ahora te entiende este dispositivo' }));
      void handleSend('Organizar recordatorios');
      return;
    }
    void handleSend(reply);
  };
  const openSettings = () => {
    setTempProvider(config.provider);
    setTempApiKey(config.apiKey || '');
    setTestResult(null);
    setSettingsSaveError(null);
    setShowSettings(true);
  };
  const brand = tempProvider === 'gemini' ? 'Gemini' : 'OpenAI';
  const canSend = Boolean(input.trim() || attachedFile) && !loading && !isExtractingFile;

  return (
    <AnimatePresence>
      {isOpen && (
        <FormSheet
          key="chat" title="Asistente IA" className="chat-sheet" wide readOnly={messages.length > 0}
          onClose={onClose} cancelLabel="Ajustes" onCancel={openSettings} onConfirm={onClose} confirmLabel="Listo"
          footer={
            <form className="chat-composer" onSubmit={(e) => { e.preventDefault(); void handleSend(); }}>
              {(attachedFile || isExtractingFile) && (
                <div className="chat-file">
                  {isExtractingFile ? <Loader2 size={18} className="spin-anim" aria-hidden="true" /> : <FileText size={18} aria-hidden="true" />}
                  <span>{isExtractingFile ? 'Leyendo el documento…' : attachedFile!.name}</span>
                  {attachedFile && !isExtractingFile && <button type="button" onClick={() => setAttachedFile(null)} aria-label="Quitar el documento"><X size={16} strokeWidth={2.4} /></button>}
                </div>
              )}
              <div className="ask-bar" data-listening={isListening || undefined}>
                <button type="button" className="ask-more" onClick={() => fileInputRef.current?.click()} disabled={isExtractingFile} title="Adjuntar un documento" aria-label="Adjuntar un documento"><Paperclip size={19} strokeWidth={2.1} /></button>
                <textarea
                  ref={fieldRef} rows={1} value={input} enterKeyHint="send" autoComplete="off" aria-label="Mensaje para el asistente"
                  placeholder={isListening ? 'Te escucho…' : attachedFile ? 'Qué hago con el documento' : 'Habla o escribe'}
                  onChange={(e) => setInput(e.target.value)}
                  onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); void handleSend(); } }}
                  onPaste={(e) => { const file = e.clipboardData?.files?.[0]; if (file) { e.preventDefault(); void processAttachedFile(file); } }}
                />
                {speechSupported && (isListening || !input.trim()) && (
                  <button type="button" className={isListening ? 'ask-stop' : 'ask-more'} onClick={toggleVoiceInput} title={isListening ? 'Parar' : 'Dictar'} aria-label={isListening ? 'Parar el dictado' : 'Dictar'}>
                    {isListening ? <Square size={15} fill="currentColor" /> : <Mic size={20} strokeWidth={2.1} />}
                  </button>
                )}
                {canSend && <button type="submit" className="ask-send" title="Enviar (Intro)" aria-label="Enviar"><ArrowUp size={20} strokeWidth={2.5} /></button>}
              </div>
              <input ref={fileInputRef} type="file" hidden accept=".pdf,.csv,.json,.txt,.md" onChange={(e) => { const file = e.target.files?.[0]; e.target.value = ''; if (file) void processAttachedFile(file); }} />
            </form>
          }
        >
          <div
            className="chat"
            onDragOver={(e) => { e.preventDefault(); setIsDragging(true); }}
            onDragLeave={(e) => { if (!e.currentTarget.contains(e.relatedTarget as Node)) setIsDragging(false); }}
            onDrop={(e) => { e.preventDefault(); setIsDragging(false); const file = e.dataTransfer.files?.[0]; if (file) void processAttachedFile(file); }}
          >
            {messages.length === 0 && (
              <div className="chat-hello">
                <h4>¿Qué apuntamos?</h4>
                <p>Dilo como te salga: varias cosas a la vez, con fecha, con precio o a medias. Si algo no queda claro, te pregunto.</p>
                <FormGroup>
                  {STARTERS.map(({ label, icon, color }) => <LinkRow key={label} title={label} icon={icon} iconColor={color} onClick={() => void handleSend(label)} />)}
                </FormGroup>
              </div>
            )}

            <div className="chat-thread" ref={threadRef} aria-live="polite">
              {messages.map((msg) => msg.sender === 'user' ? (
                <div key={msg.id} className="chat-me">
                  {msg.fileName && <span className="chat-me-file"><FileText size={14} aria-hidden="true" />{msg.fileName}</span>}
                  {msg.text}
                </div>
              ) : (
                <div key={msg.id} className="chat-ai">
                  <div className="chat-ai-text">
                    <Answer text={msg.text} />
                    {!!msg.batch?.clarificationQuestions?.length && <ul>{msg.batch.clarificationQuestions.map((question) => <li key={question}>{question}</li>)}</ul>}
                  </div>
                  {!!msg.batch?.workoutLog?.entries.length && (
                    <WorkoutProposal log={msg.batch.workoutLog} tasks={tasks} lists={lists} onToggle={(i) => handleToggleWorkoutEntry(msg.id, i)} onApply={() => handleApplyWorkout(msg.id)} />
                  )}
                  {!!msg.batch?.taskUpdates?.length && (
                    <ChangesProposal updates={msg.batch.taskUpdates} onToggle={(id) => handleToggleTaskUpdateSelected(msg.id, id)} onToggleAll={() => handleToggleAllTaskUpdates(msg.id)} onApply={() => handleApplyTaskUpdates(msg.id)} />
                  )}
                  {!!msg.batch?.tasks?.length && (
                    <NewTasksProposal tasks={msg.batch.tasks} newList={msg.batch.suggestedList?.name} onToggle={(id) => handleToggleTaskSelected(msg.id, id)} onToggleAll={() => handleToggleAllTasks(msg.id)} onAdd={() => handleImportBatch(msg.id)} />
                  )}
                  {msg.batch?.action?.type === 'group_tasks' && (
                    <GroupingProposal action={msg.batch.action} onRename={(title) => handleUpdateActionParentTitle(msg.id, title)} onToggle={(id) => handleToggleActionChild(msg.id, id)} onConfirm={() => handleExecuteGroupAction(msg.id)} />
                  )}
                  {msg.id === lastAssistantId && (
                    <div className="chat-replies">
                      {msg.batch?.suggestedReplies?.filter((reply) => !isWaiting(msg.batch) || !/^(?:s[ií]|no|añadir)(?![a-záéíóúñ])/i.test(reply)).map((reply) => <button key={reply} type="button" className="form-chip" onClick={() => pickReply(reply)}>{reply}</button>)}
                      <button
                        type="button" className="chat-speak" data-testid="ai-tts-btn" onClick={() => toggleSpeak(msg.id, msg.text)}
                        title={speakingMsgId === msg.id ? 'Parar la voz' : 'Escuchar'} aria-label={speakingMsgId === msg.id ? 'Parar la voz' : 'Escuchar la respuesta'}
                      >
                        {speakingMsgId === msg.id ? <Square size={13} fill="currentColor" /> : <Volume2 size={18} strokeWidth={2.1} />}
                      </button>
                    </div>
                  )}
                </div>
              ))}
              {loading && <div className="chat-thinking" role="status" aria-label="Pensando"><i /><i /><i /></div>}
            </div>

            {isDragging && <div className="chat-drop"><FileText size={26} strokeWidth={1.8} aria-hidden="true" />Suelta aquí el documento</div>}
          </div>
        </FormSheet>
      )}

      {isOpen && showSettings && (
        <FormSheet key="settings" title="Ajustes" onClose={() => setShowSettings(false)} onConfirm={handleSaveSettings} confirmLabel="Guardar">
          <FormGroup title="Quién entiende tus mensajes" note={settingsSaveError && <span role="alert" className="chat-error">{settingsSaveError}</span>}>
            {ENGINES.map((engine) => (
              <button
                key={engine.value} type="button" role="radio" aria-checked={tempProvider === engine.value} className="form-row"
                onClick={() => { setTempProvider(engine.value); setSettingsSaveError(null); setTestResult(null); }}
              >
                <RowLabel title={engine.title} sub={engine.sub} />
                {tempProvider === engine.value && <Check size={19} strokeWidth={2.6} className="chat-engine-on" aria-hidden="true" />}
              </button>
            ))}
          </FormGroup>
          {tempProvider !== 'auto' && (
            <FormGroup note={testResult ? <span role="status" className={testResult.ok ? undefined : 'chat-error'}>{testResult.message}</span> : `Se guarda solo en este navegador, sin cifrar, y no se sincroniza. Tus mensajes y lo que menciones van directamente a ${tempProvider === 'gemini' ? 'Google' : 'OpenAI'}.`}>
              <TextRow
                title={`Clave de ${brand}`} type="password" value={tempApiKey} placeholder={tempProvider === 'gemini' ? 'AIza…' : 'sk-…'}
                onChange={(value) => {
                  setTempApiKey(value);
                  setSettingsSaveError(null);
                  setTestResult(null);
                  if (value.startsWith('AIza') && tempProvider !== 'gemini') setTempProvider('gemini');
                }}
              />
              {tempProvider === 'gemini' && (
                <button type="button" className="form-row is-action" onClick={() => void handleTestConnection()} disabled={testingConnection || !tempApiKey.trim()}>{testingConnection ? 'Probando…' : 'Probar la clave'}</button>
              )}
            </FormGroup>
          )}
        </FormSheet>
      )}
    </AnimatePresence>
  );
}
