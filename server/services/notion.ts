/**
 * Llevar una lista a una tabla de Notion y saber qué se ha marcado allí.
 * Notion no admite llamadas desde el navegador, así que pasan por aquí. La clave llega en cada
 * petición, se usa y se olvida: no se guarda ni se escribe en ningún registro.
 */
const API = 'https://api.notion.com/v1';
const VERSION = '2025-09-03';
const TIMEOUT_MS = 15_000;
const MAX_ROWS = 2000;
const TABLE = 'Recordatorios';

const COLUMNS = {
  Hecho: { checkbox: {} },
  Fecha: { date: {} },
  Prioridad: { select: { options: [{ name: 'Alta', color: 'red' }, { name: 'Media', color: 'orange' }, { name: 'Baja', color: 'blue' }] } },
  Lista: { select: {} },
  Notas: { rich_text: {} },
  Recordatorio: { url: {} },
};

type Json = Record<string, any>;

export interface NotionRow {
  title: string;
  done: boolean;
  /** «2026-12-28», o con hora y huso: «2026-12-28T18:30:00+01:00». */
  date: string | null;
  priority: string | null;
  list: string;
  notes: string;
  /** Enlace que abre el recordatorio en la aplicación. También dice qué fila es la de cada uno. */
  link: string;
}

export class NotionError extends Error {
  readonly status: number;
  constructor(message: string, status: number) {
    super(message);
    this.status = status;
  }
}

const REASONS: Record<number, string> = {
  401: 'Notion no acepta esa clave. Cópiala otra vez desde tu integración.',
  403: 'A tu integración le falta permiso para leer y escribir en esa página.',
  404: 'Notion no encuentra esa página. Ábrela en Notion y conéctala con tu integración: ··· → Conexiones.',
  429: 'Notion pide ir más despacio. Espera un minuto y vuelve a intentarlo.',
};

