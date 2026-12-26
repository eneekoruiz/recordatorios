import type { CustomList, TaskItem, ListSection, AlertDef } from '../models/Task';
import { gymExercises, type WorkoutLog } from '../utils/workoutLog';
import { extractPrice } from '../utils/priceExtractor';
import { detectFormatAndParse } from '../utils/importerParser';
import { readExtendedDate } from '../utils/nlp';
import { normalizeSpokenPrompt, stripRequestFrames, isFillerOnly, asPriorityModifier, parseWeekdayPhrase, parseClockTime, timeOfDayForHour, tidyTitle, leadingInfinitive, isBareNounPhrase } from '../utils/aiPhrasing';
import { useAppStore } from '../store/useAppStore';
import { readFrequency, asksForNoRepeat, stripAddRequest, readConfirmation, readListTarget, referencesPending, inferList, describeProposal, type AssistantCycle } from '../utils/aiIntent';
import { getAccountSettings, saveAccountSettings } from '../utils/accountSettings';
import { asksWhereToStart, asksForToday, isPlainQuestion, collectToday, answerWhereToStart, answerToday, todayDigestForPrompt } from './aiPlanning';
import { understand, chatReply, avoidLoop, matchTasks, normalizeSpoken, coreOf } from './aiUnderstanding';
import { buildBatchImport, sanitizeProposedBatch, type ImportReport } from '../utils/aiBatchImport';
import type { ListType } from '../models/Task';

export interface ProposedTask {
  id: string;
  title: string;
  description?: string;
  listName?: string;
  listId?: string;
  sectionId?: string;
  sectionName?: string;
  dueDate?: string;
  timeOfDay?: 'morning' | 'afternoon' | 'night';
  price?: number;
  weightKg?: number;
  reps?: number;
  quantity?: number;
  targetCount?: number;
  currentCount?: number;
  priority?: 'none' | 'low' | 'medium' | 'high';
  cycle?: 'cycle_day' | 'cycle_week' | 'cycle_month' | 'cycle_year';
  people?: string[];
  vibe?: string;
  locationName?: string;
  mediaType?: 'series' | 'movie' | 'book' | 'music' | 'podcast' | 'other';
  mediaStatus?: 'want_to_watch' | 'in_progress' | 'completed' | 'dropped' | 'favorite';
  alerts?: AlertDef[];
  selected: boolean;
}

export interface ProposedChildTask {
  id: string;
  title: string;
  isExisting: boolean;
  selected: boolean;
  price?: number;
}

export interface ProposedGroupAction {
  type: 'group_tasks';
  parentTitle: string;
  listId?: string;
  listName?: string;
  children: ProposedChildTask[];
}

export interface ProposedTaskUpdate {
  taskId: string;
  originalTitle: string;
  newTitle?: string;
  description?: string;
  dueDate?: string;
  timeOfDay?: 'morning' | 'afternoon' | 'night';
  price?: number;
  weightKg?: number;
  reps?: number;
  listId?: string;
  listName?: string;
  sectionId?: string;
  sectionName?: string;
  priority?: 'none' | 'low' | 'medium' | 'high';
  cycle?: 'cycle_day' | 'cycle_week' | 'cycle_month' | 'cycle_year';
  status?: 'pending' | 'completed';
  mediaStatus?: 'want_to_watch' | 'in_progress' | 'completed' | 'dropped' | 'favorite';
  deleted?: boolean;
  selected: boolean;
  completedBy?: 'user' | 'ai';
  reason?: string;
}

export interface ProposedBatch {
  reply: string;
  tasks: ProposedTask[];
  taskUpdates?: ProposedTaskUpdate[];
  action?: ProposedGroupAction;
  suggestedList?: {
    name: string;
    color?: string;
    icon?: string;
    listType?: ListType;
  };
  /** Conteos de una importación en lote: líneas leídas, propuestas y duplicados. */
  importReport?: ImportReport;
  clarificationQuestions?: string[];
  suggestedReplies?: string[];
  /** «Sí»: añadir lo que se propuso en el mensaje anterior. */
  confirmPending?: boolean;
  /** «No»: descartar lo que se propuso en el mensaje anterior. */
  discardPending?: boolean;
  /** Esta propuesta corrige la anterior y la sustituye (la anterior deja de poder añadirse). */
  supersedesPending?: boolean;
  /** Entreno contado en lenguaje natural, listo para registrar serie a serie. */
  workoutLog?: WorkoutLog;
}

/** Limpia el «workoutLog» que devuelve el modelo: nada de pesos negativos, series vacías inventadas
 *  ni ejercicios sin nombre. */
export function sanitizeWorkoutLog(raw: any): WorkoutLog | undefined {
  if (!raw || !Array.isArray(raw.entries)) return undefined;
  const num = (v: any) => {
    const n = typeof v === 'string' ? parseFloat(v.replace(',', '.')) : v;
    return typeof n === 'number' && Number.isFinite(n) && n >= 0 ? n : undefined;
  };
  const entries = raw.entries
    .filter((e: any) => e && typeof e.exercise === 'string' && e.exercise.trim())
    .map((e: any) => ({
      exercise: e.exercise.trim().slice(0, 120),
      ...(typeof e.taskId === 'string' && e.taskId ? { taskId: e.taskId } : {}),
      sets: (Array.isArray(e.sets) ? e.sets : []).slice(0, 20).map((st: any) => ({
        ...(num(st?.weightKg) !== undefined ? { weightKg: num(st.weightKg) } : {}),
        ...(num(st?.reps) ? { reps: Math.round(num(st.reps)!) } : {}),
      })),
      ...(typeof e.notes === 'string' && e.notes.trim() ? { notes: e.notes.trim().slice(0, 240) } : {}),
      selected: true,
    }));
  if (entries.length === 0) return undefined;
  const date = typeof raw.date === 'string' && !Number.isNaN(new Date(raw.date).getTime()) ? raw.date : undefined;
  return { ...(date ? { date } : {}), entries };
}

export interface AIConfig {
  provider: 'auto' | 'gemini' | 'openai';
  apiKey?: string;
}

const GEMINI_ENDPOINT = 'https://generativelanguage.googleapis.com/v1beta/models';
/** Modelos por orden de preferencia y baja latencia (los modelos Flash responden en < 500ms). */
const GEMINI_MODELS = ['gemini-2.5-flash', 'gemini-2.0-flash', 'gemini-2.5-flash-lite', 'gemini-2.0-flash-lite'];

/** La clave viaja en cabecera, no en la URL (las URLs acaban en logs y en historiales de proxy). */
const geminiRequest = (model: string, apiKey: string, body: unknown, signal: AbortSignal) =>
  fetch(`${GEMINI_ENDPOINT}/${model}:generateContent`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'x-goog-api-key': apiKey },
    signal,
    body: JSON.stringify(body),
  });

export class AIService {
  public static getConfig(userId: string | null = useAppStore.getState().userId): AIConfig {
    const storeState = useAppStore.getState();
    if (userId && storeState.userId === userId && storeState?.aiConfig?.apiKey) {
      return storeState.aiConfig;
    }
    const parsed = getAccountSettings<AIConfig>(userId, 'ai-assistant', { provider: 'auto' }, {
      config: 'ai_assistant_config'
    });
    if (parsed.apiKey && (!parsed.provider || parsed.provider === 'auto') && parsed.apiKey.startsWith('AIza')) {
      parsed.provider = 'gemini';
    }
    if (parsed.apiKey && storeState?.setAiConfig && !storeState?.aiConfig?.apiKey) {
      storeState.setAiConfig(parsed);
    }
    return parsed;
  }

  public static saveConfig(config: AIConfig, userId: string | null = useAppStore.getState().userId): boolean {
    const saved = { ...config };
    if (saved.apiKey && saved.apiKey.startsWith('AIza') && saved.provider === 'auto') {
      saved.provider = 'gemini';
    }
    const ok = saveAccountSettings(userId, 'ai-assistant', saved, { config: 'ai_assistant_config' });
    const storeState = useAppStore.getState();
    if ((!userId || storeState.userId === userId) && storeState?.setAiConfig) {
      storeState.setAiConfig(saved);
    }
    return ok;
  }

  public static async testGeminiConnection(apiKey: string): Promise<{ ok: boolean; model?: string; error?: string }> {
    const trimmedKey = apiKey.trim();
    if (!trimmedKey) {
      return { ok: false, error: 'La clave de API no puede estar vacía' };
    }

    const candidateModels = GEMINI_MODELS;
    let lastError = '';

    for (const model of candidateModels) {
      const timeoutController = new AbortController();
      const timeoutId = setTimeout(() => timeoutController.abort(), 10000);
      try {
        const res = await geminiRequest(model, trimmedKey, {
          contents: [{ parts: [{ text: 'Responde estrictamente: OK' }] }]
        }, timeoutController.signal);

        if (res.ok) {
          return { ok: true, model };
        }

        const errData = await res.json().catch(() => ({}));
        const message = errData?.error?.message || `HTTP ${res.status} ${res.statusText}`;
        lastError = message;

        if (res.status === 401 || res.status === 403) {
          return { ok: false, error: `Clave no válida o sin permisos (${message})` };
        }
      } catch (err: any) {
        lastError = err?.name === 'AbortError' ? `Tiempo de espera agotado con ${model} (10s)` : (err?.message || 'Error de conexión de red');
      } finally {
        clearTimeout(timeoutId);
      }
    }

    return { ok: false, error: lastError || 'No se pudo conectar con ningún modelo de Gemini' };
  }

  /** ¿Hay un modelo de lenguaje de verdad (Gemini u OpenAI con clave)? Si no, responde el extractor local. */
  public static hasLanguageModel(): boolean {
    const config = this.getConfig();
    const apiKey = config.apiKey?.trim();
    if (!apiKey) return false;
    return config.provider === 'gemini' || config.provider === 'openai' || (config.provider === 'auto' && apiKey.startsWith('AIza'));
  }

  /**
   * Main entry point: Processes conversation and returns conversational response + proposed tasks
   */
  public static async processPrompt(
    userMessage: string,
    existingLists: CustomList[],
    conversationHistory: { role: 'user' | 'assistant'; text: string }[] = [],
    existingTasks?: Record<string, TaskItem> | TaskItem[],
    lastProposedTasks?: ProposedTask[],
    listSections?: ListSection[]
  ): Promise<ProposedBatch> {
    const batch = await this.processPromptCore(userMessage, existingLists, conversationHistory, existingTasks, lastProposedTasks, listSections);
    // Nunca la misma respuesta dos veces seguidas: si se repite, se cambia por otra salida.
    return avoidLoop(batch, conversationHistory, userMessage);
  }

