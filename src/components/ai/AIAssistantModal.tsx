import { useState, useRef, useEffect, useEffectEvent } from 'react';
import { createPortal } from 'react-dom';
import { motion, AnimatePresence } from 'framer-motion';
import {
  Sparkles, X, ArrowUp, Check, Settings, Mic, MicOff,
  CheckCircle2, Volume2, VolumeX,
  CalendarRange, Luggage, ShoppingCart, SprayCan,
  Paperclip, FileText, Loader2, AlertCircle, HelpCircle, CheckCircle,
  Edit3, Trash2
} from 'lucide-react';
import { describeRepeat } from '../../utils/aiIntent';
import { AIService, type ProposedBatch, type AIConfig } from '../../services/AIService';
import { buildTasksFromBatch } from '../../utils/aiQuickAdd';
import { applyWorkoutToStore } from '../../utils/applyWorkoutToStore';
import { describeSets } from '../../utils/workoutLog';
import { WorkoutLogCard } from './WorkoutLogCard';
import { takeAssistantRequest, type AssistantRequest } from '../../utils/aiAssistantInbox';
import { useAppStore } from '../../store/useAppStore';
import { SoundService } from '../../services/SoundService';
import { HapticService } from '../../services/HapticService';
import { formatEuro, plural } from '../../utils/format';
import { showUndoToast } from '../../utils/undoToast';
import { extractTextFromPdf } from '../../utils/pdfExtractor';
import { renderInlineMarkdown } from '../../utils/inlineMarkdown';
import { useRef as useSheetRef } from "react";
import { useModalFocus } from "../../hooks/useModalFocus";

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
  timestamp: string;
}