async function call(key: string, method: string, path: string, body?: Json): Promise<Json> {
  for (let attempt = 1; ; attempt++) {
    let response: Response;
    try {
      response = await fetch(`${API}${path}`, {
        method,
        headers: { Authorization: `Bearer ${key}`, 'Notion-Version': VERSION, 'Content-Type': 'application/json' },
        body: body && JSON.stringify(body),
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
    } catch {
      throw new NotionError('Notion no responde. Inténtalo dentro de un momento.', 504);
    }
    if (response.ok) return await response.json() as Json;
    // Admite unas tres peticiones por segundo; cuando se pasa, dice cuánto hay que esperar.
    const wait = Number(response.headers.get('retry-after')) || 1;
    if (response.status === 429 && attempt < 4 && wait <= 10) {
      await new Promise((resolve) => { setTimeout(resolve, wait * 1000); });
      continue;
    }
    throw new NotionError(REASONS[response.status] ?? 'Notion no ha podido guardar los cambios. Inténtalo dentro de un momento.', response.status);
  }
}

/** Lo mismo, pero null si ahí no hay nada de ese tipo (o la integración no lo ve). */
async function look(key: string, path: string): Promise<Json | null> {
  try {
    return await call(key, 'GET', path);
  } catch (error) {
    if (error instanceof NotionError && (error.status === 404 || error.status === 400)) return null;
    throw error;
  }
}

/** El identificador que llevan al final los enlaces de Notion, o él mismo, con guiones o sin ellos. */
export function notionId(link: string): string | null {
  const last = link.trim().split(/[?#]/)[0].replace(/\/+$/, '').split('/').pop() ?? '';
  return last.replace(/-/g, '').match(/[0-9a-f]{32}$/i)?.[0].toLowerCase() ?? null;
}

/** La tabla de dentro de una página: la que ya hizo la aplicación o, si no hay, una nueva. */
async function tableInside(key: string, page: string): Promise<Json> {
  const { results } = await call(key, 'GET', `/blocks/${page}/children?page_size=100`);
  const own = results.find((block: Json) => block.type === 'child_database' && block.child_database?.title === TABLE);
  if (own) return call(key, 'GET', `/databases/${own.id}`);
  return call(key, 'POST', '/databases', {
    parent: { type: 'page_id', page_id: page },
    title: [{ text: { content: TABLE } }],
    is_inline: true,
    initial_data_source: { properties: { Nombre: { title: {} }, ...COLUMNS } },
  });
}

/** Con la clave y el enlace de una página o de una tabla, deja la tabla lista para recibir recordatorios. */
export async function connect(key: string, link: string) {
  const id = notionId(link);
  if (!id) throw new NotionError('Ese enlace no es de Notion. Abre la página y usa «Copiar enlace».', 400);
  const table = await look(key, `/databases/${id}`) ?? await tableInside(key, id);
  const source: string | undefined = table.data_sources?.[0]?.id;
  if (!source) throw new NotionError('Esa tabla está enlazada desde otro sitio. Usa el enlace de la original.', 400);
  const { properties } = await call(key, 'GET', `/data_sources/${source}`);
  const missing = Object.entries(COLUMNS).filter(([name]) => !properties[name]);
  if (missing.length) await call(key, 'PATCH', `/data_sources/${source}`, { properties: Object.fromEntries(missing) });
  return { source, name: plain(table.title) || TABLE, url: String(table.url ?? '') };
}

const plain = (text: Json[] = []) => text.map((part) => part.plain_text ?? '').join('');
/** Notion no admite más de 2000 caracteres seguidos. */
const text = (value: string) => (value ? [{ text: { content: value.slice(0, 2000) } }] : []);
/** Ni comas en el nombre de una opción. */
const option = (value: string | null) => (value ? { name: value.replace(/,/g, ' ').slice(0, 100) } : null);

/** Las filas que puso la aplicación: qué dicen, si están hechas y si alguien las ha tocado a mano. */
export async function rows(key: string, source: string) {
  const bot = (await call(key, 'GET', '/users/me')).id;
  const found: (NotionRow & { page: string; byHand: boolean; editedAt: string })[] = [];
  let seen = 0;
  let cursor: string | null = null;
  do {
    const page: Json = await call(key, 'POST', `/data_sources/${source}/query`, { page_size: 100, ...(cursor && { start_cursor: cursor }) });
    for (const { id, properties: is, last_edited_by, last_edited_time } of page.results) {
      const link = is.Recordatorio?.url;
      if (!link) continue;
      const title = Object.values<Json>(is).find((column) => column.type === 'title');
      found.push({
        page: id, link, byHand: last_edited_by?.id !== bot, editedAt: last_edited_time,
        title: plain(title?.title), done: is.Hecho?.checkbox === true, date: is.Fecha?.date?.start ?? null,
        priority: is.Prioridad?.select?.name ?? null, list: is.Lista?.select?.name ?? '', notes: plain(is.Notas?.rich_text),
      });
    }
    seen += page.results.length;
    cursor = page.has_more ? page.next_cursor : null;
  } while (cursor && seen < MAX_ROWS);
  return found;
}

/** Escribe unas pocas filas: las que traen página se actualizan y las demás se crean. Las que sobran van a su papelera. */
export async function send(key: string, source: string, put: (NotionRow & { page?: string })[], remove: string[]) {
  const { properties } = await call(key, 'GET', `/data_sources/${source}`);
  const title = Object.keys(properties).find((name) => properties[name].type === 'title') ?? 'Nombre';
  const columns = (row: NotionRow) => {
    const all: Json = {
      Hecho: { checkbox: row.done },
      Fecha: { date: row.date ? { start: row.date } : null },
      Prioridad: { select: option(row.priority) },
      Lista: { select: option(row.list) },
      Notas: { rich_text: text(row.notes) },
      Recordatorio: { url: row.link },
    };
    // Si en su tabla una columna ya no está o es de otro tipo, se respeta y no se escribe.
    const usable = Object.entries<Json>(all).filter(([name, value]) => properties[name]?.type === Object.keys(value)[0]);
    return { [title]: { title: text(row.title) }, ...Object.fromEntries(usable) };
  };
  const work = [
    ...put.map((row) => () => (row.page
      ? call(key, 'PATCH', `/pages/${row.page}`, { properties: columns(row) })
      : call(key, 'POST', '/pages', { parent: { type: 'data_source_id', data_source_id: source }, properties: columns(row) }))),
    ...remove.map((page) => () => call(key, 'PATCH', `/pages/${page}`, { in_trash: true })),
  ];
  // De tres en tres, que es el ritmo que admite Notion.
  while (work.length) await Promise.all(work.splice(0, 3).map((write) => write()));
}