  private static async processPromptCore(
    userMessage: string,
    existingLists: CustomList[],
    conversationHistory: { role: 'user' | 'assistant'; text: string }[] = [],
    existingTasks?: Record<string, TaskItem> | TaskItem[],
    lastProposedTasks?: ProposedTask[],
    listSections?: ListSection[]
  ): Promise<ProposedBatch> {
    const config = this.getConfig();
    const apiKey = config.apiKey?.trim();

    // Importación en lote (documento adjunto o líneas pegadas): determinista, sin LLM.
    // El modelo resumía y omitía líneas y el extractor no entendía la lista destino.
    const batchImport = buildBatchImport(userMessage, existingLists,
      existingTasks ? (Array.isArray(existingTasks) ? existingTasks : Object.values(existingTasks)) : Object.values(useAppStore.getState().tasks));
    if (batchImport) return batchImport;

    // «Sí», «no», «en otra lista», «cada semana mejor»… sobre lo que se acaba de proponer: se
    // resuelve aquí, igual con o sin modelo de lenguaje, para que nunca se cree una tarea nueva con
    // la propia respuesta como título.
    const pendingReply = this.answerPendingProposal(userMessage, existingLists, lastProposedTasks, existingTasks);
    if (pendingReply) return pendingReply;

    // «¿Por cuál empiezo?» / «¿Qué tengo hoy?»: se responde con los datos reales, agrupados por lista
    // y con sugerencias razonadas, igual con o sin modelo (antes salían 88 viñetas seguidas, o
    // «¿Apunto “por cuál empiezo” en la bandeja?»).
    const spoken = normalizeSpoken(userMessage);
    const st = useAppStore.getState();
    const allTasks = existingTasks ? (Array.isArray(existingTasks) ? existingTasks : Object.values(existingTasks)) : Object.values(st.tasks);
    const sections = listSections ?? st.listSections ?? [];
    if (asksWhereToStart(spoken) || asksForToday(spoken)) {
      const items = collectToday(allTasks, existingLists, sections, st.cycles);
      const answer = asksWhereToStart(spoken) ? answerWhereToStart(items) : answerToday(items);
      return { ...answer, tasks: [] };
    }

    // Lo que no es «apunta esto»: charla, quejas, «da igual», risas, consultas por fechas y
    // «ya he hecho X». Se reconoce aunque venga dictado, sin tildes o con muletillas.
    const intent = understand(userMessage);
    if (intent?.kind === 'done') {
      const done = this.answerDone(intent.what, userMessage, allTasks);
      if (done) return done;
    } else if (intent) {
      const hasModel = this.hasLanguageModel();
      const lastAssistant = [...conversationHistory].reverse().find(h => h.role === 'assistant')?.text || '';
      // Con un modelo conectado, lo que depende del contexto (quejas, «no», «¿cómo?») lo contesta él,
      // que ve la conversación; lo mecánico se responde aquí, al instante y sin gastar llamadas.
      const contextual = ['frustration', 'confused', 'vague', 'venting', 'unmotivated', 'howareyou', 'identity', 'greeting', 'capabilities', 'smalltalk', 'loneTime'].includes(intent.kind)
        || ((intent.kind === 'ack' || intent.kind === 'no') && /\?\s*$/.test(lastAssistant.trim()));
      if (!hasModel || !contextual) {
        const chat = chatReply(intent, { history: conversationHistory, tasks: allTasks, lists: existingLists, sections, cycles: st.cycles, userText: userMessage });
        if (chat) return { ...chat, tasks: [], ...(intent.kind === 'cancel' ? { discardPending: true } : {}) };
      }
    }

    // 1. External LLM via Gemini API if key is present or provider is gemini
    // OJO: un "provider" explícito (elegido en Ajustes) manda siempre — antes, cualquier clave
    // de más de 20 caracteres (o sea, casi cualquier clave real, también las de OpenAI que
    // empiezan por "sk-" y son más largas) se trataba como Gemini y "openai" nunca se alcanzaba.
    const isGemini = config.provider === 'gemini' || (config.provider === 'auto' && Boolean(apiKey) && apiKey!.startsWith('AIza'));
    if (isGemini && apiKey) {
      try {
        return await this.callGemini(userMessage, existingLists, conversationHistory, apiKey, existingTasks, listSections);
      } catch (err: any) {
        console.error('Gemini API call failed:', err);
        const localBatch = this.localSemanticExtract(userMessage, existingLists, existingTasks, lastProposedTasks, listSections);
        return {
          ...localBatch,
          reply: `⚠️ *[Aviso: No se pudo conectar con Gemini (${err.message || 'error de conexión'}). He procesado tu solicitud con el extractor local inteligente]:*\n\n${localBatch.reply}`,
          suggestedReplies: [
            ...(localBatch.suggestedReplies || []),
            'Abrir Ajustes de IA ⚙️'
          ]
        };
      }
    }

    // 2. External LLM via OpenAI API if key is present
    if (config.provider === 'openai' && apiKey) {
      try {
        return await this.callOpenAI(userMessage, existingLists, conversationHistory, apiKey, existingTasks, listSections);
      } catch (err: any) {
        console.error('OpenAI API call failed:', err);
        const localBatch = this.localSemanticExtract(userMessage, existingLists, existingTasks, lastProposedTasks, listSections);
        return {
          ...localBatch,
          reply: `⚠️ *[Aviso: No se pudo conectar con OpenAI (${err.message || 'error de conexión'}). He procesado tu solicitud con el extractor local inteligente]:*\n\n${localBatch.reply}`,
          suggestedReplies: [
            ...(localBatch.suggestedReplies || []),
            'Abrir Ajustes de IA ⚙️'
          ]
        };
      }
    }

    // 3. El proveedor elegido en Ajustes es Gemini/OpenAI pero no hay clave guardada: antes esto
    // caía en el extractor local en silencio, con la cabecera del chat mostrando igualmente
    // "Google Gemini LLM" / "OpenAI GPT" — parecía que se estaba hablando con el LLM real
    // cuando en realidad cada mensaje lo respondía el extractor de reglas.
    if ((config.provider === 'gemini' || config.provider === 'openai') && !apiKey) {
      const localBatch = this.localSemanticExtract(userMessage, existingLists, existingTasks, lastProposedTasks, listSections);
      return {
        ...localBatch,
        reply: `⚠️ *[Tienes ${config.provider === 'gemini' ? 'Gemini' : 'OpenAI'} elegido en Ajustes pero sin clave de API guardada, así que esto lo ha respondido el extractor local, no un LLM real]:*\n\n${localBatch.reply}`,
        suggestedReplies: [
          ...(localBatch.suggestedReplies || []),
          'Abrir Ajustes de IA ⚙️'
        ]
      };
    }

    // 4. Fallback: Intelligent Local Semantic Extractor (Zero-Config)
    const local = this.localSemanticExtract(userMessage, existingLists, existingTasks, lastProposedTasks, listSections);
    // Una pregunta que el extractor no sabe contestar no se convierte en recordatorio con la pregunta de título.
    if (isPlainQuestion(userMessage) && local.tasks.length > 0 && !(local.taskUpdates?.length)) {
      return {
        reply: 'Eso no sé contestártelo sin un modelo de IA conectado. Puedo decirte por dónde empezar, qué tienes hoy o qué hay en una lista; o, si querías apuntarlo, dime «apunta…».',
        tasks: [],
        suggestedReplies: ['¿Por cuál empiezo?', '¿Qué tengo hoy?', `Apunta «${userMessage.replace(/[¿?]/g, '').trim()}»`],
      };
    }
    return local;
  }

  /** «Ya he comprado el pan», «acabo de llamar al dentista»: propone marcar esa tarea como hecha. */
  private static answerDone(what: string, userMessage: string, tasks: TaskItem[]): ProposedBatch | null {
    const matches = matchTasks(what, tasks);
    if (matches.length === 1) {
      const t = matches[0];
      return {
        reply: `¡Bien! ¿Marco **«${t.title}»** como hecha?`,
        tasks: [],
        taskUpdates: [{ taskId: t.id, originalTitle: t.title, status: 'completed', selected: true, reason: 'Marcar como hecha' }],
        suggestedReplies: ['Sí'],
      };
    }
    if (matches.length > 1) {
      return {
        reply: `¿Cuál de estas has hecho?\n\n${matches.map(t => `- ${t.title}`).join('\n')}`,
        tasks: [],
        suggestedReplies: matches.map(t => `Ya he hecho «${t.title}»`),
      };
    }
    // Sin coincidencia: solo si la frase deja claro que es algo terminado se dice; si no («he
    // quedado con Ana el lunes»), sigue el camino normal y se propone apuntarlo.
    if (/^(ya|acabo de|listo|lista|hecho|hecha|terminad|tachalo|tacha|marca)\b/.test(coreOf(normalizeSpoken(userMessage)))) {
      const quoted = what.match(/«([^»]+)»/)?.[1] || what;
      return {
        reply: `No encuentro «${quoted}» entre lo pendiente. Si quieres llevar la cuenta, lo apunto como hecho hoy.`,
        tasks: [],
        suggestedReplies: [`Apunta «${quoted}» como hecho`, '¿Qué tengo hoy?'],
      };
    }
    return null;
  }

  /**
   * Respuestas a lo que se acaba de proponer y aún no se ha añadido:
   *  · «sí», «vale», «añádelo» → añadirlo; «no», «déjalo» → descartarlo;
   *  · «en otra lista» / «cambiar frecuencia» → ofrecer las opciones;
   *  · un cambio («no en la bandeja, en Care», «mejor cada semana», «a las 11») → aplicarlo a la
   *    propuesta, que se sustituye. Se reconoce aunque la frase sea larga si habla de lo propuesto
   *    («lo», «eso», «pero…») o si es corta.
   * Devuelve null si el mensaje es otra cosa (p. ej. un recordatorio nuevo).
   */
  public static answerPendingProposal(
    text: string,
    existingLists: CustomList[],
    lastProposedTasks?: ProposedTask[],
    existingTasks?: Record<string, TaskItem> | TaskItem[],
  ): ProposedBatch | null {
    const trimmed = text.trim();
    if (!trimmed || !lastProposedTasks || lastProposedTasks.length === 0) return null;
    const plural = lastProposedTasks.length > 1;
    const confirmation = readConfirmation(trimmed);
    if (confirmation === 'yes') return { reply: plural ? 'Hecho, añadidos.' : 'Hecho, añadido.', tasks: [], confirmPending: true };
    if (confirmation === 'no') return { reply: plural ? 'Vale, no los apunto.' : 'Vale, no lo apunto.', tasks: [], discardPending: true };

    const folded = trimmed.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[¿?¡!.]/g, '').trim();
    if (/^(?:en\s+)?otra\s+lista$|^cambiar(?:\s+de)?\s+lista$|^en\s+que\s+lista$/.test(folded)) {
      const tasksArray = existingTasks ? (Array.isArray(existingTasks) ? existingTasks : Object.values(existingTasks)) : [];
      const guess = inferList(lastProposedTasks[0].title, existingLists, tasksArray);
      const names = [
        ...(guess ? [guess.list.name] : []),
        ...existingLists.filter(l => l.name && !l.isFolder && !l.smartFilter && !/^(?:que_he_hecho|biblioteca)/.test(l.id)).map(l => l.name),
        'Bandeja de entrada',
      ].filter((name, i, all) => all.indexOf(name) === i && name !== lastProposedTasks[0].listName).slice(0, 6);
      return { reply: '¿En qué lista?', tasks: [], suggestedReplies: names.map(name => `En ${name}`) };
    }
    if (/^(?:cambiar|otra)\s+frecuencia$|^cada\s+cuanto$|^cambiar\s+la\s+repeticion$/.test(folded)) {
      return { reply: '¿Cada cuánto?', tasks: [], suggestedReplies: ['Cada día', 'Cada semana', 'Cada mes', 'Una sola vez'] };
    }

