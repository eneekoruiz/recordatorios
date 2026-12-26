/**
 * Importación en lote determinista (sin LLM): cuando el usuario adjunta un documento o pega
 * una lista de líneas y dice a qué lista va, cada línea es una tarea. Antes esto pasaba por
 * el modelo o por el extractor local de frases: el modelo resumía/omitía líneas, el extractor
 * no entendía «importa esto a la lista X tipo Y» y las tareas caían en la bandeja o en listas
 * inferidas, y al confirmar se contaban las propuestas, no las realmente añadidas.
 *
 * Aquí no se escribe nada: se devuelve una propuesta revisable con conteos (líneas leídas,
 * tareas propuestas, duplicados detectados) para que el usuario confirme antes de guardar.
 */
import type { CustomList, ListType, TaskItem } from '../models/Task';
import type { ProposedBatch, ProposedTask } from '../services/AIService';

export interface ImportReport {
  /** Líneas con contenido leídas del documento/texto. */
  sourceLines: number;
  /** Tareas que se proponen crear. */
  proposed: number;
  /** Títulos que ya existen en la lista destino o se repiten en el propio lote. */
  duplicates: string[];
  /** Lista destino (existente o por crear). */
  targetListName: string;
  targetListIsNew: boolean;
  warnings: string[];
}