const WELCOME_MESSAGE: ChatMessage = {
  id: 'welcome_1',
  sender: 'assistant',
  text: 'Hola. Cuéntame lo que tienes que hacer —escribiendo, dictando o con un PDF, CSV o TXT— y lo convierto en recordatorios.',
  timestamp: '',
};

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
    const sheetRef = useSheetRef<HTMLDivElement>(null);
    useModalFocus(sheetRef, isOpen, onClose);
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
  const [isDraggingChat, setIsDraggingChat] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const lists = useAppStore(state => state.lists);
  const listSections = useAppStore(state => state.listSections);
  const tasks = useAppStore(state => state.tasks);
  const addTask = useAppStore(state => state.addTask);
  const updateTask = useAppStore(state => state.updateTask);
  const deleteTask = useAppStore(state => state.deleteTask);
  const nestTask = useAppStore(state => state.nestTask);
  const addTasksBatch = useAppStore(state => state.addTasksBatch);
  const chatBottomRef = useRef<HTMLDivElement>(null);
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

  // Sin conversación, el asistente saluda (el saludo pasa a la conversación al escribir).
  const shownMessages = messages.length > 0 ? messages : [WELCOME_MESSAGE];
  const lastAssistantId = [...shownMessages].reverse().find(m => m.sender === 'assistant')?.id;

  useEffect(() => {
    chatBottomRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages, loading]);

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
        window.dispatchEvent(new CustomEvent('show-toast', { detail: 'El archivo está vacío o no contiene texto legible.' }));
        return;
      }

      setAttachedFile({
        name: file.name,
        size: file.size,
        text,
        type: file.type || 'text/plain'
      });
      HapticService.selection();
      window.dispatchEvent(new CustomEvent('show-toast', { detail: `Documento "${file.name}" adjuntado.` }));
    } catch (err: any) {
      console.error('Error al procesar archivo:', err);
      window.dispatchEvent(new CustomEvent('show-toast', { detail: `Error al leer archivo: ${err.message || 'Desconocido'}` }));
    } finally {
      setIsExtractingFile(false);
    }
  };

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

    const listName = targetListToCreate?.name || lists.find(l => l.id === tasksPayload[0]?.categoryId)?.name || 'Inbox';
    const summary = addedCount === 0
      ? `⚠️ No se ha añadido nada a «${listName}»: ${skipped} ya existían o no se pudieron guardar.`
      : `${plural(addedCount, 'recordatorio')} ${addedCount === 1 ? 'añadido' : 'añadidos'} a «${listName}»${skipped > 0 ? ` (${skipped} duplicados no se repitieron)` : ''}`;
    showUndoToast(summary, () => reallyAdded.forEach((t) => t.id && useAppStore.getState().deleteTask(t.id)));
    void result;

    // Mark as imported in message
    setMessages(prev => prev.map(m => {
      if (m.id !== messageId || !m.batch) return m;
      return {
        ...m,
        batch: {
          ...m.batch,
          tasks: []
        },
        text: `${m.text}\n\n${addedCount > 0 ? '✅' : '⚠️'} ${summary}`
      };
    }));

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

    if (/abrir ajustes|ajustes de ia|configuraci[oó]n|^\/settings|^\/ajustes/i.test(rawText)) {
      setInput('');
      setShowSettings(true);
      return;
    }

    if (/usar extractor local|extractor local/i.test(rawText)) {
      setConfig(prev => ({ ...prev, provider: 'auto' }));
      AIService.saveConfig({ ...config, provider: 'auto' });
      setInput('');
      const localBatch = AIService.localSemanticExtract('Organizar mis recordatorios', lists, tasks);
      setMessages(prev => [
        ...prev,
        {
          id: `msg_user_${Date.now()}`,
          sender: 'user',
          text: 'Usar extractor local',
          timestamp: new Date().toLocaleTimeString('es-ES', { hour: '2-digit', minute: '2-digit' })
        },
        {
          id: `msg_ai_${Date.now()}`,
          sender: 'assistant',
          text: '✅ Se ha activado el extractor local inteligente. Puedes pedirme organizar, crear o modificar tareas de inmediato.',
          batch: localBatch,
          timestamp: new Date().toLocaleTimeString('es-ES', { hour: '2-digit', minute: '2-digit' })
        }
      ]);
      return;
    }

    const userDisplayTitle = rawText || `Analizar y estructurar recordatorios de "${attachedFile?.name}"`;
    const fileName = attachedFile?.name;

    // Construct prompt for AI
    let fullPrompt = rawText;
    if (attachedFile) {
      if (fullPrompt) {
        fullPrompt = `${fullPrompt}\n\n[Documento adjunto: ${attachedFile.name}]\n${attachedFile.text}`;
      } else {
        fullPrompt = `Por favor, extrae, organiza y estructura todos los recordatorios y tareas detectadas en este documento adjunto (${attachedFile.name}):\n\n${attachedFile.text}`;
      }
    }

    const userMsg: ChatMessage = {
      id: `msg_user_${Date.now()}`,
      sender: 'user',
      text: userDisplayTitle,
      fileName,
      timestamp: new Date().toLocaleTimeString('es-ES', { hour: '2-digit', minute: '2-digit' })
    };

    setMessages(prev => [...(prev.length > 0 ? prev : [WELCOME_MESSAGE]), userMsg]);
    setInput('');
    setAttachedFile(null);
    setLoading(true);
    HapticService.impact('light');

    try {
      const history = shownMessages.map(m => {
        const batchSummary = m.sender === 'assistant' ? summarizeBatchForHistory(m.batch) : '';
        return {
          role: m.sender,
          text: batchSummary ? `${m.text}\n${batchSummary}` : m.text
        };
      });
      // Lo último que se propuso y sigue sin confirmar (al importar, "batch.tasks" se vacía):
      // así un mensaje corto tipo "¿y si mejor a las 11?" puede corregirlo en vez de perderse.
      const lastPending = [...shownMessages].reverse().find(m => m.sender === 'assistant' && m.batch && m.batch.tasks.length > 0);
      const lastProposedTasks = lastPending?.batch?.tasks;

      const batch = await AIService.processPrompt(fullPrompt, lists, history, tasks, lastProposedTasks, listSections);

      const aiMsg: ChatMessage = {
        id: `msg_ai_${Date.now()}`,
        sender: 'assistant',
        text: batch.reply,
        batch,
        timestamp: new Date().toLocaleTimeString('es-ES', { hour: '2-digit', minute: '2-digit' })
      };

      // «Sí»: se añade lo propuesto, igual que con el botón.
      if (batch.confirmPending && lastPending) {
        setMessages(prev => [...prev, aiMsg]);
        handleImportBatch(lastPending.id);
        return;
      }
      // «No» o una corrección: la propuesta anterior deja de poder añadirse (la corregida la sustituye).
      if ((batch.discardPending || batch.supersedesPending) && lastPending) {
        setMessages(prev => [
          ...prev.map(m => m.id === lastPending.id && m.batch ? { ...m, batch: { ...m.batch, tasks: [], suggestedReplies: undefined } } : m),
          aiMsg,
        ]);
      } else {
        setMessages(prev => [...prev, aiMsg]);
      }
      SoundService.playPop();
    } catch (err: any) {
      setMessages(prev => [
        ...prev,
        {
          id: `msg_err_${Date.now()}`,
          sender: 'assistant',
          text: `Ocurrió un inconveniente: ${err.message || 'No se pudo procesar la solicitud'}.`,
          timestamp: new Date().toLocaleTimeString('es-ES', { hour: '2-digit', minute: '2-digit' })
        }
      ]);
    } finally {
      setLoading(false);
    }
  };

  // Lo que llega desde la barra «Nuevo recordatorio». Si la barra ya tiene la respuesta de la IA,
  // se muestra tal cual (sin volver a preguntar); si no, se envía. La petición espera en un buzón
  // porque la primera vez el asistente se monta después del evento que lo abre.
  const askFromOutside = useEffectEvent((request: AssistantRequest) => {
    if (request.batch) {
      const time = new Date().toLocaleTimeString('es-ES', { hour: '2-digit', minute: '2-digit' });
      setMessages(prev => [
        ...(prev.length > 0 ? prev : [WELCOME_MESSAGE]),
        { id: `msg_user_${Date.now()}`, sender: 'user', text: request.text, timestamp: time },
        { id: `msg_ai_${Date.now() + 1}`, sender: 'assistant', text: request.batch!.reply, batch: request.batch, timestamp: time },
      ]);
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
    window.dispatchEvent(new CustomEvent('show-toast', {
      detail: `Tarea madre "${parentTitle}" creada con ${selectedChildren.length} subtareas en ${targetListName}`
    }));

    setMessages(prev => prev.map(m => {
      if (m.id !== messageId || !m.batch) return m;
      return {
        ...m,
        batch: {
          ...m.batch,
          action: undefined
        },
        text: `${m.text}\n\nListo. He agrupado los ${selectedChildren.length} elementos dentro de "${parentTitle}" en ${targetListName}.`
      };
    }));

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
    const summary = `✅ Entreno apuntado: ${plural(results.length, 'ejercicio', 'ejercicios')}${loose ? ` (${loose} en «Qué he hecho»)` : ''}.`;
    window.dispatchEvent(new CustomEvent('show-toast', { detail: summary.replace('✅ ', '✓ ') }));
    setMessages(prev => prev.map(m => (m.id !== messageId || !m.batch) ? m : {
      ...m,
      batch: { ...m.batch, workoutLog: undefined },
      text: `${m.text}\n\n${summary}`,
    }));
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
    const n = selectedUpdates.length;
    if (removedIds.length > 0) {
      // Lo más delicado que puede hacer el asistente es borrar: siempre se puede deshacer.
      showUndoToast(
        removedIds.length === 1 ? 'Recordatorio eliminado por el asistente' : `${removedIds.length} recordatorios eliminados por el asistente`,
        () => removedIds.forEach((id) => useAppStore.getState().restoreTask(id))
      );
    } else {
      window.dispatchEvent(new CustomEvent('show-toast', {
        detail: n === 1 ? '✓ Cambio aplicado' : `✓ ${n} cambios aplicados`
      }));
    }

    setMessages(prev => prev.map(m => {
      if (m.id !== messageId || !m.batch) return m;
      return {
        ...m,
        batch: {
          ...m.batch,
          taskUpdates: []
        },
        text: `${m.text}\n\n✅ ${n === 1 ? 'Cambio aplicado' : `${n} cambios aplicados`}.`
      };
    }));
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
      setTestResult({ ok: false, message: 'Introduce una clave de API primero' });
      return;
    }
    setTestingConnection(true);
    setTestResult(null);
    try {
      const res = await AIService.testGeminiConnection(tempApiKey);
      if (!isCurrentAccount()) return;
      if (res.ok) {
        setTestResult({ ok: true, message: `Conexión exitosa con ${res.model || 'Gemini'}` });
      } else {
        setTestResult({ ok: false, message: res.error || 'Error de conexión' });
      }
    } catch (e: any) {
      if (!isCurrentAccount()) return;
      setTestResult({ ok: false, message: e.message || 'Error de red' });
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
        detail: `Falta la clave de API de ${tempProvider === 'gemini' ? 'Gemini' : 'OpenAI'}, o elige "Extractor local" si no tienes una.`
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

  if (!isOpen) return null;

  return createPortal(
    <AnimatePresence>
      <div
        className="ai-assistant-overlay"
        style={{
          position: 'fixed',
          inset: 0,
          zIndex: 99999,
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          padding: '16px'
        }}
      >
        {/* Backdrop */}
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          onClick={onClose}
          style={{
            position: 'absolute',
            inset: 0,
            background: 'var(--scrim)',
          }}
        />

        {/* Modal Window */}
        <motion.div
          className="ai-assistant-modal"
          role="dialog"
          aria-modal="true"
          aria-label="Asistente IA"
          initial={{ opacity: 0, scale: 0.95, y: 16 }}
          animate={{ opacity: 1, scale: 1, y: 0 }}
          exit={{ opacity: 0, scale: 0.95, y: 12 }}
          transition={{ type: 'spring', damping: 28, stiffness: 420 }}
          onClick={e => e.stopPropagation()}
          onDragOver={(e) => {
            e.preventDefault();
            if (!isDraggingChat) setIsDraggingChat(true);
          }}
          onDragLeave={(e) => {
            e.preventDefault();
            if (!e.currentTarget.contains(e.relatedTarget as Node)) {
              setIsDraggingChat(false);
            }
          }}
          onDrop={(e) => {
            e.preventDefault();
            setIsDraggingChat(false);
            const file = e.dataTransfer.files?.[0];
            if (file) {
              processAttachedFile(file);
            }
          }}
          style={{ position: 'relative' }} ref={sheetRef}
        >
          {/* Visual Drag Overlay */}
          {isDraggingChat && (
            <div style={{
              position: 'absolute',
              inset: 0,
              background: 'rgba(0, 122, 255, 0.1)',
              border: '2px dashed var(--accent-primary)',
              borderRadius: 20,
              zIndex: 60,
              pointerEvents: 'none',
              display: 'flex',
              flexDirection: 'column',
              alignItems: 'center',
              justifyContent: 'center',
              gap: 12,
              backdropFilter: 'blur(4px)'
            }}>
              <div style={{
                width: 52, height: 52, borderRadius: '50%',
                background: 'var(--accent-primary)',
                display: 'flex', alignItems: 'center', justifyContent: 'center',
                color: '#fff',
                boxShadow: '0 4px 16px rgba(0, 122, 255, 0.4)'
              }}>
                <FileText size={26} />
              </div>
              <span style={{ fontSize: '0.96rem', fontWeight: 600, color: 'var(--text-primary)' }}>
                Suelta el documento aquí para extraer los recordatorios
              </span>
              <span style={{ fontSize: '0.80rem', color: 'var(--text-tertiary)' }}>
                Compatible con PDF, CSV, TXT, MD y JSON
              </span>
            </div>
          )}

          {/* iOS sheet grab handle (visible en móvil) */}
          <div className="mobile-sheet-handle" style={{ display: 'none', justifyContent: 'center', paddingTop: 8, paddingBottom: 4, background: 'var(--bg-surface)' }}>
            <div style={{ width: 36, height: 4.5, borderRadius: 3, background: 'var(--text-tertiary)', opacity: 0.35 }} />
          </div>

          {/* Barra de navegación: ajustes · título · Listo */}
          <div className="sheet-navbar ai-navbar">
            <button
              type="button"
              className={`ai-navbar-icon${showSettings ? ' is-active' : ''}`}
              onClick={() => setShowSettings(!showSettings)}
              title="Ajustes de IA"
              aria-label="Ajustes de IA"
              aria-expanded={showSettings}
            >
              <Settings size={19} />
            </button>
            <div className="ai-navbar-title">
              <h3 className="sheet-navbar-title">Asistente IA</h3>
              {/* Con Gemini/OpenAI elegido pero sin clave, responde el extractor local (ver AIService.processPrompt). */}
              <span className="ai-navbar-engine">
                {config.provider !== 'auto' && config.apiKey
                  ? (config.provider === 'gemini' ? 'Google Gemini' : 'OpenAI')
                  : 'En este dispositivo'}
              </span>
            </div>
            <button type="button" className="sheet-navbar-btn is-primary" onClick={onClose}>Listo</button>
          </div>

          {/* Settings Overlay Drawer */}
          <AnimatePresence>
            {showSettings && (
              <motion.div
                initial={{ height: 0, opacity: 0 }}
                animate={{ height: 'auto', opacity: 1 }}
                exit={{ height: 0, opacity: 0 }}
                className="ai-settings"
                style={{
                  padding: '14px 18px 16px',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: 12,
                  overflow: 'hidden'
                }}
              >
                <div className="ai-settings-label">Quién entiende tus mensajes</div>
                <div className="segmented" role="radiogroup" aria-label="Motor del asistente">
                  {(['auto', 'gemini', 'openai'] as const).map(p => (
                    <button
                      key={p}
                      type="button"
                      role="radio"
                      aria-checked={tempProvider === p}
                      className={tempProvider === p ? 'is-selected' : ''}
                      onClick={() => { setTempProvider(p); setSettingsSaveError(null); }}
                    >
                      {p === 'auto' ? 'Este dispositivo' : p === 'gemini' ? 'Gemini' : 'OpenAI'}
                    </button>
                  ))}
                </div>
                {tempProvider === 'auto' && (
                  <p className="ai-settings-hint">Sin clave ni conexión: tus mensajes no salen del dispositivo.</p>
                )}

                {tempProvider !== 'auto' && (
                  <div>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 4 }}>
                      <label style={{ fontSize: '0.78rem', color: 'var(--text-secondary)' }}>
                        Clave de {tempProvider === 'gemini' ? 'Gemini' : 'OpenAI'}
                      </label>
                      {tempProvider === 'gemini' && (
                        <button
                          type="button"
                          onClick={handleTestConnection}
                          disabled={testingConnection || !tempApiKey.trim()}
                          style={{
                            background: 'var(--accent-glow)',
                            color: 'var(--accent-primary)',
                            border: '1px solid var(--accent-primary)',
                            borderRadius: 6,
                            padding: '2px 8px',
                            fontSize: '0.74rem',
                            fontWeight: 600,
                            cursor: (!tempApiKey.trim() || testingConnection) ? 'not-allowed' : 'pointer',
                            display: 'inline-flex',
                            alignItems: 'center',
                            gap: 4,
                            opacity: (!tempApiKey.trim() || testingConnection) ? 0.6 : 1
                          }}
                        >
                          {testingConnection ? (
                            <>
                              <Loader2 size={11} className="animate-spin" />
                              <span>Probando...</span>
                            </>
                          ) : (
                            <span>Probar conexión</span>
                          )}
                        </button>
                      )}
                    </div>
                    <input
                      type="password"
                      value={tempApiKey}
                      onChange={e => {
                        const val = e.target.value;
                        setTempApiKey(val);
                        setSettingsSaveError(null);
                        setTestResult(null);
                        if (val.startsWith('AIza') && tempProvider !== 'gemini') {
                          setTempProvider('gemini');
                        }
                      }}
                      placeholder={tempProvider === 'gemini' ? 'AIzaSy...' : 'sk-...'}
                      style={{
                        width: '100%',
                        padding: '8px 12px',
                        borderRadius: 8,
                        border: '1px solid var(--border-subtle)',
                        background: 'var(--bg-surface)',
                        color: 'var(--text-primary)',
                        fontSize: '0.85rem'
                      }}
                    />
                    <p style={{ margin: '6px 0 0', fontSize: '0.72rem', lineHeight: 1.4, color: 'var(--text-tertiary)' }}>
                      La clave se guarda solo en este navegador (sin cifrar) y no se sincroniza. Tus mensajes y los datos que
                      menciones se envían directamente a {tempProvider === 'gemini' ? 'Google' : 'OpenAI'}.
                    </p>
                    {testResult && (
                      <div style={{
                        marginTop: 6,
                        padding: '6px 10px',
                        borderRadius: 6,
                        fontSize: '0.78rem',
                        display: 'flex',
                        alignItems: 'center',
                        gap: 6,
                        background: testResult.ok ? 'rgba(52, 199, 89, 0.12)' : 'rgba(255, 59, 48, 0.12)',
                        color: testResult.ok ? '#34c759' : '#ff3b30',
                        border: `1px solid ${testResult.ok ? 'rgba(52, 199, 89, 0.3)' : 'rgba(255, 59, 48, 0.3)'}`
                      }}>
                        {testResult.ok ? <CheckCircle size={13} /> : <AlertCircle size={13} />}
                        <span>{testResult.message}</span>
                      </div>
                    )}
                  </div>
                )}

                {settingsSaveError && (
                  <div role="alert" style={{ fontSize: '0.78rem', color: 'var(--accent-red, #c62828)' }}>
                    {settingsSaveError}
                  </div>
                )}
                <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8, marginTop: 4 }}>
                  <button
                    onClick={() => setShowSettings(false)}
                    style={{ padding: '6px 14px', borderRadius: 8, background: 'transparent', border: 'none', color: 'var(--text-secondary)', cursor: 'pointer', fontSize: '0.85rem' }}
                  >
                    Cancelar
                  </button>
                  <button
                    onClick={handleSaveSettings}
                    style={{ padding: '6px 16px', borderRadius: 8, background: 'var(--accent-primary)', border: 'none', color: '#fff', cursor: 'pointer', fontSize: '0.85rem', fontWeight: 600 }}
                  >
                    Guardar
                  </button>
                </div>
              </motion.div>
            )}
          </AnimatePresence>

          {/* Chat Messages Area */}
          <div style={{
            flex: 1,
            overflowY: 'auto',
            padding: '20px',
            display: 'flex',
            flexDirection: 'column',
            gap: 16
          }}>
            {shownMessages.map(msg => (
              <div
                key={msg.id}
                style={{
                  display: 'flex',
                  flexDirection: 'column',
                  alignItems: msg.sender === 'user' ? 'flex-end' : 'flex-start',
                  gap: 6
                }}
              >
                <div style={{
                  display: 'flex',
                  alignItems: 'flex-start',
                  gap: 8,
                  maxWidth: '86%',
                  flexDirection: msg.sender === 'user' ? 'row-reverse' : 'row'
                }}>
                  <div style={{ display: 'flex', alignItems: 'flex-end', gap: 6 }}>
                    <div style={{
                      padding: '9px 14px',
                      borderRadius: 18,
                      background: msg.sender === 'user' ? 'var(--accent-blue, #007aff)' : 'color-mix(in srgb, var(--text-primary) 8%, transparent)',
                      color: msg.sender === 'user' ? '#ffffff' : 'var(--text-primary)',
                      fontSize: '0.94rem',
                      lineHeight: '1.42',
                      whiteSpace: 'pre-wrap',
                      wordBreak: 'break-word'
                    }}>
                      {msg.fileName && (
                        <div style={{
                          display: 'inline-flex',
                          alignItems: 'center',
                          gap: 6,
                          padding: '3px 8px',
                          borderRadius: 6,
                          background: 'rgba(255, 255, 255, 0.22)',
                          marginBottom: 6,
                          fontSize: '0.78rem',
                          fontWeight: 600,
                          color: '#ffffff'
                        }}>
                          <FileText size={12} />
                          <span>{msg.fileName}</span>
                        </div>
                      )}
                      <div>{renderInlineMarkdown(msg.text)}</div>
                    </div>

                    {msg.sender === 'assistant' && (
                      <button
                        type="button"
                        data-testid="ai-tts-btn"
                        onClick={() => toggleSpeak(msg.id, msg.text)}
                        style={{
                          background: speakingMsgId === msg.id ? 'var(--accent-primary)' : 'transparent',
                          border: 'none',
                          color: speakingMsgId === msg.id ? 'white' : 'var(--text-tertiary)',
                          borderRadius: '50%',
                          width: 28,
                          height: 28,
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'center',
                          cursor: 'pointer',
                          flexShrink: 0,
                          marginBottom: 4,
                          transition: 'transform 0.15s ease, opacity 0.15s ease, background-color 0.15s ease, border-color 0.15s ease, color 0.15s ease, box-shadow 0.15s ease'
                        }}
                        title={speakingMsgId === msg.id ? 'Detener voz' : 'Escuchar respuesta en voz alta'}
                      >
                        {speakingMsgId === msg.id ? <VolumeX size={14} /> : <Volume2 size={14} />}
                      </button>
                    )}
                  </div>
                </div>

                {/* Clarification Questions Box */}
                {msg.batch?.clarificationQuestions && msg.batch.clarificationQuestions.length > 0 && (
                  <motion.div
                    initial={{ opacity: 0, y: 4 }}
                    animate={{ opacity: 1, y: 0 }}
                    style={{
                      maxWidth: '88%',
                      marginLeft: 0,
                      background: 'rgba(0, 122, 255, 0.07)',
                      border: '1px solid rgba(0, 122, 255, 0.22)',
                      borderRadius: 14,
                      padding: '10px 14px',
                      display: 'flex',
                      flexDirection: 'column',
                      gap: 6
                    }}
                  >
                    <div style={{ display: 'flex', alignItems: 'center', gap: 6, color: 'var(--accent-primary)', fontSize: '0.80rem', fontWeight: 700 }}>
                      <HelpCircle size={15} />
                      <span>Para asegurarme y hacerlo exacto:</span>
                    </div>
                    {msg.batch.clarificationQuestions.map((q, qIdx) => (
                      <div key={qIdx} style={{ fontSize: '0.86rem', color: 'var(--text-primary)', paddingLeft: 4 }}>
                        • {q}
                      </div>
                    ))}
                  </motion.div>
                )}

                {/* Respuestas rápidas: solo en el último mensaje (las antiguas ya no tienen sentido). */}
                {msg.id === lastAssistantId && msg.batch?.suggestedReplies && msg.batch.suggestedReplies.length > 0 && (
                  <motion.div
                    initial={{ opacity: 0, y: 4 }}
                    animate={{ opacity: 1, y: 0 }}
                    style={{
                      display: 'flex',
                      flexWrap: 'wrap',
                      gap: 7,
                      maxWidth: '88%',
                      marginLeft: 0,
                      marginTop: 2
                    }}
                  >
                    {msg.batch.suggestedReplies.map((replyText, rIdx) => (
                      <button
                        key={rIdx}
                        type="button"
                        onClick={() => {
                          if (/abrir ajustes|ajustes de ia|configuraci[oó]n/i.test(replyText)) {
                            setShowSettings(true);
                            return;
                          }
                          if (/usar extractor local|extractor local/i.test(replyText)) {
                            setConfig(prev => ({ ...prev, provider: 'auto' }));
                            AIService.saveConfig({ ...config, provider: 'auto' });
                            window.dispatchEvent(new CustomEvent('show-toast', { detail: 'Modo extractor local activado' }));
                            handleSend('Organizar recordatorios');
                            return;
                          }
                          handleSend(replyText);
                        }}
                        className="ai-quick-reply"
                      >
                        {replyText}
                      </button>
                    ))}
                  </motion.div>
                )}

                {msg.batch?.workoutLog && msg.batch.workoutLog.entries.length > 0 && (
                  <WorkoutLogCard
                    log={msg.batch.workoutLog}
                    tasks={tasks}
                    lists={lists}
                    onToggle={(i) => handleToggleWorkoutEntry(msg.id, i)}
                    onApply={() => handleApplyWorkout(msg.id)}
                  />
                )}

                {/* Proposed Task Updates Card (Modify / Complete / Delete / Reschedule) */}
                {msg.batch?.taskUpdates && msg.batch.taskUpdates.length > 0 && (
                  <motion.div
                    initial={{ opacity: 0, y: 10 }}
                    animate={{ opacity: 1, y: 0 }}
                    style={{
                      width: '100%',
                      maxWidth: '88%',
                      marginLeft: 0,
                      background: 'var(--bg-card)',
                      border: '0.5px solid var(--separator)',
                      borderRadius: 14,
                      padding: '10px 14px 14px',
                      display: 'flex',
                      flexDirection: 'column',
                      gap: 8
                    }}
                  >
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', borderBottom: '0.5px solid var(--separator)', paddingBottom: 8 }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                        <div style={{ width: 24, height: 24, borderRadius: 6, background: 'var(--accent-glow)', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                          <Edit3 size={14} color="var(--accent-primary)" />
                        </div>
                        <span style={{ fontSize: '0.85rem', fontWeight: 700, color: 'var(--text-primary)' }}>
                          {msg.batch.taskUpdates.filter(u => u.selected).length} de {msg.batch.taskUpdates.length} modificaciones propuestas
                        </span>
                      </div>
                      <button
                        onClick={() => handleToggleAllTaskUpdates(msg.id)}
                        style={{ background: 'transparent', border: 'none', color: 'var(--accent-primary)', fontSize: '0.78rem', cursor: 'pointer', fontWeight: 600 }}
                      >
                        {msg.batch.taskUpdates.every(u => u.selected) ? 'Ninguno' : 'Todos'}
                      </button>
                    </div>

                    <div style={{ display: 'flex', flexDirection: 'column', gap: 8, maxHeight: 280, overflowY: 'auto' }}>
                      {msg.batch.taskUpdates.map(u => (
                        <div
                          key={u.taskId}
                          className="ai-card-row"
                          onClick={() => handleToggleTaskUpdateSelected(msg.id, u.taskId)}
                          style={{
                            display: 'flex',
                            alignItems: 'flex-start',
                            gap: 10,
                            padding: '9px 2px',
                            cursor: 'pointer'
                          }} role="checkbox" aria-checked={Boolean(u.selected)} tabIndex={0} onKeyDown={event => { if (event.key === " " || event.key === "Enter") { event.preventDefault(); event.currentTarget.click(); } }}
                        >
                          <div style={{
                            width: 20, height: 20, borderRadius: '50%',
                            border: u.selected ? '1.5px solid var(--accent-blue, #007aff)' : '1.5px solid var(--text-tertiary)',
                            background: u.selected ? 'var(--accent-blue, #007aff)' : 'transparent',
                            display: 'flex', alignItems: 'center', justifyContent: 'center',
                            flexShrink: 0,
                            marginTop: 2
                          }}>
                            {u.selected && <Check size={12} color="white" />}
                          </div>

                          <div style={{ flex: 1, minWidth: 0 }}>
                            <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                              <span style={{ fontSize: '0.88rem', fontWeight: 600, color: 'var(--text-primary)' }}>
                                {u.originalTitle}
                              </span>
                              {u.deleted && (
                                <span style={{ fontSize: '0.70rem', color: '#ff3b30', background: 'rgba(255, 59, 48, 0.12)', padding: '1px 6px', borderRadius: 4, fontWeight: 700, display: 'inline-flex', alignItems: 'center', gap: 3 }}>
                                  <Trash2 size={10} /> Eliminar
                                </span>
                              )}
                              {u.status === 'completed' && (
                                <span style={{ fontSize: '0.70rem', color: '#34c759', background: 'rgba(52, 199, 89, 0.12)', padding: '1px 6px', borderRadius: 4, fontWeight: 700, display: 'inline-flex', alignItems: 'center', gap: 3 }}>
                                  <CheckCircle2 size={10} /> Completar
                                </span>
                              )}
                              {u.price !== undefined && (
                                <span className="apple-price-pill" style={{ padding: '0 5px', fontSize: '0.70rem' }}>
                                  {formatEuro(Number(u.price))}
                                </span>
                              )}
                              {u.weightKg !== undefined && (
                                <span style={{ fontSize: '0.70rem', color: 'var(--accent-primary, #0a84ff)', background: 'rgba(10, 132, 255, 0.12)', padding: '1px 6px', borderRadius: 4, fontWeight: 700 }}>
                                  🏋️ {u.weightKg} kg {u.reps ? `× ${u.reps} reps` : ''}
                                </span>
                              )}
                              {u.newTitle && (
                                <span style={{ fontSize: '0.70rem', color: 'var(--accent-primary)', background: 'var(--accent-glow)', padding: '1px 6px', borderRadius: 4, fontWeight: 600 }}>
                                  → {u.newTitle}
                                </span>
                              )}
                              {u.listName && (
                                <span style={{ fontSize: '0.70rem', color: 'var(--text-secondary)', background: 'var(--bg-surface)', padding: '1px 6px', borderRadius: 4 }}>
                                  Mover a: {u.listName}
                                </span>
                              )}
                            </div>
                            {u.reason && (
                              <div style={{ fontSize: '0.76rem', color: 'var(--text-secondary)', marginTop: 2 }}>
                                {u.reason}
                              </div>
                            )}
                          </div>
                        </div>
                      ))}
                    </div>

                    <button
                      onClick={() => handleApplyTaskUpdates(msg.id)}
                      disabled={msg.batch.taskUpdates.filter(u => u.selected).length === 0}
                      style={{
                        width: '100%',
                        padding: '10px 16px',
                        borderRadius: 12,
                        background: 'var(--accent-primary)',
                        border: 'none',
                        color: 'white',
                        fontWeight: 650,
                        fontSize: '0.9rem',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        gap: 8,
                        cursor: msg.batch.taskUpdates.filter(u => u.selected).length === 0 ? 'not-allowed' : 'pointer',
                        opacity: msg.batch.taskUpdates.filter(u => u.selected).length === 0 ? 0.5 : 1
                      }}
                    >
                      <CheckCircle2 size={17} />
                      <span>Aplicar modificaciones ({msg.batch.taskUpdates.filter(u => u.selected).length})</span>
                    </button>
                  </motion.div>
                )}

                {/* Proposed Tasks Card Grid if batch exists */}
                {msg.batch && msg.batch.tasks && msg.batch.tasks.length > 0 && (
                  <motion.div
                    initial={{ opacity: 0, y: 10 }}
                    animate={{ opacity: 1, y: 0 }}
                    style={{
                      width: '100%',
                      maxWidth: '88%',
                      marginLeft: 0,
                      background: 'var(--bg-card)',
                      border: '0.5px solid var(--separator)',
                      borderRadius: 14,
                      padding: '10px 14px 14px',
                      display: 'flex',
                      flexDirection: 'column',
                      gap: 8
                    }}
                  >
                    {/* Con varios, cuáles se añaden; con uno solo no hay nada que elegir. */}
                    {(msg.batch.tasks.length > 1 || msg.batch.suggestedList) && <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', borderBottom: '0.5px solid var(--separator)', paddingBottom: 8 }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                        <span style={{ fontSize: '0.85rem', fontWeight: 700, color: 'var(--text-primary)' }}>
                          {msg.batch.tasks.filter(t => t.selected).length} de {msg.batch.tasks.length} elegidos
                        </span>
                        {msg.batch.suggestedList && (
                          <span style={{ fontSize: '0.75rem', background: 'var(--accent-glow)', color: 'var(--accent-primary)', padding: '2px 8px', borderRadius: 999, fontWeight: 600 }}>
                            Nueva lista: {msg.batch.suggestedList.name}
                          </span>
                        )}
                      </div>
                      <button
                        onClick={() => handleToggleAllTasks(msg.id)}
                        style={{ background: 'transparent', border: 'none', color: 'var(--accent-primary)', fontSize: '0.78rem', cursor: 'pointer', fontWeight: 600 }}
                      >
                        {msg.batch.tasks.every(t => t.selected) ? 'Ninguno' : 'Todos'}
                      </button>
                    </div>}

                    {/* Task Rows */}
                    <div style={{ display: 'flex', flexDirection: 'column', gap: 6, maxHeight: 280, overflowY: 'auto' }}>
                      {msg.batch.tasks.map(t => {
                        const several = msg.batch!.tasks.length > 1;
                        const meta = [
                          t.listName || 'Bandeja de entrada',
                          t.sectionName,
                          describeRepeat(t.cycle, t.targetCount) ? describeRepeat(t.cycle, t.targetCount).replace(/^./, c => c.toUpperCase()) : undefined,
                          t.dueDate ? (
  (() => {
    const d = new Date(t.dueDate);
    const dateStr = d.toLocaleDateString('es-ES', { weekday: 'short', day: 'numeric', month: 'short' });
    const hasTime = d.getHours() !== 12 || d.getMinutes() !== 0 || t.timeOfDay || (t.alerts && t.alerts.length > 0);
    const timeStr = `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
    return hasTime ? `${dateStr} a las ${timeStr}` : dateStr;
  })()
) : undefined,
t.alerts && t.alerts.length > 0 ? `🔔 Aviso ${t.alerts[0].time || ''}`.trim() : undefined,
                          t.timeOfDay ? (t.timeOfDay === 'morning' ? 'Por la mañana' : t.timeOfDay === 'afternoon' ? 'Por la tarde' : 'Por la noche') : undefined,
                          t.price !== undefined ? formatEuro(Number(t.price)) : undefined,
                          t.priority === 'high' ? 'Urgente' : t.priority === 'medium' ? 'Prioridad media' : undefined,
                          t.people && t.people.length > 0 ? `Con ${t.people.join(' y ')}` : undefined,
                          t.locationName ? `En ${t.locationName}` : undefined,
                        ].filter(Boolean) as string[];
                        return (
                        <div
                          key={t.id}
                          className="ai-card-row"
                          onClick={several ? () => handleToggleTaskSelected(msg.id, t.id) : undefined}
                          style={{
                            display: 'flex',
                            alignItems: 'flex-start',
                            gap: 10,
                            padding: '6px 2px',
                            cursor: several ? 'pointer' : 'default'
                          }}
                          {...(several ? { role: 'checkbox', 'aria-checked': Boolean(t.selected), tabIndex: 0, onKeyDown: (event: React.KeyboardEvent<HTMLDivElement>) => { if (event.key === ' ' || event.key === 'Enter') { event.preventDefault(); event.currentTarget.click(); } } } : {})}
                        >
                          {several && (
                            <div style={{
                              width: 20, height: 20, borderRadius: '50%',
                              border: t.selected ? '1.5px solid var(--accent-blue, #007aff)' : '1.5px solid var(--text-tertiary)',
                              background: t.selected ? 'var(--accent-blue, #007aff)' : 'transparent',
                              display: 'flex', alignItems: 'center', justifyContent: 'center',
                              flexShrink: 0, marginTop: 1
                            }}>
                              {t.selected && <Check size={12} color="white" />}
                            </div>
                          )}
                          <div style={{ flex: 1, minWidth: 0 }}>
                            <div style={{ fontSize: '0.98rem', fontWeight: 600, color: 'var(--text-primary)', lineHeight: 1.3, overflowWrap: 'anywhere' }}>
                              {t.title}
                            </div>
                            {meta.length > 0 && (
                              <div style={{ display: 'flex', flexWrap: 'wrap', gap: '2px 12px', marginTop: 3, fontSize: '0.82rem', color: 'var(--text-secondary)' }}>
                                {meta.map(item => <span key={item}>{item}</span>)}
                              </div>
                            )}
                          </div>
                        </div>
                        );
                      })}
                    </div>

                    {/* Action button */}
                    <button
                      data-testid="ai-import-all-btn"
                      onClick={() => handleImportBatch(msg.id)}
                      disabled={msg.batch.tasks.filter(t => t.selected).length === 0}
                      style={{
                        width: '100%',
                        padding: '10px 16px',
                        borderRadius: 12,
                        background: 'var(--accent-primary)',
                        border: 'none',
                        color: 'white',
                        fontWeight: 650,
                        fontSize: '0.9rem',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        gap: 8,
                        cursor: 'pointer',
                        opacity: msg.batch.tasks.filter(t => t.selected).length === 0 ? 0.5 : 1
                      }}
                    >
                      <CheckCircle2 size={17} />
                      {msg.batch.tasks[0]?.listId === 'que_he_hecho' || msg.batch.tasks[0]?.listName?.toLowerCase().includes('qué he hecho')
                        ? `Sí, apuntar e importar todo a Qué he hecho (${msg.batch.tasks.filter(t => t.selected).length})`
                        : (() => { const n = msg.batch.tasks.filter(t => t.selected).length; return msg.batch.tasks.length === 1 ? 'Añadir' : `Añadir ${n}`; })()}
                    </button>
                  </motion.div>
                )}

                {/* Interactive Grouping Action Card */}
                {msg.batch?.action?.type === 'group_tasks' && (
                  <motion.div
                    initial={{ opacity: 0, y: 10 }}
                    animate={{ opacity: 1, y: 0 }}
                    style={{
                      width: '100%',
                      maxWidth: '90%',
                      marginLeft: 0,
                      background: 'var(--bg-card)',
                      border: '1px solid var(--border-subtle)',
                      borderRadius: 16,
                      padding: '16px',
                      boxShadow: '0 4px 18px rgba(0,0,0,0.06)',
                      display: 'flex',
                      flexDirection: 'column',
                      gap: 12
                    }}
                  >
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', borderBottom: '0.5px solid var(--separator)', paddingBottom: 8 }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                        <div style={{ width: 28, height: 28, borderRadius: 8, background: 'var(--accent-glow)', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                          <Sparkles size={16} color="var(--accent-primary)" />
                        </div>
                        <span style={{ fontSize: '0.92rem', fontWeight: 700, color: 'var(--text-primary)' }}>
                          Unificar en tarea madre
                        </span>
                      </div>
                      {msg.batch.action.listName && (
                        <span style={{ fontSize: '0.76rem', background: 'var(--bg-hover)', color: 'var(--text-secondary)', padding: '3px 9px', borderRadius: 999, fontWeight: 600 }}>
                          Lista: {msg.batch.action.listName}
                        </span>
                      )}
                    </div>

                    <div>
                      <label style={{ fontSize: '0.78rem', color: 'var(--text-tertiary)', display: 'block', marginBottom: 5, fontWeight: 600 }}>
                        Título de la tarea madre:
                      </label>
                      <input
                        type="text"
                        value={msg.batch.action.parentTitle}
                        onChange={(e) => handleUpdateActionParentTitle(msg.id, e.target.value)}
                        style={{
                          width: '100%',
                          padding: '9px 12px',
                          borderRadius: 10,
                          border: '1px solid var(--border-subtle)',
                          background: 'var(--bg-surface)',
                          color: 'var(--text-primary)',
                          fontSize: '0.92rem',
                          fontWeight: 600,
                          boxSizing: 'border-box',
                          outline: 'none'
                        }}
                      />
                    </div>

                    <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                      <span style={{ fontSize: '0.78rem', color: 'var(--text-tertiary)', fontWeight: 600 }}>
                        Subtareas seleccionadas ({msg.batch.action.children.filter(c => c.selected).length} de {msg.batch.action.children.length}):
                      </span>
                      <div style={{ display: 'flex', flexDirection: 'column', gap: 6, maxHeight: 220, overflowY: 'auto' }}>
                        {msg.batch.action.children.map(child => (
                          <div
                            key={child.id}
                            onClick={() => handleToggleActionChild(msg.id, child.id)}
                            style={{
                              display: 'flex',
                              alignItems: 'center',
                              gap: 10,
                              padding: '8px 10px',
                              borderRadius: 8,
                              background: child.selected ? 'var(--bg-hover, rgba(0,0,0,0.04))' : 'transparent',
                              border: '1px solid var(--border-subtle)',
                              cursor: 'pointer',
                              opacity: child.selected ? 1 : 0.6,
                              transition: 'transform 0.15s ease, opacity 0.15s ease, background-color 0.15s ease, border-color 0.15s ease, color 0.15s ease, box-shadow 0.15s ease'
                            }} role="checkbox" aria-checked={Boolean(child.selected)} tabIndex={0} onKeyDown={event => { if (event.key === " " || event.key === "Enter") { event.preventDefault(); event.currentTarget.click(); } }}
                          >
                            <div style={{
                              width: 18, height: 18, borderRadius: 5,
                              border: `1.5px solid ${child.selected ? 'var(--accent-primary)' : 'var(--text-tertiary)'}`,
                              background: child.selected ? 'var(--accent-primary)' : 'transparent',
                              display: 'flex', alignItems: 'center', justifyContent: 'center'
                            }}>
                              {child.selected && <Check size={12} color="#fff" strokeWidth={3} />}
                            </div>
                            <span style={{ flex: 1, fontSize: '0.88rem', color: 'var(--text-primary)', fontWeight: child.selected ? 600 : 400 }}>
                              {child.title}
                            </span>
                            {child.isExisting ? (
                              <span style={{ fontSize: '0.70rem', color: 'var(--accent-primary)', background: 'var(--accent-glow)', padding: '2px 6px', borderRadius: 4, fontWeight: 600 }}>
                                Existente
                              </span>
                            ) : (
                              <span style={{ fontSize: '0.70rem', color: 'var(--text-tertiary)', background: 'var(--bg-surface)', padding: '2px 6px', borderRadius: 4 }}>
                                Nuevo
                              </span>
                            )}
                          </div>
                        ))}
                      </div>
                    </div>

                    <button
                      onClick={() => handleExecuteGroupAction(msg.id)}
                      disabled={msg.batch.action.children.filter(c => c.selected).length === 0}
                      style={{
                        width: '100%',
                        padding: '11px 16px',
                        borderRadius: 12,
                        background: 'var(--accent-primary)',
                        color: '#ffffff',
                        border: 'none',
                        fontWeight: 600,
                        fontSize: '0.92rem',
                        cursor: msg.batch.action.children.filter(c => c.selected).length === 0 ? 'not-allowed' : 'pointer',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        gap: 8,
                        opacity: msg.batch.action.children.filter(c => c.selected).length === 0 ? 0.5 : 1,
                        transition: 'opacity 0.2s'
                      }}
                    >
                      <Sparkles size={16} />
                      <span>Confirmar y unificar ({msg.batch.action.children.filter(c => c.selected).length} subtareas)</span>
                    </button>
                  </motion.div>
                )}
              </div>
            ))}

            {loading && (
              <div style={{ display: 'flex', alignItems: 'center', gap: 8, color: 'var(--text-secondary)', fontSize: '0.85rem' }}>
                <div style={{ width: 24, height: 24, borderRadius: '50%', background: 'var(--bg-surface)', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                  <Sparkles size={13} className="animate-spin" />
                </div>
                <span>Organizando recordatorios…</span>
              </div>
            )}

            <div ref={chatBottomRef} />
          </div>

          {/* Sugerencias: una fila que se desliza, con el borde desvanecido para indicar que hay más */}
          {messages.length <= 2 && (
            <div className="ai-chips">
              {[
                { label: 'Importar PDF o documento', Icon: FileText, action: 'file' },
                { label: 'Tareas que puede resolver la IA', Icon: Sparkles, action: 'send' },
                { label: 'Planificar mi semana', Icon: CalendarRange, action: 'send' },
                { label: 'Hacer la maleta de viaje', Icon: Luggage, action: 'send' },
                { label: 'Compra semanal con precios', Icon: ShoppingCart, action: 'send' },
                { label: 'Tareas de limpieza profunda', Icon: SprayCan, action: 'send' }
              ].map(chip => (
                <button
                  key={chip.label}
                  type="button"
                  className="ai-chip"
                  onClick={() => {
                    if (chip.action === 'file') fileInputRef.current?.click();
                    else handleSend(chip.label);
                  }}
                >
                  <chip.Icon size={13} strokeWidth={2.2} />
                  {chip.label}
                </button>
              ))}
            </div>
          )}

          {/* Attached File Preview Bar */}
          {isExtractingFile && (
            <div style={{
              padding: '8px 18px',
              background: 'var(--bg-elevated)',
              borderTop: '1px solid var(--border-subtle)',
              display: 'flex',
              alignItems: 'center',
              gap: 8,
              fontSize: '0.82rem',
              color: 'var(--text-secondary)'
            }}>
              <Loader2 size={15} className="animate-spin" color="var(--accent-primary)" />
              <span>Extrayendo y procesando documento...</span>
            </div>
          )}

          {attachedFile && !isExtractingFile && (
            <div style={{
              padding: '8px 18px',
              background: 'var(--bg-elevated)',
              borderTop: '1px solid var(--border-subtle)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: 10
            }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8, minWidth: 0 }}>
                <div style={{
                  width: 26, height: 26, borderRadius: 6,
                  background: 'rgba(0, 122, 255, 0.12)',
                  display: 'flex', alignItems: 'center', justifyContent: 'center'
                }}>
                  <FileText size={15} color="var(--accent-primary)" />
                </div>
                <span style={{
                  fontSize: '0.84rem',
                  fontWeight: 600,
                  color: 'var(--text-primary)',
                  overflow: 'hidden',
                  textOverflow: 'ellipsis',
                  whiteSpace: 'nowrap'
                }}>
                  {attachedFile.name}
                </span>
                <span style={{ fontSize: '0.75rem', color: 'var(--text-tertiary)', flexShrink: 0 }}>
                  ({Math.round(attachedFile.size / 1024) || 1} KB)
                </span>
              </div>
              <button
                type="button"
                onClick={() => setAttachedFile(null)}
                style={{
                  background: 'none',
                  border: 'none',
                  color: 'var(--text-tertiary)',
                  cursor: 'pointer',
                  padding: 4,
                  borderRadius: '50%',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center'
                }}
                title="Eliminar adjunto"
              >
                <X size={15} />
              </button>
            </div>
          )}

          {/* Redactor: adjuntar · campo (con dictado dentro) · enviar, como en Mensajes */}
          <div className="ai-composer">
            <input
              ref={fileInputRef}
              type="file"
              accept=".pdf,.csv,.json,.txt,.md"
              style={{ display: 'none' }}
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (file) {
                  processAttachedFile(file);
                  e.target.value = '';
                }
              }}
            />

            <button
              type="button"
              className={`ai-composer-attach${attachedFile ? ' is-active' : ''}`}
              onClick={() => fileInputRef.current?.click()}
              disabled={isExtractingFile}
              title="Adjuntar PDF, CSV o documento"
              aria-label="Adjuntar documento"
            >
              <Paperclip size={17} />
            </button>

            <div className={`ai-composer-field${isListening ? ' is-listening' : ''}`}>
              <input
                type="text"
                value={input}
                onChange={e => setInput(e.target.value)}
                onKeyDown={e => {
                  if (e.key === 'Enter' && !e.shiftKey) {
                    e.preventDefault();
                    handleSend();
                  }
                }}
                onPaste={e => {
                  const file = e.clipboardData?.files?.[0];
                  if (file) {
                    e.preventDefault();
                    processAttachedFile(file);
                  }
                }}
                aria-label="Mensaje para el asistente"
                placeholder={
                  isListening
                    ? 'Escuchando… di lo que quieras apuntar'
                    : attachedFile
                      ? 'Añade una instrucción o envía el documento'
                      : 'Habla o escribe tus recordatorios…'
                }
              />
              {speechSupported && (isListening || !input.trim()) && (
                <button
                  type="button"
                  className="ai-composer-mic"
                  onClick={toggleVoiceInput}
                  title={isListening ? 'Detener dictado' : 'Dictar'}
                  aria-label={isListening ? 'Detener dictado' : 'Dictar'}
                >
                  {isListening ? <MicOff size={17} /> : <Mic size={17} />}
                </button>
              )}
              {(input.trim() || attachedFile) && (
                <button
                  type="button"
                  className="ai-composer-send"
                  onClick={() => handleSend()}
                  disabled={loading || isExtractingFile}
                  title="Enviar"
                  aria-label="Enviar"
                >
                  <ArrowUp size={16} strokeWidth={2.6} />
                </button>
              )}
            </div>
          </div>
        </motion.div>
      </div>
    </AnimatePresence>,
    document.body
  );
}