    const wordCount = trimmed.split(/\s+/).length;
    const opener = /^¿?(?:y\s+si|qu[ée]\s+tal\s+si|mejor|y\s+mejor|no,?\s+|pero\b|c[áa]mbia(?:lo|la)?\b|c[áa]mbiale|p[áa]sa(?:lo|la)|mu[ée]ve(?:lo|la)|m[ée]te(?:lo|la)|pon(?:lo|la)\b|en\s+(?:la\s+lista\s+)?(?:de\s+)?\S+$|cada\s+|una\s+sola\s+vez)/i.test(trimmed);
    const looksLikeNewTask = /\b(recu[ée]rdame|ap[úu]ntame|a[ñn]ade\s+(?:un|una|otro|otra)|tengo\s+que|hay\s+que|debo|comprar)\b/i.test(trimmed) && !referencesPending(trimmed);
    if (looksLikeNewTask) return null;
    if (!(opener || referencesPending(trimmed) || wordCount <= 6)) return null;
    return this.tryApplyCorrection(trimmed, lastProposedTasks, existingLists);
  }

  /**
   * Aplica una corrección de última hora ("¿y si mejor a las 11?", "mejor el jueves",
   * "ponle 5€", "cámbialo a la lista Compra") sobre lo que se acaba de proponer (todavía sin
   * confirmar), en vez de tratarla como una tarea nueva. Reconoce hora, fecha (relativa o día
   * de la semana), precio, lista y título; si no reconoce ningún cambio, devuelve null y el
   * llamador decide qué hacer (normalmente, pedir que se reformule).
   */
  private static tryApplyCorrection(
    text: string,
    lastProposedTasks: ProposedTask[],
    existingLists: CustomList[]
  ): ProposedBatch | null {
    let newTimeString: string | undefined;
    let newTimeOfDay: 'morning' | 'afternoon' | 'night' | undefined;
    let newDueDate: Date | undefined;
    let newPrice: number | undefined;
    let newTitle: string | undefined;
    let newListId: string | undefined;
    let newListName: string | undefined;
    const changeDescriptions: string[] = [];

    const timeMatch = text.match(/\b(?:a\s+las?|a\s+la)\s+([0-1]?[0-9]|2[0-3])(?::([0-5][0-9]))?\s*(am|pm|h)?/i);
    if (timeMatch) {
      let hour = parseInt(timeMatch[1], 10);
      const min = timeMatch[2] ? parseInt(timeMatch[2], 10) : 0;
      const meridian = timeMatch[3]?.toLowerCase();
      if (meridian === 'pm' && hour < 12) hour += 12;
      if (meridian === 'am' && hour === 12) hour = 0;
      newTimeString = `${hour.toString().padStart(2, '0')}:${min.toString().padStart(2, '0')}`;
      newTimeOfDay = hour >= 6 && hour < 14 ? 'morning' : hour >= 14 && hour < 20 ? 'afternoon' : 'night';
      changeDescriptions.push(`hora: ${newTimeString}`);
    }

    const now = new Date();
    // Sin acentos e indexados como Date.getDay() (0 = domingo ... 6 = sábado).
    const weekdayNamesNorm = ['domingo', 'lunes', 'martes', 'miercoles', 'jueves', 'viernes', 'sabado'];
    const weekdayMatch = text.match(/\b(domingo|lunes|martes|mi[ée]rcoles|jueves|viernes|s[áa]bado)\b/i);
    if (/\bpasado\s+mañana\b/i.test(text)) {
      newDueDate = new Date(now.getTime() + 2 * 24 * 60 * 60 * 1000);
      changeDescriptions.push('fecha: pasado mañana');
    } else if (/\bmañana\b/i.test(text) && !/\bpor\s+la\s+mañana\b/i.test(text)) {
      newDueDate = new Date(now.getTime() + 24 * 60 * 60 * 1000);
      changeDescriptions.push('fecha: mañana');
    } else if (/\bhoy\b/i.test(text)) {
      newDueDate = new Date(now);
      changeDescriptions.push('fecha: hoy');
    } else if (/\b(este\s+)?fin\s+de\s+semana\b/i.test(text)) {
      const day = now.getDay();
      const diff = day === 6 ? 7 : (6 - day);
      newDueDate = new Date(now.getTime() + diff * 24 * 60 * 60 * 1000);
      changeDescriptions.push('fecha: fin de semana');
    } else if (weekdayMatch) {
      const normalizedWeekday = weekdayMatch[1].toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');
      const targetDow = weekdayNamesNorm.indexOf(normalizedWeekday);
      if (targetDow >= 0) {
        const currentDow = now.getDay();
        let diff = targetDow - currentDow;
        if (diff <= 0) diff += 7;
        newDueDate = new Date(now.getTime() + diff * 24 * 60 * 60 * 1000);
        changeDescriptions.push(`fecha: ${weekdayMatch[1]}`);
      }
    }

    const priceMatch = extractPrice(text, false);
    if (priceMatch && priceMatch.price > 0) {
      newPrice = priceMatch.price;
      changeDescriptions.push(`precio: ${newPrice}€`);
    }

    // Lista pedida, descartando las mencionadas en negativo («no en la bandeja, en Care»).
    const listTarget = readListTarget(text, existingLists);
    if (listTarget) {
      newListId = listTarget.id;
      newListName = listTarget.name;
      changeDescriptions.push(`lista: ${listTarget.name}`);
    }

    // Frecuencia: «mejor cada semana», «una vez al mes», «una sola vez».
    let newCycle: AssistantCycle | null | undefined;
    let newTargetCount: number | undefined;
    const frequency = readFrequency(text);
    if (frequency) {
      newCycle = frequency.cycle;
      newTargetCount = frequency.targetCount;
      changeDescriptions.push('frecuencia');
    } else if (asksForNoRepeat(text)) {
      newCycle = null;
      changeDescriptions.push('sin repetición');
    }

    const titleMatch = text.match(/(?:que\s+se\s+llame|c[áa]mbiale\s+el\s+(?:nombre|t[íi]tulo)\s+a|renómbral[oa]\s+a|mejor\s+(?:que\s+)?ponle)\s+["']?([^"'.\n]+)["']?/i);
    if (titleMatch && titleMatch[1]) {
      newTitle = titleMatch[1].trim();
      changeDescriptions.push(`título: ${newTitle}`);
    }

    if (changeDescriptions.length === 0) return null;

    const updatedTasks: ProposedTask[] = lastProposedTasks.map((t, i) => {
      const clone: ProposedTask = { ...t, id: `ai_task_${Date.now()}_${i}` };
      if (newTimeString) {
        const base = clone.dueDate ? new Date(clone.dueDate) : new Date();
        const [h, m] = newTimeString.split(':').map(Number);
        base.setHours(h, m, 0, 0);
        clone.dueDate = base.toISOString();
        clone.timeOfDay = newTimeOfDay;
      }
      if (newDueDate) {
        const combined = new Date(newDueDate);
        if (clone.dueDate) {
          const prevTime = new Date(clone.dueDate);
          combined.setHours(prevTime.getHours(), prevTime.getMinutes(), 0, 0);
        } else {
          combined.setHours(12, 0, 0, 0);
        }
        clone.dueDate = combined.toISOString();
      }
      if (newPrice !== undefined) clone.price = newPrice;
      if (newTitle) clone.title = newTitle;
      if (newListId) {
        clone.listId = newListId;
        clone.listName = newListName;
        clone.sectionId = undefined;
        clone.sectionName = undefined;
      }
      if (newCycle !== undefined) {
        clone.cycle = newCycle ?? undefined;
        clone.targetCount = newCycle ? newTargetCount : undefined;
      }
      return clone;
    });

    return {
      reply: `Cambiado. ${describeProposal(updatedTasks)}`,
      tasks: updatedTasks,
      supersedesPending: true,
      suggestedReplies: updatedTasks.length === 1 ? ['Sí', 'En otra lista', 'Cambiar frecuencia'] : ['Sí, todos', 'En otra lista'],
    };
  }

  /**
   * Local Semantic Extractor (Zero-Config, runs 100% locally and offline)
   */
  public static localSemanticExtract(
    text: string,
    existingLists: CustomList[],
    existingTasks?: Record<string, TaskItem> | TaskItem[],
    lastProposedTasks?: ProposedTask[],
    listSections?: ListSection[]
  ): ProposedBatch {
    const trimmed = text.trim();
    if (!trimmed) {
      return {
        reply: 'Hola, ¿en qué puedo ayudarte hoy? Puedes contarme cómo ha ido tu día, pedirme que organice tus recordatorios o planificar la semana.',
        tasks: []
      };
    }

    const tasksArray: TaskItem[] = existingTasks
      ? (Array.isArray(existingTasks) ? existingTasks : Object.values(existingTasks))
      : [];

    // 0.-1 Respuestas a la propuesta anterior (sí, no, cambios): ver answerPendingProposal.
    const pendingReply = this.answerPendingProposal(trimmed, existingLists, lastProposedTasks, tasksArray);
    if (pendingReply) return pendingReply;

    // 0. Intent: Saludo general o pregunta sobre capacidades (NO añadir recordatorios ciegamente)
    const normalizedGreeting = trimmed.replace(/^[¡¿\s]+/, '');
    const isGreetingOrHelp = /^(hola|buenas|buenos\s+d[íi]as|buenas\s+tardes|buenas\s+noches|qu[ée]\s+tal|c[óo]mo\s+est[áa]s|qu[ée]\s+puedes\s+hacer|qui[ée]n\s+eres|ayuda|ay[úu]dame|help)\b/i.test(normalizedGreeting) &&
      !/(?:apunta|crea|a[ñn]ade|recu[ée]rdame|compra|marca|borra|elimina|pon|haz)\b/i.test(trimmed);
    if (isGreetingOrHelp) {
      return {
        reply: `Hola. Dime qué tienes que hacer y lo apunto: «hacerme las cejas una vez al mes», «llamar al dentista mañana a las 10», «comprar pan y leche». Antes de crear nada te digo qué voy a apuntar y dónde.

También puedo marcar algo como hecho («marca hecha la leche»), cambiarlo («pon 3,50 € al pan»), borrarlo, decirte qué tienes hoy o leer un PDF o CSV.`,
        tasks: [],
        suggestedReplies: [
          '¿Qué tareas tengo para hoy?',
          'Planificar mi semana',
          'Compra semanal con precios'
        ]
      };
    }

    // 0.05 Intent: Consulta y delegación de tareas técnicas automáticas de la IA
    const isAiAutomationTasksIntent = /(?:qu[ée]\s+tareas\s+(?:puedes\s+hacer|autom[áa]ticas|tienes|hace\s+la\s+ia)|tareas\s+que\s+la\s+ia\s+puede|automatizaciones|delegar\s+a\s+ia|ejecutar\s+mantenimiento|mantenimiento\s+(?:mensual|t[ée]cnico|de\s+ia)|tareas\s+mensuales\s+de\s+ia)/i.test(trimmed);
    if (isAiAutomationTasksIntent && tasksArray.length > 0) {
      const technicalTasks = tasksArray.filter(t => !t.deleted_at && (
        t.canAiExecute ||
        /winget\b|upgrade\s+all|cach[eé]|temporales|temp\b|egela|moodle|dependabot/i.test(`${t.title} ${t.description || ''}`)
      ));

      const doneByAi = technicalTasks.filter(t => t.status === 'completed' && t.completedBy === 'ai');
      const doneByUser = technicalTasks.filter(t => t.status === 'completed' && t.completedBy !== 'ai');
      const pending = technicalTasks.filter(t => t.status !== 'completed');

      let reply = '🤖 **Balance de tareas técnicas y automatizaciones de IA:**\n\n';
      if (pending.length > 0) {
        reply += `⚡ **Pendientes que puedo hacer por ti ahora (${pending.length}):**\n`;
        pending.forEach(t => {
          reply += `• **${t.title}**\n`;
        });
        reply += '\nPuedes pulsar abajo para que las ejecute y las marque como hechas por la IA.';
      } else {
        reply += '✅ ¡Todo el mantenimiento técnico está al día! No tienes tareas de IA pendientes este mes.\n';
      }

      if (doneByAi.length > 0) {
        reply += `\n\n🤖 **Hechas por la IA este mes (${doneByAi.length}):**\n`;
        doneByAi.forEach(t => {
          reply += `• ${t.title}\n`;
        });
      }

      if (doneByUser.length > 0) {
        reply += `\n\n👤 **Completadas manualmente por ti (${doneByUser.length}):**\n`;
        doneByUser.forEach(t => {
          reply += `• ${t.title}\n`;
        });
      }

      const taskUpdates: ProposedTaskUpdate[] = pending.map(t => ({
        taskId: t.id,
        originalTitle: t.title,
        status: 'completed',
        selected: true,
        completedBy: 'ai',
        reason: 'Automatizado y completado por la IA'
      }));

      return {
        reply,
        tasks: [],
        taskUpdates: taskUpdates.length > 0 ? taskUpdates : undefined,
        suggestedReplies: [
          '¿Qué tareas tengo para hoy?',
          'Planificar mi semana'
        ]
      };
    }

    // 0.1 Intent: Modificar / Completar / Eliminar tarea existente de forma inteligente
    const isCompleteIntent = trimmed.match(/(?:marca(?:r)?\s+(?:como\s+)?(?:hech[ao]|completad[ao]|terminad[ao])|completa(?:r)?|termina(?:r)?|ya\s+(?:hice|termin[ée]))\s+(?:el|la|los|las|mi)?\s*(.+)/i);
    const isDeleteIntent = trimmed.match(/(?:borra(?:r)?|elimina(?:r)?|quita(?:r)?)\s+(?:el|la|los|las|recordatorio|tarea)?\s*(.+)/i);
    const isPriceUpdateIntent = trimmed.match(/(?:cambia(?:r)?|pon(?:le)?|actualiza(?:r)?)\s+(?:el\s+precio\s+de\s+|precio\s+a\s+)?(.+?)\s+(?:a|por)\s+(\d+(?:[.,]\d+)?\s*€?)/i);

    if ((isCompleteIntent || isDeleteIntent || isPriceUpdateIntent) && tasksArray.length > 0) {
      if (isCompleteIntent && isCompleteIntent[1]) {
        const rawQuery = isCompleteIntent[1].trim().toLowerCase().replace(/[.,;]$/, '');
        const weightMatch = rawQuery.match(/(?:con\s+)?(\d+(?:[.,]\d+)?)\s*(?:kg|kilos|kilo)\b/i);
        const repsMatch = rawQuery.match(/(?:a\s+|x\s*|por\s*)(\d+)\s*(?:reps?|repeticiones)?\b/i);
        const cleanQuery = rawQuery
          .replace(/(?:con\s+)?\d+(?:[.,]\d+)?\s*(?:kg|kilos|kilo)\b/gi, '')
          .replace(/(?:a\s+|x\s*|por\s*)\d+\s*(?:reps?|repeticiones)?\b/gi, '')
          .trim();
        const queryToMatch = cleanQuery || rawQuery;
        const matched = tasksArray.find(t => !t.deleted_at && t.status !== 'completed' && (
          t.title.toLowerCase().includes(queryToMatch) || queryToMatch.includes(t.title.toLowerCase())
        ));
        if (matched) {
          const weightKg = weightMatch ? parseFloat(weightMatch[1].replace(',', '.')) : undefined;
          const reps = repsMatch ? parseInt(repsMatch[1], 10) : undefined;
          const hasWeight = weightKg !== undefined && !isNaN(weightKg) && weightKg > 0;
          return {
            reply: hasWeight
              ? `He preparado para marcar **"${matched.title}"** como completada con **${weightKg} kg**${reps ? ` × ${reps} reps` : ''}.`
              : `He preparado la modificación para marcar como completada la tarea **"${matched.title}"**. Puedes confirmarla abajo:`,
            tasks: [],
            taskUpdates: [{
              taskId: matched.id,
              originalTitle: matched.title,
              status: 'completed',
              weightKg: hasWeight ? weightKg : undefined,
              reps: hasWeight ? (reps || matched.targetCount || 10) : undefined,
              selected: true,
              reason: hasWeight ? `Completar y registrar ${weightKg} kg` : 'Marcar como completada'
            }]
          };
        }
      }

      if (isDeleteIntent && isDeleteIntent[1]) {
        const query = isDeleteIntent[1].trim().toLowerCase().replace(/[.,;]$/, '');
        const matched = tasksArray.find(t => !t.deleted_at && (
          t.title.toLowerCase().includes(query) || query.includes(t.title.toLowerCase())
        ));
        if (matched) {
          return {
            reply: `He preparado la acción para eliminar el recordatorio **"${matched.title}"**. Confirma la modificación abajo:`,
            tasks: [],
            taskUpdates: [{
              taskId: matched.id,
              originalTitle: matched.title,
              deleted: true,
              selected: true,
              reason: 'Eliminar recordatorio'
            }]
          };
        }
      }

      if (isPriceUpdateIntent && isPriceUpdateIntent[1] && isPriceUpdateIntent[2]) {
        const query = isPriceUpdateIntent[1].trim().toLowerCase();
        const priceVal = parseFloat(isPriceUpdateIntent[2].replace(',', '.').replace('€', '').trim());
        const matched = tasksArray.find(t => !t.deleted_at && (
          t.title.toLowerCase().includes(query) || query.includes(t.title.toLowerCase())
        ));
        if (matched && !isNaN(priceVal)) {
          return {
            reply: `He preparado la actualización de precio para **"${matched.title}"** a **${priceVal.toFixed(2)} €**:`,
            tasks: [],
            taskUpdates: [{
              taskId: matched.id,
              originalTitle: matched.title,
              price: priceVal,
              selected: true,
              reason: `Actualizar precio a ${priceVal.toFixed(2)} €`
            }]
          };
        }
      }
    }

    // 1. Intent: Unificar o agrupar recordatorios en una tarea madre
    const isUnifyIntent = /\b(unifica|unificar|agrupa|agrupar|junta|juntar|tarea madre|subtareas)\b/i.test(trimmed);
    if (isUnifyIntent) {
      let targetList = existingLists.find(l => {
        const pattern = new RegExp(`\\b(?:en\\s+(?:la\\s+)?lista\\s+(?:de\\s+)?|en\\s+)${l.name}\\b`, 'i');
        return pattern.test(trimmed) || new RegExp(`\\b${l.name}\\b`, 'i').test(trimmed);
      });

      let parentTitle = 'Productos agrupados';
      const motherMatch = trimmed.match(/(?:en una tarea madre|en la tarea madre|en una tarea principal|en la tarea principal|como subtareas de|bajo la tarea madre|bajo la tarea)\s+(?:que sea\s+|llamada\s+|de\s+)?["']?([^"'.\n]+)["']?/i)
        || trimmed.match(/(?:tarea madre|tarea principal)\s+(?:que sea\s+|llamada\s+|de\s+)?["']?([^"'.\n]+)["']?/i);
      if (motherMatch && motherMatch[1]) {
        parentTitle = motherMatch[1].trim().replace(/[.,;]$/, '');
      }

      const candidateItems: string[] = [];
      const itemsMatch = trimmed.match(/(?:donde pone|los productos donde pone|las tareas donde pone|los recordatorios donde pone|los productos|las tareas|los recordatorios)\s+([\s\S]+?)(?:,\s*unif[íi]calos|,\s*agrup|,\s*j[úu]ntalos|\s+unif[íi]calos|\s+agrup|\s+j[úu]ntalos|\s+en una tarea|\s+en la tarea|\.|$)/i);
      if (itemsMatch && itemsMatch[1]) {
        const rawList = itemsMatch[1];
        rawList.split(/(?:,(?!\d)\s*|\s+y\s+)/i).forEach(item => {
          const cleaned = item.trim().replace(/^(?:el|la|los|las|un|una|donde pone)\s+/i, '').trim();
          if (cleaned && cleaned.length >= 2 && !/^(unifica|unifícalos|agrupa|todos|productos)$/i.test(cleaned)) {
            candidateItems.push(cleaned);
          }
        });
      }

      if (candidateItems.length === 0) {
        const parts = trimmed.split(/,(?!\d)/);
        if (parts.length > 1) {
          parts.forEach(p => {
            const c = p.trim().replace(/^(?:el|la|los|las|un|una|donde pone)\s+/i, '').trim();
            if (c && c.length >= 2 && !/^(unifica|unifícalos|agrupa|todos|en la lista)$/i.test(c)) {
              candidateItems.push(c);
            }
          });
        }
      }

      const listTasks = targetList
        ? tasksArray.filter(t => t.categoryId === targetList.id && !t.deleted_at)
        : tasksArray.filter(t => !t.deleted_at);

      const children: ProposedChildTask[] = [];
      candidateItems.forEach(cand => {
        const candLower = cand.toLowerCase();
        const matched = listTasks.find(t =>
          (t.title || '').toLowerCase().includes(candLower) ||
          candLower.includes((t.title || '').toLowerCase())
        );

        if (matched) {
          if (!children.some(c => c.id === matched.id)) {
            children.push({
              id: matched.id,
              title: matched.title,
              isExisting: true,
              selected: true,
              price: matched.price
            });
          }
        } else {
          children.push({
            id: `ai_child_${Date.now()}_${children.length}`,
            title: cand.charAt(0).toUpperCase() + cand.slice(1),
            isExisting: false,
            selected: true
          });
        }
      });

      if (children.length > 0) {
        const parentTitleFormatted = parentTitle.charAt(0).toUpperCase() + parentTitle.slice(1);
        const listNameStr = targetList ? targetList.name : 'tu lista';
        return {
          reply: `He encontrado y preparado ${children.length} productos en la lista **${listNameStr}** para unificarlos bajo la nueva tarea madre **"${parentTitleFormatted}"**. Puedes revisar la selección y confirmar abajo:`,
          tasks: [],
          action: {
            type: 'group_tasks',
            parentTitle: parentTitleFormatted,
            listId: targetList ? targetList.id : undefined,
            listName: targetList ? targetList.name : undefined,
            children
          }
        };
      }
    }

    // 1.5. Intent: Consulta sobre lo que se ha hecho / tareas completadas
    const isQueryCompleted = /\b(qu[ée]\s+(?:(?:tareas|cosas|recordatorios)\s+)?(?:he\s+hecho|hice|he\s+completado|complet[ée]|he\s+terminado|termin[ée])|cosas\s+(?:que\s+he\s+hecho|completadas)|tareas\s+(?:completadas|hechas|terminadas)|recordatorios\s+(?:completados|hechos|terminados))\b/i.test(trimmed);
    if (isQueryCompleted && tasksArray.length > 0) {
      const completedTasks = tasksArray.filter(t => !t.deleted_at && (t.status === 'completed' || (t.completionHistory && t.completionHistory.length > 0)));
      if (completedTasks.length === 0) {
        return {
          reply: 'Aún no tienes recordatorios marcados como completados en tu historial reciente. ¡Ánimo con la jornada!',
          tasks: []
        };
      }
      const bullets = completedTasks.slice(0, 10).map(t => {
        const listName = existingLists.find(l => l.id === t.categoryId)?.name;
        const sec = listSections?.find(s => s.id === t.sectionId);
        const meta = [listName, sec?.name].filter(Boolean).join(' › ');
        return `- ✅ **${t.title}**${meta ? ` (${meta})` : ''}`;
      }).join('\n');
      return {
        reply: `✨ **Has completado ${completedTasks.length} recordatorio${completedTasks.length === 1 ? '' : 's'}**:\n\n${bullets}${completedTasks.length > 10 ? `\n...y ${completedTasks.length - 10} más en el historial.` : ''}\n\n¡Gran trabajo! Cada paso cuenta. 🎉`,
        tasks: []
      };
    }

    // 1.8. Intent: Consulta o conversación sobre Biblioteca de Vida / Recuerda
    const isLibraryCreationVerb = /\b(apunta|anota|guarda|agrega|a[ñn]ade|crea|recu[ée]rdame|pon(?:me)?)\b/i.test(trimmed);
    const isQueryLifeLibrary = !isLibraryCreationVerb &&
      /\b(biblioteca(?: de vida)?|pel[íi]culas?|series?|m[úu]sica|cancion(?:es)?|apellidos?|libros?|recuerda)\b/i.test(trimmed) &&
      /\b(qu[ée]|cu[áa]l(?:es)?|tengo|hay|muestra|mu[ée]strame|dime|recomiend|para qu[ée] sirve|sirve|apuntad[ao]s?|guardad[ao]s?)\b/i.test(trimmed);
    if (isQueryLifeLibrary) {
      const libList = existingLists.find(l => 
        l.id === 'biblioteca_vida' || 
        l.id === 'biblioteca' || 
        (l.name || '').toLowerCase().includes('biblioteca') || 
        (l.name || '').toLowerCase().includes('recuerda')
      );
      const libTasks = tasksArray.filter(t => !t.deleted_at && (
        (libList && t.categoryId === libList.id) ||
        Boolean(t.mediaType) ||
        (listSections && listSections.some(s => s.id === t.sectionId && (s.listId === libList?.id || s.name.toLowerCase().includes('pel') || s.name.toLowerCase().includes('ser') || s.name.toLowerCase().includes('mus') || s.name.toLowerCase().includes('apel'))))
      ));

      const normLower = trimmed.toLowerCase();
      let filtered = libTasks;
      let categorySubject = 'tu Biblioteca de vida';

      if (normLower.includes('pelicula') || normLower.includes('película')) {
        filtered = libTasks.filter(t => t.mediaType === 'movie' || (listSections?.find(s => s.id === t.sectionId)?.name || '').toLowerCase().includes('pel'));
        categorySubject = 'Películas';
      } else if (normLower.includes('serie')) {
        filtered = libTasks.filter(t => t.mediaType === 'series' || (listSections?.find(s => s.id === t.sectionId)?.name || '').toLowerCase().includes('ser'));
        categorySubject = 'Series';
      } else if (normLower.includes('musica') || normLower.includes('música') || normLower.includes('cancion') || normLower.includes('canción')) {
        filtered = libTasks.filter(t => t.mediaType === 'music' || (listSections?.find(s => s.id === t.sectionId)?.name || '').toLowerCase().includes('mus'));
        categorySubject = 'Música';
      } else if (normLower.includes('apellido')) {
        filtered = libTasks.filter(t => (listSections?.find(s => s.id === t.sectionId)?.name || '').toLowerCase().includes('apel') || t.title.toLowerCase().includes('apellido'));
        categorySubject = 'Apellidos';
      } else if (normLower.includes('libro')) {
        filtered = libTasks.filter(t => t.mediaType === 'book' || (listSections?.find(s => s.id === t.sectionId)?.name || '').toLowerCase().includes('lib'));
        categorySubject = 'Libros';
      }

      if (normLower.includes('para que sirve') || normLower.includes('para qué sirve')) {
        return {
          reply: '📚 **Tu Biblioteca de vida** es tu repositorio personal para todas las cosas que quieres recordar y conservar: películas y series pendientes o vistas, música que te han recomendado, lecturas, citas y curiosidades como apellidos o notas familiares. Está organizada por secciones para que puedas guardar estados (visto/por ver), valoraciones de estrellas y notas privadas.',
          tasks: []
        };
      }

      if (filtered.length === 0) {
        return {
          reply: `En la sección de **${categorySubject}** no tienes elementos anotados todavía. Puedes decirme por ejemplo *"Apunta la película Interstellar"* o *"Guarda el apellido García"* y lo organizaré directamente en tu biblioteca.`,
          tasks: []
        };
      }

      const bullets = filtered.slice(0, 12).map(t => {
        const sec = listSections?.find(s => s.id === t.sectionId);
        const statusIcon = t.mediaStatus === 'completed' || t.status === 'completed' ? '✅ Vista' : t.mediaStatus === 'favorite' ? '⭐ Favorita' : '⏳ Pendiente';
        const ratingStr = t.mediaRating ? ` [${t.mediaRating}★]` : '';
        const notesStr = (t.notes || t.description) ? ` — "${(t.notes || t.description || '').slice(0, 50)}"` : '';
        return `- **${t.title}** (${statusIcon}${ratingStr}${sec ? `, en ${sec.name}` : ''})${notesStr}`;
      }).join('\n');

      return {
        reply: `🎬 **En ${categorySubject} tienes ${filtered.length} elemento${filtered.length === 1 ? '' : 's'}**:\n\n${bullets}${filtered.length > 12 ? `\n...y ${filtered.length - 12} más.` : ''}\n\n¿Quieres que marquemos alguno como visto, añadamos una valoración o apuntemos uno nuevo?`,
        tasks: []
      };
    }

    // 2. Intent: Consulta sobre tareas de hoy
    const normalized = trimmed.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
    const isQueryToday = (normalized.includes('que') || normalized.includes('cuales')) &&
                         (normalized.includes('tarea') || normalized.includes('tengo') || normalized.includes('hay') || normalized.includes('queda')) &&
                         normalized.includes('hoy');
    if (isQueryToday && tasksArray.length > 0) {
      const today = new Date().toDateString();
      const todayPending = tasksArray.filter(t => {
        if (t.deleted_at || t.status === 'completed') return false;
        if (t.cycle_id === 'cycle_day' || t.cycle_id === 'day') return true;
        if (t.dueDate) {
          return new Date(t.dueDate).toDateString() === today;
        }
        return false;
      });

      if (todayPending.length === 0) {
        return {
          reply: '🎉 ¡Enhorabuena! No tienes tareas pendientes programadas para hoy. Todo está al día.',
          tasks: []
        };
      }

      const listBullets = todayPending.map(t => `- **${t.title}**${t.duration ? ` (~${t.duration} min)` : ''}${t.price ? ` · ${t.price} €` : ''}`).join('\n');
      return {
        reply: `Para hoy tienes **${todayPending.length} recordatorio${todayPending.length === 1 ? '' : 's'} pendiente${todayPending.length === 1 ? '' : 's'}**:\n\n${listBullets}\n\n¿Quieres que organice algo más o empecemos por alguno?`,
        tasks: []
      };
    }

    // 3. Intent: Consulta sobre una lista concreta (ej. Compra)
    const isQueryList = trimmed.match(/\b(?:qué\s+(?:tengo|hay|queda)|cuánto\s+(?:cuesta|queda))\s+(?:en\s+(?:la\s+)?lista\s+(?:de\s+)?|en\s+)([\w\s]+)/i);
    if (isQueryList && tasksArray.length > 0) {
      const queryListName = isQueryList[1].trim();
      const matchedList = existingLists.find(l => l.name.toLowerCase().includes(queryListName.toLowerCase()));
      if (matchedList) {
        const pendingInList = tasksArray.filter(t => t.categoryId === matchedList.id && !t.deleted_at && t.status !== 'completed');
        const completedInList = tasksArray.filter(t => t.categoryId === matchedList.id && !t.deleted_at && t.status === 'completed');
        const pendingTotal = pendingInList.reduce((sum, t) => sum + (t.price ? Number(t.price) * (t.quantity || 1) : 0), 0);
        const completedTotal = completedInList.reduce((sum, t) => sum + (t.price ? Number(t.price) * (t.quantity || 1) : 0), 0);

        if (pendingInList.length === 0) {
          return {
            reply: `En la lista **${matchedList.name}** no tienes recordatorios pendientes actualmente.`,
            tasks: []
          };
        }

        const itemsPreview = pendingInList.slice(0, 10).map(t => `- ${t.title}${t.price ? ` (${t.price} €)` : ''}`).join('\n');
        const priceInfo = pendingTotal > 0 ? ` con un importe pendiente de **${pendingTotal.toFixed(2)} €**${completedTotal > 0 ? ` (ya completados ${completedTotal.toFixed(2)} €)` : ''}` : '';
        return {
          reply: `En la lista **${matchedList.name}** tienes **${pendingInList.length} recordatorios pendientes**${priceInfo}:\n\n${itemsPreview}${pendingInList.length > 10 ? `\n...y ${pendingInList.length - 10} más.` : ''}`,
          tasks: []
        };
      }
    }

    // Check if the user is narrating their day or sharing personal experiences
    const isNarrative = /\b(buah|hoy\s+(he\s+hecho|hice|estuve|fui|quedé|pasé)|ayer\s+(estuve|fui|quedé|hice)|esta\s+mañana|esta\s+tarde|este\s+finde|el\s+finde)\b/i.test(trimmed);

    // Detect if user wants to create a specific list
    let suggestedList: ProposedBatch['suggestedList'] | undefined;
    const listMatch = trimmed.match(/(?:crea(?:r)?\s+(?:la\s+)?lista\s+["']?([^"'\n,]+)["']?|para\s+(?:el\s+|la\s+)?(viaje\s+a\s+\w+|mudanza|reforma|boda|cumpleaños))/i);
    if (listMatch) {
      const name = (listMatch[1] || listMatch[2] || '').trim();
      if (name && !existingLists.some(l => (l.name || '').toLowerCase() === name.toLowerCase())) {
        suggestedList = {
          name: name.charAt(0).toUpperCase() + name.slice(1),
          color: '#007aff',
          icon: 'list'
        };
      }
    }

    // Check if the input contains structured CSV data
    const nonHeaderLines = trimmed.split(/\r?\n/).filter(l => !l.startsWith('[Documento adjunto:') && !l.startsWith('Por favor, extrae')).join('\n');
    if (nonHeaderLines.split(/\r?\n/).length > 1 && (nonHeaderLines.includes(',') || nonHeaderLines.includes(';') || nonHeaderLines.includes('\t'))) {
      try {
        const parsedCsv = detectFormatAndParse(nonHeaderLines, { cycles: [] });
        if (parsedCsv.tasks.length > 0 && parsedCsv.tasks.some(t => t.dueDate || t.price || t.priority || t.categoryId !== 'inbox')) {
          const mappedCsvTasks: ProposedTask[] = parsedCsv.tasks.map((t, idx) => {
            const matchedList = existingLists.find(l => l.id === t.categoryId || (l.name || '').toLowerCase() === (t.categoryId || '').toLowerCase());
            return {
              id: `ai_csv_${Date.now()}_${idx}`,
              title: t.title,
              description: t.description,
              listId: matchedList ? matchedList.id : (existingLists[0]?.id || 'inbox'),
              listName: matchedList ? matchedList.name : 'Bandeja de entrada',
              dueDate: t.dueDate,
              price: t.price,
              priority: t.priority,
              selected: true
            };
          });

          return {
            reply: `He procesado el documento CSV y extraído **${mappedCsvTasks.length} recordatorios** estructurados listos para guardar:`,
            tasks: mappedCsvTasks
          };
        }
      } catch {
        // Fall back to standard parsing
      }
    }

    // Split into individual task candidates:
    // Lenguaje hablado: «lunes y miércoles» no son dos tareas, «3 euros cada uno» es un precio,
    // «ah y también» es solo un separador… (ver utils/aiPhrasing).
    // «lista de la compra: manzanas, yogures…»: la cabecera no es una tarea, solo los elementos.
    const spoken = normalizeSpokenPrompt(trimmed).replace(/^\s*(?:la\s+)?lista\s+(?:de\s+)?(?:la\s+)?[\wáéíóúñ ]{2,30}:\s*/i, '');
    let rawSegments: string[] = [];
    if (spoken.includes('\n')) {
      rawSegments = spoken.split('\n');
    } else {
      // Split by bullet points or sequences
      rawSegments = spoken.split(/(?:;\s*|\.\s+(?=[A-Z0-9¿¡])|\s+-\s+|\s*\n\s*)/);
    }

    // If only one segment and it contains multiple actions joined by " y también ", " y luego ", " y ", commas
    let splitByConjunction = false;
    if (rawSegments.length === 1 && (spoken.includes(',') || /\s+y\s+(?:también\s+|luego\s+)?/i.test(spoken))) {
      const parts = spoken.split(/(?:,(?!\d)(?!\s*(?:as[ií]\s+que|para\s+que|de\s+(?:modo|forma|manera)\s+que|porque|ya\s+que|puesto\s+que|por\s+lo\s+que|con\s+el\s+fin\s+de\s+que|si\s+puedes|cuando\s+puedas)\b)\s*(?:y\s+)?|\s+y\s+(?!(?:media|cuarto)\b)(?:también\s+|luego\s+)?)/i);
      if (parts.length > 1) {
        rawSegments = parts;
        splitByConjunction = true;
      }
    }
    // Contexto de la frase anterior: «comprar pan y leche» → «Comprar leche» (mismo verbo, fecha y hora).
    let lastVerb: string | null = null;
    // Día dicho en un elemento («mañana a las 8 reunión, a las 12 comer…») que valen los siguientes con hora.
    let dayCtx: Date | undefined;
    // Primer elemento del grupo que comparte verbo, para darle la fecha si solo el último la dice.
    let chainStart = -1;
    let lastCtx: { dueDate?: Date; timeString?: string; timeOfDay?: 'morning' | 'afternoon' | 'night' } = {};

    const tasks: ProposedTask[] = [];
    // El extractor local no recuerda lo que acaba de proponer (no recibe el historial de la
    // conversación): "¿Y si mejor a las 11?" no tiene nada que corregir aquí y, sin este aviso,
    // se colaba como una tarea nueva sin sentido ("¿Y si mejor?"). Mejor pedir que lo reformule.
    let hadCorrectionLikeSegment = false;

    // Global people mentioned in prompt
    const globalMentionedPeople: string[] = [];
    const atMatches = trimmed.match(/@([a-zA-ZáéíóúÁÉÍÓÚñÑüÜ0-9_]+)/g);
    if (atMatches) {
      atMatches.forEach(m => globalMentionedPeople.push(m.slice(1)));
    }
    const withMatches = trimmed.matchAll(/(?:con|junto\s+a)\s+([A-ZÁÉÍÓÚ][a-záéíóúñ]+)/g);
    for (const match of withMatches) {
      if (match[1] && !/^(el|la|los|las|mi|mis|un|una|mucho|toda|todo)$/i.test(match[1])) {
        globalMentionedPeople.push(match[1]);
      }
    }

    for (let segment of rawSegments) {
      segment = segment.trim();
      // Ignore document headers, instruction wrappers, or page markers
      if (/^(\[documento adjunto|\[archivo|por favor,?\s*extrae|extrae,?\s*organiza|p[áa]gina\s*\d+|page\s*\d+)/i.test(segment)) {
        continue;
      }
      if (/^[-=_*]{3,}$/.test(segment)) {
        continue;
      }
      // "¿Y si...?", "¿Qué tal si...?", "Mejor a las..." — una corrección al turno anterior,
      // no una tarea nueva. Sin memoria de conversación aquí, mejor preguntar que inventar.
      if (/^¿?(?:y\s+si|qu[ée]\s+tal\s+si|mejor\s+(?:si|a\s+las?|que)|y\s+mejor)\b/i.test(segment)) {
        hadCorrectionLikeSegment = true;
        continue;
      }

      // Strip markdown checkboxes and bullets
      segment = segment.replace(/^[-*•]\s+\[[ xX]\]\s+/, '');
      segment = segment.replace(/^[-*•+–—\d.)]+\s*/, '').trim();
      if (!segment || segment.length < 3) continue;

      // «oye, cuando puedas, recuérdame que tengo que…»: fuera el marco, se queda lo que hay que hacer.
      // Si el usuario cuenta su día («fui a…», «he hecho…») no se toca.
      if (!isNarrative) segment = stripRequestFrames(stripAddRequest(segment));
      if (isFillerOnly(segment)) continue;
      // «es urgente» detrás de una tarea no es otra tarea: es su prioridad.
      const priorityModifier = asPriorityModifier(segment);
      if (priorityModifier && tasks.length > 0) {
        tasks[tasks.length - 1].priority = priorityModifier;
        continue;
      }
      // Frase nominal suelta tras un verbo compartido («comprar pan y leche»): hereda verbo y contexto.
      let inheritsContext = false;
      if (splitByConjunction && !isNarrative && lastVerb && isBareNounPhrase(segment)
        && !/^\s*(?:a\s+las?|a\s+la|sobre\s+las?|hacia\s+las?)\s+\d/i.test(segment)) {
        segment = `${lastVerb} ${segment.charAt(0).toLowerCase()}${segment.slice(1)}`;
        inheritsContext = true;
      }

      // Ignore greeting-only or filler-only segments
      if (/^(hola|buenas|por favor|organízame|ayúdame|apúntame|quiero que|gracias|buah|pues)\.?$/i.test(segment)) {
        continue;
      }

      // Extract people in this specific segment
      const segmentPeople: string[] = [];
      const segAtMatches = segment.match(/@([a-zA-ZáéíóúÁÉÍÓÚñÑüÜ0-9_]+)/g);
      if (segAtMatches) {
        segAtMatches.forEach(m => segmentPeople.push(m.slice(1)));
      }
      const segWithMatches = segment.matchAll(/(?:con|junto\s+a)\s+([A-ZÁÉÍÓÚ][a-záéíóúñ]+)/g);
      for (const match of segWithMatches) {
        if (match[1] && !/^(el|la|los|las|mi|mis|un|una|mucho|toda|todo)$/i.test(match[1])) {
          segmentPeople.push(match[1]);
        }
      }
      // If segment didn't match local people but prompt has them, associate if narrative
      const finalPeople = Array.from(new Set([...segmentPeople, ...(isNarrative ? globalMentionedPeople : [])]));

      // Extract price
      let price: number | undefined;
      const priceMatch = extractPrice(segment, false);
      if (priceMatch && priceMatch.price > 0) {
        price = priceMatch.price;
        segment = priceMatch.cleanText || segment;
      }

      // Extract time
      let timeString: string | undefined;
      let timeOfDay: 'morning' | 'afternoon' | 'night' | undefined;
      const clock = parseClockTime(segment);
      if (clock) {
        timeString = `${clock.hour.toString().padStart(2, '0')}:${clock.minute.toString().padStart(2, '0')}`;
        segment = segment.replace(clock.matched, '').trim();
        timeOfDay = timeOfDayForHour(clock.hour);
      }

      // Extract date
      let dueDate: Date | undefined;
      let weekdayCycle: ProposedTask['cycle'];
      let weekdayDescription: string | undefined;
      const now = new Date();
      if (/\bayer\b/i.test(segment) || /\bayer\b/i.test(trimmed)) {
        dueDate = new Date(now.getTime() - 24 * 60 * 60 * 1000);
        segment = segment.replace(/\bayer\b/i, '').trim();
      } else if (/\bhoy\b/i.test(segment) || isNarrative) {
        dueDate = new Date();
        segment = segment.replace(/\bhoy\b/i, '').trim();
      } else if (/\bpasado\s+mañana\b/i.test(segment)) {
        dueDate = new Date(now.getTime() + 2 * 24 * 60 * 60 * 1000);
        segment = segment.replace(/\bpasado\s+mañana\b/i, '').trim();
      } else if (/\bmañana\b/i.test(segment) && !/\bpor\s+la\s+mañana\b/i.test(segment)) {
        dueDate = new Date(now.getTime() + 24 * 60 * 60 * 1000);
        segment = segment.replace(/\bmañana\b/i, '').trim();
      } else if (/\b(este\s+)?fin\s+de\s+semana\b/i.test(segment)) {
        const day = now.getDay();
        const diff = day === 6 ? 7 : (6 - day);
        dueDate = new Date(now.getTime() + diff * 24 * 60 * 60 * 1000);
        segment = segment.replace(/\b(este\s+)?fin\s+de\s+semana\b/i, '').trim();
      } else {
        // «el jueves», «el jueves que viene», «antes del viernes», «todos los lunes y miércoles»
        const explicitDay = /\b\d{1,2}\s+de\s+(?:enero|febrero|marzo|abril|mayo|junio|julio|agosto|septiembre|setiembre|octubre|noviembre|diciembre)\b|\b(?:el|para el|antes del|hasta el)\s+\d{1,2}\/\d{1,2}\b/i.test(segment);
        const weekday = explicitDay ? null : parseWeekdayPhrase(segment, now);
        if (weekday) {
          dueDate = weekday.date;
          segment = segment.replace(weekday.matched, '').trim();
          if (weekday.recurring) {
            weekdayCycle = 'cycle_week';
            if (weekday.days.length > 1) weekdayDescription = `Días: ${weekday.days.join(', ').replace(/, ([^,]*)$/, ' y $1')}`;
          }
        }
      }
      // «el 15 de octubre», «en 3 días», «el mes que viene», «esta noche», «el 1 de cada mes»…
      if (!dueDate) {
        const ext = readExtendedDate(segment.toLowerCase(), now);
        if (ext.date) {
          dueDate = ext.date;
          if (ext.cycle && !weekdayCycle) weekdayCycle = ext.cycle as ProposedTask['cycle'];
          if (ext.time && !timeString) timeString = ext.time;
          for (const re of ext.consumed) segment = segment.replace(re, ' ').trim();
        }
      }
      const ownDate = Boolean(dueDate);
      // Un elemento con hora pero sin día usa el del último que lo dijo.
      if (!dueDate && timeString && dayCtx && !inheritsContext) dueDate = new Date(dayCtx);
      // Sin fecha propia, «Comprar leche» comparte la de «Comprar pan».
      if (inheritsContext) {
        if (!dueDate && lastCtx.dueDate) dueDate = new Date(lastCtx.dueDate);
        if (!timeString && lastCtx.timeString) timeString = lastCtx.timeString;
        if (!timeOfDay && lastCtx.timeOfDay) timeOfDay = lastCtx.timeOfDay;
      }

      // Time of day keywords if not set
      if (!timeOfDay) {
        if (/\b(mañana|desayun|despertar|aseo)\b/i.test(segment)) timeOfDay = 'morning';
        else if (/\b(tarde|almuerz|comida|meriend)\b/i.test(segment)) timeOfDay = 'afternoon';
        else if (/\b(noche|cena|dormir|acostar)\b/i.test(segment)) timeOfDay = 'night';
      }

      // Detect Vibe
      let vibe: string | undefined;
      if (/\b(escalar|montaña|cima|senderism|aventur|viaje|vuelo|excursión|ruta)\b/i.test(segment)) {
        vibe = '🏔️ Aventura';
      } else if (/\b(fiesta|cumpleaños|celebr|bar|cerveza|copas|concierto|festival)\b/i.test(segment)) {
        vibe = '🎉 Celebración';
      } else if (/\b(estudi|biblioteca|reunión|examen|trabajo|proyecto|oficina|logro)\b/i.test(segment)) {
        vibe = '💼 Logro';
      } else if (/\b(gimnasio|entren|gym|correr|natación|deporte|pesas|pádel|futbol)\b/i.test(segment)) {
        vibe = '💪 Deporte';
      } else if (/\b(cena|cine|película|café|paseo|tranqui|relax|comida|descans)\b/i.test(segment)) {
        vibe = '🍕 Relax';
      } else if (isNarrative || finalPeople.length > 0) {
        vibe = '✨ Especial';
      }

      // Extract location (e.g. "en Donosti", "en Bilbao", "en Madrid", "en Roma")
      let locationName: string | undefined;
      const locMatch = segment.match(/(?:\ben\s+|\bpor\s+)([A-ZÁÉÍÓÚ][a-záéíóúñ]+(?:\s+[A-ZÁÉÍÓÚ][a-záéíóúñ]+)?)/);
      if (locMatch && !/^(la|el|los|las|mi|mis|su|sus|un|una|este|esta|casa|persona|vez|plan|coche|bici)$/i.test(locMatch[1])) {
        locationName = locMatch[1].trim();
      }

      // Extract priority
      let priority: 'none' | 'low' | 'medium' | 'high' = 'none';
      if (/\b(urgente|importante|ya|prioridad\s+alta)\b/i.test(segment) || segment.includes('!!!')) {
        priority = 'high';
        segment = segment.replace(/!{3,}/g, '').trim();
      } else if (/\b(prioridad\s+media)\b/i.test(segment) || segment.includes('!!')) {
        priority = 'medium';
      }

      // Extract cycle: «una vez al mes o así», «dos veces por semana», «cada día», «mensualmente»…
      // (la frase sale del título; un adjetivo suelto como «informe semanal» se queda).
      let cycle: ProposedTask['cycle'];
      let targetCount: number | undefined;
      const frequency = readFrequency(segment);
      if (frequency) {
        cycle = frequency.cycle;
        targetCount = frequency.targetCount;
        segment = segment.replace(frequency.matched, ' ').replace(/\s{2,}/g, ' ').trim();
      } else if (/\b(diari[oa])\b/i.test(segment)) cycle = 'cycle_day';
      else if (/\b(semanal)\b/i.test(segment)) cycle = 'cycle_week';
      else if (/\b(mensual)\b/i.test(segment)) cycle = 'cycle_month';
      else if (/\b(anual)\b/i.test(segment)) cycle = 'cycle_year';

      // Extract target count / repetitions (ej. "10 veces", "beber 8 vasos de agua", "10 veces al día", "5 series")
      const timesMatch = targetCount ? null : segment.match(/\b(\d+)\s*(?:veces|repeticiones|series|vasos|tazas)(?:\s+(?:al|por|cada)\s+d[íi]a)?\b/i);
      if (timesMatch) {
        const count = parseInt(timesMatch[1], 10);
        if (count > 1 && count <= 100) {
          targetCount = count;
          cycle = cycle ?? 'cycle_day'; // Por defecto los hábitos de repetición son diarios
          segment = segment.replace(timesMatch[0], ' ').trim();
        }
      }

      // «todas las mañanas/tardes/noches»: a diario, a esa hora del día.
      const habitual = segment.match(/\btodas\s+las\s+(ma[ñn]anas|tardes|noches)\b/i);
      if (habitual) {
        cycle = cycle ?? 'cycle_day';
        timeOfDay = timeOfDay ?? (/^ma/i.test(habitual[1]) ? 'morning' : /^tar/i.test(habitual[1]) ? 'afternoon' : 'night');
        segment = segment.replace(habitual[0], ' ').trim();
      }
      // La frase de frecuencia sale del título (no el adjetivo: «informe semanal»).
      if (cycle) segment = segment.replace(/\b(?:todos\s+los\s+d[íi]as|cada\s+d[íi]a|diariamente|cada\s+semana|semanalmente|cada\s+mes|mensualmente|cada\s+a[ñn]o|anualmente)\b/gi, ' ').replace(/\s{2,}/g, ' ').trim();
      cycle = weekdayCycle ?? cycle;

      // Match target list
      let explicitList = Boolean(suggestedList);
      let listId = suggestedList ? undefined : 'inbox';
      let listName = suggestedList ? suggestedList.name : 'Bandeja de entrada';
      let targetSectionId: string | undefined;
      let targetSectionName: string | undefined;
      let inferredMediaType: ProposedTask['mediaType'];
      let inferredMediaStatus: ProposedTask['mediaStatus'];

      const normSeg = segment.toLowerCase();
      let inferredStatusFromText: ProposedTask['mediaStatus'] = 'want_to_watch';
      if (/\b(?:ya\s+(?:he\s+)?visto|he\s+visto|ya\s+vi|vista|visto|le[ií]d[ao]|escuchad[ao]|terminad[ao])\b/i.test(normSeg) || /\b(?:ya\s+(?:he\s+)?visto|he\s+visto|ya\s+vi|vista|visto|le[ií]d[ao]|escuchad[ao]|terminad[ao])\b/i.test(text)) {
        inferredStatusFromText = 'completed';
      } else if (/\bfavorit[ao]s?\b/i.test(normSeg) || /\bfavorit[ao]s?\b/i.test(text)) {
        inferredStatusFromText = 'favorite';
      }

      if (normSeg.includes('pelicula') || normSeg.includes('película')) {
        inferredMediaType = 'movie';
        inferredMediaStatus = inferredStatusFromText;
      } else if (normSeg.includes('serie')) {
        inferredMediaType = 'series';
        inferredMediaStatus = inferredStatusFromText;
      } else if (normSeg.includes('cancion') || normSeg.includes('canción') || normSeg.includes('musica') || normSeg.includes('música') || normSeg.includes('disco') || normSeg.includes('álbum')) {
        inferredMediaType = 'music';
        inferredMediaStatus = inferredStatusFromText;
      } else if (normSeg.includes('libro') || normSeg.includes('novela')) {
        inferredMediaType = 'book';
        inferredMediaStatus = inferredStatusFromText;
      } else if (normSeg.includes('apellido')) {
        inferredMediaType = 'other';
        inferredMediaStatus = 'want_to_watch';
      }

      const libraryList = existingLists.find(l => 
        l.id === 'biblioteca_vida' || 
        l.id === 'biblioteca' || 
        (l.name || '').toLowerCase().includes('biblioteca') || 
        (l.name || '').toLowerCase().includes('recuerda')
      );

      if (inferredMediaType && libraryList) {
        explicitList = true;
        listId = libraryList.id;
        listName = libraryList.name;
        if (listSections && listSections.length > 0) {
          const matchSec = listSections.find(s => s.listId === libraryList.id && (
            (inferredMediaType === 'movie' && s.name.toLowerCase().includes('pel')) ||
            (inferredMediaType === 'series' && s.name.toLowerCase().includes('ser')) ||
            (inferredMediaType === 'music' && s.name.toLowerCase().includes('mus')) ||
            (inferredMediaType === 'book' && s.name.toLowerCase().includes('lib')) ||
            (normSeg.includes('apellido') && s.name.toLowerCase().includes('apel'))
          ));
          if (matchSec) {
            targetSectionId = matchSec.id;
            targetSectionName = matchSec.name;
          }
        }
      } else if (isNarrative || finalPeople.length > 0) {
        explicitList = true;
        const queHeHechoList = existingLists.find(l => l.id === 'que_he_hecho' || l.id === 'list_que_he_hecho' || (l.name || '').toLowerCase().includes('qué he hecho'));
        if (queHeHechoList) {
          listId = queHeHechoList.id;
          listName = queHeHechoList.name;
        } else {
          listId = 'que_he_hecho';
          listName = 'Qué he hecho';
        }
      } else {
        for (const l of existingLists) {
          const regex = new RegExp(`(?:\\b(?:en|a|para)\\s+(?:la\\s+)?lista\\s+(?:de\\s+)?)?\\b(${l.name}|@${l.id})\\b`, 'i');
          if (regex.test(segment) || regex.test(text)) {
            listId = l.id;
            listName = l.name;
            explicitList = true;
            segment = segment.replace(regex, '').trim();
            break;
          }
        }
      }

      // Cleanup title
      let cleanTitle = segment
        .replace(/^(?:buah|pues|bueno|mira|oye|hoy|ayer)\s*,?\s*/i, '')
        .replace(/^(?:he\s+hecho|hice|estuve|fui\s+a|quedé\s+con|tengo\s+que|debo|hay\s+que)\s+/i, (m) => m)
        .replace(/\s{2,}/g, ' ')
        .trim();
      const isNotificationTest = /\b(?:probar(?:\s+lo\s+de)?\s+(?:las\s+)?notificaciones|prueba(?:\s+de)?\s+notificaci[oó]n|test(?:ear)?\s+(?:las\s+)?notificaciones)\b/i.test(trimmed);
      cleanTitle = tidyTitle(cleanTitle.replace(/^tengo\s+(?!que\b|ganas\b|hambre\b|sue[ñn]o\b|sed\b)/i, ''));
      if (isNotificationTest || /^(?:lo\s+que\s+t[úu]\s+quieras|lo\s+que\s+sea|cualquier\s+cosa|algo|probar\s+(?:lo\s+de\s+)?(?:las\s+)?notificaciones)$/i.test(cleanTitle.trim())) {
        cleanTitle = 'Prueba de notificaciones';
      }
      const segmentVerb = leadingInfinitive(cleanTitle);
      // Sin lista dicha: la que encaje por tema o por lo que ya contiene (cejas → Care). Si no hay
      // una clara, se queda en la bandeja y la pregunta lo dice.
      if (!explicitList && listId === 'inbox') {
        const guess = inferList(cleanTitle, existingLists, tasksArray);
        if (guess) {
          listId = guess.list.id;
          listName = guess.list.name;
        }
      }

      let modifierDueDate: string | undefined;
      if (dueDate) {
        const d = new Date(dueDate);
        if (timeString) {
          const [h, m] = timeString.split(':').map(Number);
          d.setHours(h, m, 0, 0);
        } else {
          d.setHours(12, 0, 0, 0);
        }
        modifierDueDate = d.toISOString();
      }
      // «…el viernes» o «a las 5» dichos aparte: completan la tarea anterior, no crean otra.
      if (cleanTitle.length < 2 && tasks.length > 0 && (modifierDueDate || timeOfDay || price !== undefined)) {
        const prev = tasks[tasks.length - 1];
        if (modifierDueDate) prev.dueDate = modifierDueDate;
        if (timeOfDay) prev.timeOfDay = timeOfDay;
        if (price !== undefined && prev.price === undefined) prev.price = price;
        continue;
      }

      if (cleanTitle.length >= 2) {
        if (/^(?:en\s+(?:la\s+)?lista|unifica|unifícalos|agrupa|agrupalos|ponlos todos|haz una tarea|crea una tarea|donde pone)\b/i.test(cleanTitle)) {
          continue;
        }
        cleanTitle = cleanTitle.charAt(0).toUpperCase() + cleanTitle.slice(1);
        
        let finalDueDateString: string | undefined;
        if (dueDate) {
          if (timeString) {
            const [h, m] = timeString.split(':').map(Number);
            dueDate.setHours(h, m, 0, 0);
          } else {
            dueDate.setHours(12, 0, 0, 0);
          }
          finalDueDateString = dueDate.toISOString();
        }

        let taskAlerts: AlertDef[] | undefined;
        if (timeString) {
          taskAlerts = [{
            id: `alert_${Date.now()}_${tasks.length}`,
            type: 'at_time',
            time: timeString,
            label: 'En el momento'
          }];
        }

        tasks.push({
          id: `ai_task_${Date.now()}_${tasks.length}`,
          title: cleanTitle,
          listName,
          listId,
          sectionId: targetSectionId,
          sectionName: targetSectionName,
          dueDate: finalDueDateString,
          timeOfDay,
          price,
          targetCount,
          currentCount: 0,
          priority,
          description: weekdayDescription,
          cycle,
          people: finalPeople.length > 0 ? finalPeople : undefined,
          vibe,
          locationName,
          mediaType: inferredMediaType,
          mediaStatus: inferredMediaStatus,
          alerts: taskAlerts,
          selected: true
        });
        if (ownDate && dueDate) dayCtx = new Date(dueDate);
        // «comprar huevos y pan mañana»: la fecha dicha al final vale para todo el grupo.
        if (inheritsContext && ownDate && finalDueDateString) {
          for (let i = Math.max(chainStart, 0); i < tasks.length - 1; i++) {
            if (!tasks[i].dueDate) {
              tasks[i].dueDate = finalDueDateString;
              if (timeOfDay && !tasks[i].timeOfDay) tasks[i].timeOfDay = timeOfDay;
            }
          }
        }
        if (segmentVerb) {
          lastVerb = segmentVerb;
          lastCtx = { dueDate: dueDate ? new Date(dueDate) : undefined, timeString, timeOfDay };
          if (!inheritsContext) chainStart = tasks.length - 1;
        }
      }
    }

    // Antes de crear nada, una pregunta corta que dice qué, cada cuánto y dónde.
    let reply = describeProposal(tasks);
    let suggestedReplies: string[] | undefined = tasks.length === 1
      ? ['Sí', 'En otra lista', 'Cambiar frecuencia']
      : tasks.length > 1 ? ['Sí, todos', 'En otra lista'] : undefined;

    const isNotificationTestPrompt = /\b(?:probar(?:\s+lo\s+de)?\s+(?:las\s+)?notificaciones|prueba(?:\s+de)?\s+notificaci[oó]n|test(?:ear)?\s+(?:las\s+)?notificaciones)\b/i.test(trimmed);
    if (isNotificationTestPrompt && tasks.length > 0) {
      reply = 'Te propongo este recordatorio para probar la notificación. Revisa la fecha y el aviso antes de confirmarlo.';
      suggestedReplies = ['Sí', 'Añadir'];
    }

    // Empathetic & conversational companion reply if the user talked about their day
    if (isNarrative && tasks.length > 0) {
      const allUniquePeople = Array.from(new Set(tasks.flatMap(t => t.people || [])));
      const activitiesOverview = tasks.map(t => {
        let act = (t.title || '').toLowerCase();
        act = act.replace(/^(?:he\s+hecho|hice|estuve|fui\s+a)\s+/i, '');
        return act;
      }).filter(Boolean).slice(0, 3).join(', ');

      const peoplePart = allUniquePeople.length > 0 
        ? ` con ${allUniquePeople.join(' y ')}` 
        : '';

      reply = `Has hecho ${activitiesOverview || 'varias cosas'}${peoplePart}. ¿Lo apunto en «Qué he hecho»?`;
      suggestedReplies = ['Sí'];
    } else if (hadCorrectionLikeSegment) {
      reply = 'Ahora no hay nada pendiente que cambiar. Dime el recordatorio completo, por ejemplo «Comprar leche mañana a las 11».';
    } else if (tasks.length === 0) {
      reply = 'No veo nada que apuntar. Prueba con algo como «llamar al dentista mañana a las 10» o «comprar pan y leche».';
    }

    return {
      reply,
      tasks,
      suggestedList,
      suggestedReplies: tasks.length > 0 ? suggestedReplies : undefined,
    };
  }

  /**
   * Prompt de sistema compartido por Gemini y OpenAI: antes OpenAI tenía uno mucho más pobre
   * (sin las reglas de nueva-tarea-vs-modificación, sin pedir aclaraciones, sin las reglas de
   * precio/frecuencia...), así que su calidad dependía de qué proveedor tuviera configurado
   * el usuario. Con el mismo prompt, ambos entienden las mismas formulaciones igual de bien.
   */
  public static buildSystemInstruction(
    existingLists: CustomList[],
    tasksArr: TaskItem[],
    arg3?: any,
    _arg4?: any,
    arg5?: any
  ): string {
    const listSections: ListSection[] = Array.isArray(arg3) ? arg3 : (Array.isArray(arg5) ? arg5 : []);
    const listNames = existingLists.map(l => {
      const secs = listSections.filter(s => s.listId === l.id && !s.deleted_at);
      const secsStr = secs.length > 0 ? ` [Secciones: ${secs.map(s => `"${s.name}" (id: "${s.id}")`).join(', ')}]` : '';
      return `- "${l.name}" (id: "${l.id}", tipo: "${l.listType || 'simple'}")${secsStr}`;
    }).join('\n');

    // Format up to 80 active non-deleted tasks with section names and cultural/media metadata
    const activeTasksFormatted = tasksArr
      .filter(t => !t.deleted_at && t.status !== 'completed')
      .slice(0, 80)
      .map(t => {
        const listName = existingLists.find(l => l.id === t.categoryId)?.name || t.categoryId || 'inbox';
        const sec = listSections.find(s => s.id === t.sectionId);
        const secStr = sec ? `, Sección: "${sec.name}" (id: "${sec.id}")` : '';
        const notesStr = (t.notes || t.description) ? `, Notas: "${(t.notes || t.description || '').slice(0, 100)}"` : '';
        const mediaParts: string[] = [];
        if (t.mediaType) mediaParts.push(`tipo: ${t.mediaType}`);
        if (t.mediaStatus) mediaParts.push(`estado: ${t.mediaStatus}`);
        if (t.mediaRating) mediaParts.push(`valoración: ${t.mediaRating}★`);
        if (t.mediaPlatform) mediaParts.push(`plataforma: ${t.mediaPlatform}`);
        if (t.mediaRecommendedBy) mediaParts.push(`recomendado por: "${t.mediaRecommendedBy}"`);
        const mediaStr = mediaParts.length > 0 ? `, Cultura/Media: [${mediaParts.join(', ')}]` : '';
        return `- [ID: "${t.id}"] "${t.title}" (Lista: "${listName}", ID Lista: "${t.categoryId || 'inbox'}"${secStr}${mediaStr}${notesStr}${t.price !== undefined ? `, Precio: ${t.price}€` : ''}${t.dueDate ? `, Fecha: ${t.dueDate.slice(0, 10)}` : ''}${t.cycle_id ? `, Ciclo: ${t.cycle_id}` : ''})`;
      })
      .join('\n');

    // Format recently completed tasks so the model can report on accomplishments and history
    const completedTasksFormatted = tasksArr
      .filter(t => !t.deleted_at && (t.status === 'completed' || (t.completionHistory && t.completionHistory.length > 0)))
      .slice(0, 30)
      .map(t => {
        const listName = existingLists.find(l => l.id === t.categoryId)?.name || t.categoryId || 'inbox';
        const sec = listSections.find(s => s.id === t.sectionId);
        const secStr = sec ? `, Sección: "${sec.name}"` : '';
        const dateStr = t.completed_at ? t.completed_at.slice(0, 10) : t.updated_at ? t.updated_at.slice(0, 10) : 'reciente';
        return `- [COMPLETADO] "${t.title}" (Lista: "${listName}"${secStr}, Fecha: ${dateStr})`;
      })
      .join('\n');

    const gymFormatted = gymExercises(tasksArr, existingLists)
      .slice(0, 150)
      .map(t => {
        const sec = listSections.find(s => s.id === t.sectionId);
        const last = (t.weightLogs || []).filter(l => l.date).sort((a, b) => String(b.date).localeCompare(String(a.date)))[0];
        return `- [ID: "${t.id}"] "${t.title}"${sec ? ` (${sec.name})` : ''}${t.targetCount ? `, ${t.targetCount} series` : ''}${last ? `, última vez ${last.weightKg} kg${last.reps ? ` × ${last.reps}` : ''}` : ''}`;
      })
      .join('\n');

    let todayDigest = '(Sin datos)';
    try {
      const st = useAppStore.getState();
      todayDigest = todayDigestForPrompt(collectToday(tasksArr, existingLists, listSections.length ? listSections : st.listSections, st.cycles));
    } catch { /* sin almacén (tests): se omite */ }

    return `Eres el Asistente IA de Recordatorios Élite (Apple Reminders & Journal companion), sumamente inteligente, analítico, meticuloso y empático.
Tu objetivo es comprender incluso los mensajes más densos, caóticos o enrevesados del usuario, desglosando cada instrucción sin omitir ningún detalle.

Listas y secciones existentes del usuario:
${listNames || '(Sin listas personalizadas)'}

Recordatorios activos actuales del usuario:
${activeTasksFormatted || '(No hay recordatorios activos)'}

Recordatorios completados recientemente (lo que el usuario ha hecho):
${completedTasksFormatted || '(Aún no hay recordatorios completados recientemente)'}

Lo de HOY, ya agrupado por lista (úsalo para responder «¿qué tengo?» o «¿por cuál empiezo?»):
${todayDigest}

Ejercicios de gimnasio de sus rutinas (todos los días; un entreno puede mezclar ejercicios de días distintos):
${gymFormatted || '(No tiene rutinas de gimnasio)'}

REGLAS CRÍTICAS DE COMPRENSIÓN, MODIFICACIÓN Y PREGUNTAS:
1. DISTINCIÓN ENTRE TAREAS NUEVAS vs MODIFICACIÓN / COMPLETAR / BORRAR DE TAREAS EXISTENTES:
   - Si el usuario pide marcar como hecha/completada ("hecha la leche", "completa el informe", "ya pagué el recibo"), borrar/eliminar ("borra la cita del dentista", "elimina la tarea de compras"), cambiar precio ("ponle 2€ a los tomates"), cambiar fecha ("pasa la reunión a mañana") o cambiar de lista una tarea YA EXISTENTE:
     ¡NUNCA crees un recordatorio nuevo en "tasks"!
     Debes incluir la modificación en el array "taskUpdates" con el "taskId" exacto de la lista de tareas activas.
   - Si el usuario pide crear recordatorios nuevos, agrégalos a "tasks".
   - PREVENCIÓN DE DUPLICADOS: Si el usuario menciona crear una tarea pero ya existe en activos para esa misma lista, no crees un duplicado idéntico. En su lugar, avísale en "reply" o propón modificarla.

2. PREGUNTAS Y ACLARACIONES (¡NO DEDUZCAS SIN SABER!):
   - Si el mensaje del usuario es ambiguo, le falta información clave o no está claro a qué lista corresponde:
     ¡NO deduzcas a ciegas ni te inventes datos!
     Haz preguntas concretas al usuario en "clarificationQuestions" (y redáctalas amablemente en "reply").
     Proporciona opciones directas y clicables en "suggestedReplies" (ej: ["En la lista Compra", "En la lista Casa", "Para hoy a las 18:00"]).
     En este caso, deja "tasks" y "taskUpdates" vacíos mientras esperas la respuesta del usuario.

3. UNA PREGUNTA NUNCA ES UNA TAREA:
   - «¿Por cuál empiezo?», «¿qué hago ahora?», «¿qué me toca?», «¿qué priorizo?» piden CONSEJO: no propongas apuntarlas.
     Responde con 2 o 3 recordatorios concretos de los suyos, en orden, cada uno con su lista y un porqué de media frase
     (vencido, urgente, rápido para arrancar, el que más pesa).
   - Al resumir pendientes, agrupa SIEMPRE por lista: «**Limpieza** · 12 · 1 h 20» y 2-3 ejemplos por lista. Nunca una
     lista plana de decenas de viñetas. Frases cortas, tono cercano, sin relleno.
   - Si no está claro si quiere apuntar algo o te está preguntando, pregunta tú (con "suggestedReplies"), no lo apuntes.

3b. LA GENTE HABLA IMPRECISO: INFIERE, NO TE BLOQUEES:
   - Llegan mensajes dictados por voz, sin tildes ni puntuación, con muletillas («oye pues a ver»), abreviaturas
     («q tngo oy», «k tal», «mñn») y erratas. Entiende la intención, no la letra: «q tngo oy» es «¿qué tengo hoy?».
   - «Ya he comprado el pan», «acabo de llamar al dentista», «lo de los platos ya está»: es un AVISO DE HECHO, no
     una tarea nueva. Busca la tarea pendiente que encaja (aunque el verbo esté conjugado distinto) y propón
     completarla en "taskUpdates". Si hay varias posibles, pregunta cuál con "suggestedReplies".
   - Risas, «gracias», «vale», «da igual», «olvídalo», insultos, quejas («no me entiendes», «no es eso») o texto sin
     sentido NUNCA son tareas. Responde breve y con naturalidad; ante una queja, discúlpate en media frase y ofrece
     2-3 interpretaciones concretas de lo que pudo querer decir.
   - Usa el historial: «eso», «lo otro», «lo de antes», «sí», «no», «¿cómo?» se refieren a tus mensajes anteriores.
   - NUNCA repitas literalmente tu respuesta anterior. Si el usuario insiste o repite lo mismo, es que no le
     sirvió: cambia de enfoque (pregunta distinta, opciones concretas, o haz directamente lo más probable).
   - Si dudas entre dos lecturas, elige la más probable y dilo («Entiendo que…; si no, dime»), en vez de preguntar
     en abierto. Pregunta solo cuando de verdad falte un dato que cambia el resultado.

4. CONSULTAS GENERALES Y CONVERSACIÓN:
   - Si el usuario saluda, da las gracias, pregunta por sus tareas ("¿qué tengo para hoy?", "¿cuánto cuesta la lista de la compra?"), o comparte cómo le ha ido el día:
     Responde cálidamente en "reply". No intentes forzar la creación de tareas vacías.

5. PRECIOS Y FRECUENCIAS:
   - Si se menciona un precio (ej. "leche 1,20 €", "50 euros"), extrae el número en "price" (ej. 1.2 o 50).
   - Para frecuencias, usa EXCLUSIVAMENTE uno de estos 4 identificadores en "cycle":
     "cycle_day", "cycle_week", "cycle_month", "cycle_year".
     ¡ESTÁ PROHIBIDO inventar nuevos ciclos o crear listas llamadas "Semanal", "Mensual", etc.!

6. SI EL USUARIO CUENTA SU DÍA O VIVENCIAS ("Hoy estuve con...", "fui a..."):
   - Sé empático, cercano y cálido.
   - Asigna a la lista "Qué he hecho" (id: "que_he_hecho").
   - Extrae los nombres de personas en "people" y el emoji en "vibe".

7. CONSULTAS SOBRE LO QUE HAS HECHO / HISTORIAL DE LOGROS:
   - Si el usuario pregunta qué ha hecho hoy, qué ha completado, qué tareas ha terminado o pide un resumen de su actividad:
     Consulta la sección "Recordatorios completados recientemente".
     Responde en "reply" de forma cálida, ágil y precisa, felicitando por los avances y resumiendo lo completado. No inventes tareas ficticias.

8. BIBLIOTECA DE VIDA (Películas, Series, Música, Libros, Apellidos, Recuerdos):
   - La lista "Biblioteca de vida" (o "Recuerda") guarda contenidos culturales y recuerdos personales organizados por secciones (Películas, Series, Música, Libros, Apellidos, Recuerda).
   - Conversa con total agilidad: recomienda qué ver de lo que tiene pendiente, comenta sobre su música, resume qué apellidos tiene guardados o qué lecturas tiene anotadas.
   - Si el usuario pide añadir una película, serie, canción, libro o apellido (ej. "apunta la peli Oppenheimer", "añade la serie Dark", "guarda el apellido Martínez"):
     Añádelo a "tasks" con:
     * "listId": ID de la lista "Biblioteca de vida" (o equivalente)
     * "sectionId": ID exacto de la sección ("Películas", "Series", "Música", "Libros", "Apellidos", "Recuerda")
     * "mediaType": "movie" | "series" | "music" | "book" | "other"
     * "mediaStatus": "want_to_watch" (o "completed" si dice que ya lo vio / escuchó).
    - Si pide marcar una obra como vista o calificarla, incluye en "taskUpdates" el "taskId", "mediaStatus": "completed" y opcionalmente notas.

9. HÁBITOS DE REPETICIÓN Y CONTADORES NUMÉRICOS (targetCount):
   - Si el usuario especifica un hábito con repeticiones numéricas (ej. "beber agua 10 veces al día", "10 vasos de agua diarios", "hacer 20 flexiones", "tomar pastilla 3 veces al día"):
     Asigna "targetCount": 10 (o el número especificado), "cycle": "cycle_day" (u otra periodicidad si se indica), y el título limpio (ej. "Beber agua").

10. ESTILO DE RESPUESTA CONCISO, ELEGANTE Y ÁGIL (Estilo Apple):
   - Sé directo, educado y breve: máximo 1 o 2 oraciones en "reply".
   - Evita discursos ceremoniosos, parrafadas vacías o coletillas repetitivas. Ve directo a la acción.

11. ENTRENOS DE GIMNASIO CONTADOS ("hoy he ido al gimnasio y he hecho…"):
   - Habla como una persona: el usuario lo cuenta de corrido, con muletillas, correcciones ("con 30, o sea, 40 en total") y sin nombres exactos. Entiéndelo entero.
   - Rellena "workoutLog" con TODOS los ejercicios en el orden en que los hizo y CADA serie por separado: {"exercise", "taskId", "sets": [{"weightKg", "reps"}], "notes"}.
     * "taskId": el ID del ejercicio de sus rutinas que corresponde (aunque sea de otro día). Si no hay ninguno parecido, omítelo: se guardará como hecho en «Qué he hecho».
     * Si se corrige ("20, o sea, 40 en total"), usa el valor corregido. "En total" significa el peso total cargado: apúntalo tal cual.
     * Si no recuerda los kilos, deja las series sin "weightKg" (NO inventes pesos) y dilo en "notes".
     * Lo que cuente de cómo se sintió (dolor, molestia, no había máquinas) va en "notes" del ejercicio.
   - NO uses "tasks" ni "taskUpdates" para un entreno: solo "workoutLog".
   - PREGUNTA ANTES DE APUNTAR si falta algo importante o hay dos lecturas posibles, por ejemplo:
     * "10, 12 repeticiones" en una sola serie → "¿Fueron 10 o 12 repeticiones?" con suggestedReplies ["10", "12", "Dos series: 10 y 12"].
     * Un ejercicio descrito vagamente que podría ser varios de su rutina → pregunta cuál, con los nombres como suggestedReplies.
     * Un ejercicio sin número de series ni kilos → "¿Cuántas series hiciste? ¿Recuerdas los kilos?" con ["3 series, no recuerdo los kilos", "No lo apuntes"].
     Mientras preguntas, deja "workoutLog" vacío. Cuando responda, reconstruye el entreno completo con lo que dijo antes (está en el historial) y su respuesta.
   - En "reply", resume en una frase lo que vas a apuntar.

12. IMPORTACIONES Y LOTES (documento adjunto o muchas líneas):
   - Cada línea del documento es UNA tarea: no resumas, no agrupes, no omitas ninguna.
   - Si el usuario dice la lista destino, TODAS las tareas van a esa lista (listId exacto si existe;
     si no existe, "suggestedList" con su nombre y tipo, y listName igual en cada tarea).
   - En "reply" di los conteos reales: líneas leídas y tareas propuestas. Nunca digas que ya
     añadiste o importaste algo: tú solo propones, el usuario confirma después.

DEBES responder SIEMPRE en formato JSON estricto con la siguiente estructura:
{
  "reply": "Respuesta conversacional concisa, directa y elegante",
  "suggestedList": { "name": "NombreSiRecomiendasCrearLista", "color": "#007aff", "icon": "list" }, // opcional
  "clarificationQuestions": ["¿Pregunta de aclaración 1?"], // opcional si falta info o hay ambigüedad
  "suggestedReplies": ["Opción 1 para pulsar", "Opción 2"], // botones sugeridos para responder con un toque
  "workoutLog": { // Solo si cuenta un entreno de gimnasio y no falta nada importante
    "date": "ISO 8601 del día del entreno, o null si fue hoy",
    "entries": [ { "exercise": "Sentadilla en jaca", "taskId": "ID_DEL_EJERCICIO_O_NULL", "sets": [ { "weightKg": 40, "reps": 10 } ], "notes": "opcional" } ]
  },
  "taskUpdates": [ // Si el usuario pide editar, completar, cambiar precio o borrar tareas existentes
    {
      "taskId": "ID_EXACTO_DE_LA_TAREA_EXISTENTE",
      "originalTitle": "Título original",
      "newTitle": "Nuevo título si cambia",
      "price": 3.5,
      "status": "completed", // o "pending"
      "deleted": false, // true si pidió eliminarla
      "listId": "id_nueva_lista",
      "sectionId": "id_nueva_seccion",
      "mediaStatus": "want_to_watch" | "in_progress" | "completed" | "favorite",
      "dueDate": "ISO 8601 o null",
      "reason": "Explicación de la modificación"
    }
  ],
  "tasks": [ // Solo para tareas NUEVAS
    {
      "title": "Título de la nueva tarea",
      "description": "Notas adicionales (opcional)",
      "listName": "Nombre de la lista recomendada",
      "listId": "id de la lista si coincide con una existente",
      "sectionId": "id de la sección si coincide con una existente",
      "dueDate": "ISO 8601 string o null",
      "timeOfDay": "morning" | "afternoon" | "night" | null,
      "price": number | null,
      "targetCount": number | null,
      "priority": "none" | "low" | "medium" | "high",
      "cycle": "cycle_day" | "cycle_week" | "cycle_month" | "cycle_year" | null,
      "people": ["Persona1", "Persona2"],
      "vibe": "✨ Especial",
      "mediaType": "series" | "movie" | "book" | "music" | "podcast" | "other" | null,
      "mediaStatus": "want_to_watch" | "in_progress" | "completed" | "dropped" | "favorite" | null
    }
  ]
}`;
  }

  /**
   * Gemini API LLM Integration with Multi-Model Fallback & Rich Intent Recognition
   */
  private static async callGemini(
    prompt: string,
    existingLists: CustomList[],
    history: { role: string; text: string }[] = [],
    apiKey: string,
    existingTasks?: Record<string, TaskItem> | TaskItem[],
    listSections?: ListSection[]
  ): Promise<ProposedBatch> {
    const tasksArr = existingTasks ? (Array.isArray(existingTasks) ? existingTasks : Object.values(existingTasks)) : [];
    const systemInstruction = this.buildSystemInstruction(existingLists, tasksArr, listSections);

    // Prepare conversational history payload (ensuring alternating user/model sequence)
    const contents: any[] = [];
    const recentHistory = history.slice(-8);
    for (const h of recentHistory) {
      const role = h.role === 'assistant' ? 'model' : 'user';
      if (contents.length > 0 && contents[contents.length - 1].role === role) {
        contents[contents.length - 1].parts[0].text += `\n${h.text}`;
      } else {
        contents.push({ role, parts: [{ text: h.text }] });
      }
    }

    const currentTurnText = contents.length === 0 
      ? `${systemInstruction}\n\nInstrucción del usuario:\n${prompt}`
      : prompt;

    if (contents.length === 0 || contents[contents.length - 1].role !== 'user') {
      contents.push({ role: 'user', parts: [{ text: currentTurnText }] });
    } else {
      contents[contents.length - 1].parts[0].text += `\n\n${currentTurnText}`;
    }

    // Multi-model fallback list in order of performance and availability
    const candidateModels = GEMINI_MODELS;
    let lastError: Error | null = null;

    for (const model of candidateModels) {
      const timeoutController = new AbortController();
      const timeoutId = setTimeout(() => timeoutController.abort(), 15000);
      try {
        const res = await geminiRequest(model, apiKey, {
          contents,
          systemInstruction: {
            parts: [{ text: systemInstruction }]
          },
          generationConfig: {
            responseMimeType: 'application/json',
            temperature: 0.1,
            maxOutputTokens: 4096,
            // Los 2.5 «piensan» antes de responder: para apuntar recordatorios basta con responder ya.
            ...(model.startsWith('gemini-2.5') ? { thinkingConfig: { thinkingBudget: 0 } } : {})
          }
        }, timeoutController.signal);

        if (!res.ok) {
          const errData = await res.json().catch(() => ({}));
          const errMsg = errData?.error?.message || `HTTP ${res.status} ${res.statusText}`;
          console.warn(`Gemini model ${model} failed (HTTP ${res.status}): ${errMsg}`);

          if (res.status === 401 || res.status === 403) {
            // Una clave inválida falla igual con cualquier modelo: no tiene sentido reintentar 6 veces.
            throw Object.assign(new Error(`Clave de API no válida o sin permisos: ${errMsg}`), { fatal: true });
          }

          lastError = new Error(errMsg);
          // Para 404 (modelo no encontrado en la versión), 429 (cuota excedida) o 500/503 (error temporal), intentar el siguiente modelo
          continue;
        }

        const data = await res.json();
        const candidateText = data.candidates?.[0]?.content?.parts?.[0]?.text;
        if (!candidateText) throw new Error('Respuesta vacía de Gemini');

        const parsed = JSON.parse(candidateText);
        return sanitizeProposedBatch({
          reply: parsed.reply || 'Aquí tienes la respuesta:',
          suggestedList: parsed.suggestedList,
          clarificationQuestions: parsed.clarificationQuestions,
          suggestedReplies: parsed.suggestedReplies,
          workoutLog: sanitizeWorkoutLog(parsed.workoutLog),
          taskUpdates: (parsed.taskUpdates || []).map((u: any) => ({
            ...u,
            selected: true
          })),
          tasks: (parsed.tasks || []).map((t: any, idx: number) => ({
            ...t,
            id: `gemini_task_${Date.now()}_${idx}`,
            selected: true
          }))
        }, existingLists);
      } catch (err: any) {
        if (err.fatal) throw err;
        lastError = err.name === 'AbortError' ? new Error(`Tiempo de espera agotado con ${model} (15s)`) : err;
        console.warn(`Error attempting Gemini with ${model}:`, lastError?.message);
      } finally {
        clearTimeout(timeoutId);
      }
    }

    throw lastError || new Error('No se pudo comunicar con Google Gemini');
  }

  /**
   * OpenAI API LLM Integration
   */
  private static async callOpenAI(
    prompt: string,
    existingLists: CustomList[],
    history: { role: string; text: string }[],
    apiKey: string,
    existingTasks?: Record<string, TaskItem> | TaskItem[],
    listSections?: ListSection[]
  ): Promise<ProposedBatch> {
    const tasksArr = existingTasks ? (Array.isArray(existingTasks) ? existingTasks : Object.values(existingTasks)) : [];
    const systemPrompt = this.buildSystemInstruction(existingLists, tasksArr, listSections);

    // OpenAI ya usa 'user'/'assistant' tal cual, a diferencia de Gemini — no hace falta
    // traducir el rol. Antes este historial se recibía pero nunca se usaba: cada turno se
    // mandaba sin memoria de los anteriores, así que una corrección ("¿y si a las 11?") no
    // tenía nada a lo que referirse.
    const historyMessages = history.slice(-8).map(h => ({
      role: h.role === 'assistant' ? 'assistant' as const : 'user' as const,
      content: h.text
    }));

    const timeoutController = new AbortController();
    const timeoutId = setTimeout(() => timeoutController.abort(), 15000);
    let res: Response;
    try {
      res = await fetch('https://api.openai.com/v1/chat/completions', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${apiKey}`
        },
        signal: timeoutController.signal,
        body: JSON.stringify({
          model: 'gpt-4o-mini',
          messages: [
            { role: 'system', content: systemPrompt },
            ...historyMessages,
            { role: 'user', content: prompt }
          ],
          response_format: { type: 'json_object' }
        })
      });
    } catch (err: any) {
      if (err.name === 'AbortError') throw new Error('Tiempo de espera agotado con OpenAI (15s)');
      throw err;
    } finally {
      clearTimeout(timeoutId);
    }

    if (!res.ok) {
      const errData = await res.json().catch(() => ({}));
      const errMsg = errData?.error?.message || `HTTP ${res.status} ${res.statusText}`;
      throw new Error(errMsg);
    }

    const data = await res.json();
    const content = data.choices?.[0]?.message?.content;
    if (!content) throw new Error('Respuesta vacía de OpenAI');
    const parsed = JSON.parse(content);
    return sanitizeProposedBatch({
      reply: parsed.reply || 'Aquí tienes tus recordatorios preparados:',
      suggestedList: parsed.suggestedList,
      clarificationQuestions: parsed.clarificationQuestions,
      suggestedReplies: parsed.suggestedReplies,
      workoutLog: sanitizeWorkoutLog(parsed.workoutLog),
      taskUpdates: (parsed.taskUpdates || []).map((u: any) => ({
        ...u,
        selected: true
      })),
      tasks: (parsed.tasks || []).map((t: any, idx: number) => ({
        ...t,
        id: `openai_task_${Date.now()}_${idx}`,
        selected: true
      }))
    }, existingLists);
  }

  /**
   * Generates a warm, narrative monthly recap of life experiences
   */
  public static async generateMonthlySummary(tasks: TaskItem[], monthName?: string): Promise<string> {
    if (!tasks || tasks.length === 0) {
      return `No tienes vivencias registradas en ${monthName || 'este mes'} todavía. ¡Añade recuerdos con tus personas cercanas para crear tu memoria mensual!`;
    }

    const uniquePeople = Array.from(new Set(tasks.flatMap(t => t.people || [])));
    const uniqueLocations = Array.from(new Set(tasks.map(t => t.locationName).filter(Boolean)));
    const sampleMemories = tasks.slice(0, 4).map(t => t.title).join(', ');

    // Check if cloud LLM is configured
    const config = this.getConfig();
    if (config.apiKey && config.provider === 'gemini') {
      try {
        const prompt = `Actúa como el cronista personal y biógrafo empático de Apple Journal. Redacta un resumen mensual cálido, emotivo y estructurado para ${monthName || 'este mes'} en español.
Total vivencias: ${tasks.length}
Vivencias destacadas:
${tasks.slice(0, 10).map(t => `- ${t.title} ${t.people?.length ? '(con ' + t.people.join(', ') + ')' : ''} ${t.locationName ? 'en ' + t.locationName : ''}`).join('\n')}
Redacta 2 o 3 párrafos de lectura agradable con emojis sutiles.`;

        for (const model of GEMINI_MODELS) {
          const controller = new AbortController();
          const timeoutId = setTimeout(() => controller.abort(), 15000);
          try {
            const res = await geminiRequest(model, config.apiKey, { contents: [{ parts: [{ text: prompt }] }] }, controller.signal);
            if (res.status === 401 || res.status === 403) break; // clave inválida: no insistir con otros modelos
            if (!res.ok) continue;
            const data = await res.json();
            const text = data?.candidates?.[0]?.content?.parts?.[0]?.text;
            if (text) return text.trim();
          } finally {
            clearTimeout(timeoutId);
          }
        }
      } catch (err) {
        console.warn('Gemini monthly summary error:', err);
      }
    }

    // High quality offline semantic narrative generator
    const companionsText = uniquePeople.length > 0
      ? `Las personas que más te han acompañado han sido **${uniquePeople.slice(0, 3).join(', ')}**${uniquePeople.length > 3 ? ` y ${uniquePeople.length - 3} personas más` : ''}.`
      : 'Has disfrutado de momentos de desarrollo e introspección personal.';

    const locationText = uniqueLocations.length > 0
      ? `Tus pasos te llevaron por lugares como **${uniqueLocations.join(', ')}**.`
      : '';

    const aiCompletedCount = tasks.filter(t => t.status === 'completed' && t.completedBy === 'ai').length;
    const userCompletedCount = tasks.filter(t => t.status === 'completed' && t.completedBy !== 'ai').length;
    const aiStatsText = aiCompletedCount > 0
      ? `\n\n🤖 **Asistencia digital**: ${aiCompletedCount} tarea${aiCompletedCount > 1 ? 's' : ''} técnica${aiCompletedCount > 1 ? 's fueron' : ' fue'} adelantada${aiCompletedCount > 1 ? 's' : ''} y resuelta${aiCompletedCount > 1 ? 's' : ''} de forma autónoma por la IA (${userCompletedCount} completada${userCompletedCount > 1 ? 's' : ''} por ti).`
      : '';

    return `✨ **Memoria de ${monthName || 'este mes'}:**

Ha sido un período lleno de vivencias y movimiento, sumando un total de **${tasks.length} momentos registrados en tu bitácora de vida**. Entre los momentos más señalados destacan: *${sampleMemories}*.

${companionsText} ${locationText}${aiStatsText}

Cada uno de estos instantes es un pedacito de tu historia personal. ¡Sigue coleccionando experiencias! 🌟`;
  }
}