const norm = (s: string) => (s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').trim();

const TYPE_WORDS: Array<[RegExp, ListType]> = [
  [/propositos?|metas?|suenos?/, 'goals'],
  [/bitacora|que he hecho/, 'que_he_hecho'],
  [/biblioteca/, 'library'],
  [/eventos?|contador/, 'events'],
  [/compra/, 'shopping'],
  [/gimnasio/, 'gym'],
  [/rutinas?/, 'routines'],
  [/caducidades/, 'caducidades'],
  [/checklist|simple/, 'simple'],
];

export function listTypeFromWords(text: string): ListType | undefined {
  const t = norm(text);
  const m = t.match(/tipo\s+([a-z ]{3,30})/);
  const scope = m ? m[1] : '';
  if (!scope) return undefined;
  for (const [re, type] of TYPE_WORDS) if (re.test(scope)) return type;
  return undefined;
}

/** Nombre de lista destino dicho en la instrucción: «lista "X"», «a la lista X», «en X:». */
export function targetListNameFromInstruction(instruction: string, lists: CustomList[]): string | undefined {
  const quoted = instruction.match(/lista\s+["«]([^"»\n]{2,60})["»]/i);
  if (quoted) return quoted[1].trim();
  // Una lista existente nombrada en la instrucción manda sobre la regex de nombre libre
  // («a la lista Compra estas tareas» es Compra, no una lista llamada «Compra estas tareas»).
  const mentioned = lists
    .filter(l => l.name.length > 3 && norm(instruction).includes(norm(l.name)))
    .sort((a, b) => b.name.length - a.name.length)[0];
  if (mentioned) return mentioned.name;
  const named = instruction.match(/(?:a\s+la\s+lista|en\s+la\s+lista|lista)\s+([A-ZÁÉÍÓÚÑ][^,.;:\n]{1,50}?)(?:\s+tipo\b|\s+con\b|,|;|:|$)/);
  if (named) {
    const name = named[1].trim();
    // «lista de la compra» nombra una lista existente si la hay; si no, no inventamos «De la compra».
    const existing = lists.find(l => norm(l.name) === norm(name) || norm(name).endsWith(norm(l.name)));
    return existing ? existing.name : name;
  }
  const existing = lists.find(l => l.name.length > 3 && norm(instruction).includes(norm(l.name)));
  return existing?.name;
}

/** Separa instrucción y documento: el modal adjunta «[Documento adjunto: nombre]\n<texto>». */
export function splitInstructionAndDocument(message: string): { instruction: string; document?: string } {
  const marker = message.match(/\[Documento adjunto:[^\]]*\]\s*\n?/);
  if (marker && marker.index !== undefined) {
    return { instruction: message.slice(0, marker.index).trim(), document: message.slice(marker.index + marker[0].length) };
  }
  const extract = message.match(/extrae[^\n]*documento[^\n]*:\s*\n/i);
  if (extract && extract.index !== undefined) {
    return { instruction: message.slice(0, extract.index + extract[0].length).trim(), document: message.slice(extract.index + extract[0].length) };
  }
  return { instruction: message.trim() };
}

const isBatchInstruction = (instruction: string) =>
  /\b(importa|importar|anade|añade|agrega|mete|crea|apunta|guarda)\b/i.test(instruction)
  && /\b(lista|documento|archivo|tareas|recordatorios|lineas|líneas|todo)\b/i.test(instruction);

/** Una línea = una tarea. «Título — nota», «Título (fecha: 2027-04-01)», viñetas y numeración fuera. */
export function parseBatchLines(document: string): Array<{ title: string; description?: string; dueDate?: string; cycle?: ProposedTask['cycle'] }> {
  const out: Array<{ title: string; description?: string; dueDate?: string; cycle?: ProposedTask['cycle'] }> = [];
  for (const raw of document.split(/\r?\n/)) {
    let line = raw.replace(/^\s*(?:[-*•·]|\d+[.)])\s+/, '').trim();
    if (!line || line.startsWith('[Documento adjunto:') || /^por favor, extrae/i.test(line)) continue;
    let dueDate: string | undefined;
    let cycle: ProposedTask['cycle'];
    const fecha = line.match(/\(\s*fecha:\s*(\d{4}-\d{2}-\d{2})\s*\)/i);
    if (fecha) { dueDate = `${fecha[1]}T12:00:00.000Z`; line = line.replace(fecha[0], '').trim(); }
    const anual = line.match(/\(\s*cada\s+año\s+el\s+(\d{1,2})\s+de\s+([a-záéíóúñ]+)\s*\)/i);
    if (anual) {
      const months: Record<string, number> = { enero: 0, febrero: 1, marzo: 2, abril: 3, mayo: 4, junio: 5, julio: 6, agosto: 7, septiembre: 8, octubre: 9, noviembre: 10, diciembre: 11 };
      const month = months[norm(anual[2])];
      if (month !== undefined) {
        const now = new Date();
        let year = now.getFullYear();
        if (new Date(year, month, Number(anual[1])) < now) year += 1;
        dueDate = new Date(Date.UTC(year, month, Number(anual[1]), 12)).toISOString();
        cycle = 'cycle_year';
      }
      line = line.replace(anual[0], '').trim();
    }
    const sep = line.match(/^(.{2,}?)\s+[—–]\s+(.+)$/);
    const title = (sep ? sep[1] : line).trim();
    const description = sep ? sep[2].trim() : undefined;
    if (!title) continue;
    out.push({ title, ...(description ? { description } : {}), ...(dueDate ? { dueDate } : {}), ...(cycle ? { cycle } : {}) });
  }
  return out;
}

/**
 * Si el mensaje es una importación en lote (documento adjunto, o instrucción de importar con
 * varias líneas), devuelve la propuesta determinista. Si no, null y sigue el flujo normal.
 */
export function buildBatchImport(
  message: string,
  lists: CustomList[],
  existingTasks: TaskItem[] = [],
): ProposedBatch | null {
  const { instruction, document } = splitInstructionAndDocument(message);
  let body = document;
  if (body === undefined) {
    const lines = message.split(/\r?\n/).map(l => l.trim()).filter(Boolean);
    if (lines.length < 4 || !isBatchInstruction(lines[0])) return null;
    body = lines.slice(1).join('\n');
  } else if (instruction && !isBatchInstruction(instruction) && !/extrae/i.test(instruction)) {
    // Documento adjunto con otra petición (resumir, preguntar): no es una importación.
    return null;
  }

  const parsed = parseBatchLines(body);
  if (parsed.length === 0) {
    return {
      reply: '⚠️ No he encontrado ninguna línea aprovechable en el documento, así que no he propuesto nada. Revisa que sea texto (una tarea por línea) y vuelve a adjuntarlo.',
      tasks: [],
    };
  }

  const targetName = targetListNameFromInstruction(instruction, lists);
  const existingList = targetName ? lists.find(l => norm(l.name) === norm(targetName)) : undefined;
  const warnings: string[] = [];
  if (!targetName) warnings.push('No has dicho a qué lista va: revísalo antes de confirmar.');

  const inTarget = new Set(
    existingTasks
      .filter(t => !t.deleted_at && existingList && t.categoryId === existingList.id)
      .map(t => norm(t.title)),
  );
  const seen = new Set<string>();
  const duplicates: string[] = [];
  const tasks: ProposedTask[] = [];
  parsed.forEach((p, idx) => {
    const key = norm(p.title);
    if (inTarget.has(key) || seen.has(key)) { duplicates.push(p.title); return; }
    seen.add(key);
    tasks.push({
      id: `import_${idx}`,
      title: p.title,
      description: p.description,
      dueDate: p.dueDate,
      cycle: p.cycle,
      listId: existingList?.id,
      listName: existingList?.name || targetName || 'Bandeja de entrada',
      priority: 'none',
      selected: true,
    } as ProposedTask);
  });

  const report: ImportReport = {
    sourceLines: parsed.length,
    proposed: tasks.length,
    duplicates,
    targetListName: existingList?.name || targetName || 'Bandeja de entrada',
    targetListIsNew: Boolean(targetName && !existingList),
    warnings,
  };
  const dupNote = duplicates.length ? ` ${duplicates.length} ya existían o se repetían y no se duplican: ${duplicates.slice(0, 5).join('; ')}${duplicates.length > 5 ? '…' : ''}.` : '';
  const newNote = report.targetListIsNew ? ` Se creará la lista «${report.targetListName}» al confirmar.` : '';
  return {
    reply: `He leído **${report.sourceLines} líneas** y propongo **${report.proposed} tareas** para «${report.targetListName}».${newNote}${dupNote} Revísalas y confirma para guardarlas; todavía no se ha escrito nada.`,
    tasks,
    ...(report.targetListIsNew ? { suggestedList: { name: report.targetListName, color: '#007aff', icon: 'list', listType: listTypeFromWords(instruction) } } : {}),
    importReport: report,
  };
}

/** Sanea lo que devuelve un LLM: fuera títulos vacíos y duplicados del lote; lista inválida se avisa. */
export function sanitizeProposedBatch(batch: ProposedBatch, lists: CustomList[]): ProposedBatch {
  const warnings: string[] = [];
  const seen = new Set<string>();
  const tasks = (batch.tasks || []).filter(t => {
    const title = (t.title || '').trim();
    if (!title) { warnings.push('El modelo propuso una tarea sin título y se ha descartado.'); return false; }
    const key = `${norm(title)}|${t.listId || norm(t.listName || '')}`;
    if (seen.has(key)) { warnings.push(`Duplicada en la propuesta y descartada: «${title}».`); return false; }
    seen.add(key);
    if (t.listId && t.listId !== 'que_he_hecho' && t.listId !== 'caducidades' && !lists.some(l => l.id === t.listId) && !batch.suggestedList) {
      warnings.push(`«${title}» venía con una lista que no existe; irá a la bandeja si confirmas.`);
      t.listId = undefined;
      t.listName = 'Bandeja de entrada';
    }
    return true;
  });
  let reply = batch.reply || '';
  // Éxito fingido: el modelo dice que ya añadió algo pero no propone ninguna tarea.
  if (tasks.length === 0 && !(batch.taskUpdates?.length) && /\b(he añadido|he creado|he importado|añadid[oa]s?|guardad[oa]s?|listo,? ya)\b/i.test(reply)) {
    reply = `⚠️ El modelo dijo que lo había hecho, pero no propuso ninguna tarea, así que **no se ha guardado nada**. Reformula la petición o adjunta el documento para importarlo línea a línea.\n\n${reply}`;
  }
  if (warnings.length) reply = `${reply}\n\n⚠️ ${warnings.join(' ')}`;
  return { ...batch, reply, tasks };
}
