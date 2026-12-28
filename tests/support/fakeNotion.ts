/** Una API de Notion de mentira, en memoria, con las reglas que importan aquí. */
type Json = Record<string, any>;

const id = (n: number) => n.toString(16).padStart(32, '0');
const clean = (value: string) => value.replace(/-/g, '');

export function fakeNotion(key: string) {
  let next = 1;
  const pages = new Map<string, Json>();
  const tables = new Map<string, Json>();
  const calls: string[] = [];
  let busy = 0;

  const typed = (columns: Json) => Object.fromEntries(Object.entries<Json>(columns).map(([name, column]) => [name, { ...column, type: Object.keys(column).find((k) => k !== 'type') }]));
  const addTable = (columns: Json, title: string, parent?: string) => {
    const table = { id: id(next++), source: id(next++), title, parent, columns: typed(columns), rows: new Map<string, Json>() };
    tables.set(table.id, table);
    return table;
  };
  const shown = (table: Json) => ({ id: table.id, url: `https://www.notion.so/${table.id}`, title: [{ plain_text: table.title }], data_sources: [{ id: table.source, name: table.title }] });
  const read = (row: Json, table: Json) => ({
    id: row.id, last_edited_by: { id: row.by }, last_edited_time: row.at,
    properties: Object.fromEntries(Object.entries<Json>(table.columns).map(([name, { type }]) => {
      const value = row.values[name]?.[type];
      const texts = (parts: Json[] = []) => parts.map((part) => ({ plain_text: part.text.content }));
      return [name, { type, [type]: type === 'title' || type === 'rich_text' ? texts(value) : value ?? (type === 'checkbox' ? false : null) }];
    })),
  });
  const write = (table: Json, row: Json, values: Json) => {
    for (const [name, value] of Object.entries<Json>(values)) {
      if (table.columns[name]?.type !== Object.keys(value)[0]) return [400, { message: `${name} is not a property that exists.` }];
      if (JSON.stringify(value).includes('"name":"') && /,/.test(value.select?.name ?? '')) return [400, { message: 'Invalid select option, commas not allowed' }];
    }
    Object.assign(row.values, values);
    row.by = 'bot';
    row.at = new Date().toISOString();
    return [200, read(row, table)];
  };

  const answer = (method: string, path: string, body: Json): [number, Json] => {
    const [, kind, raw, action] = path.split('?')[0].split('/');
    const target = raw ? clean(raw) : '';
    const bySource = [...tables.values()].find((table) => table.source === target);
    if (kind === 'users') return [200, { id: 'bot', type: 'bot' }];
    if (kind === 'databases' && method === 'GET') {
      if (pages.has(target)) return [400, { message: 'is a page, not a database' }];
      return tables.has(target) ? [200, shown(tables.get(target)!)] : [404, {}];
    }
    if (kind === 'databases') return pages.has(clean(body.parent.page_id)) ? [200, shown(addTable(body.initial_data_source.properties, body.title[0].text.content, clean(body.parent.page_id)))] : [404, {}];
    if (kind === 'blocks') return pages.has(target) ? [200, { results: [...tables.values()].filter((table) => table.parent === target).map((table) => ({ id: table.id, type: 'child_database', child_database: { title: table.title } })) }] : [404, {}];
    if (kind === 'data_sources' && bySource) {
      if (method === 'GET') return [200, { id: target, properties: bySource.columns }];
      if (method === 'PATCH') { Object.assign(bySource.columns, typed(body.properties)); return [200, {}]; }
      if (action === 'query') {
        const all = [...bySource.rows.values()].filter((row) => !row.trashed);
        const from = Number(body.start_cursor ?? 0);
        const until = from + body.page_size;
        return [200, { results: all.slice(from, until).map((row) => read(row, bySource)), has_more: until < all.length, next_cursor: until < all.length ? String(until) : null }];
      }
    }
    if (kind === 'pages' && method === 'POST') {
      const table = [...tables.values()].find((one) => one.source === clean(body.parent.data_source_id))!;
      const row = { id: id(next++), values: {} };
      const result = write(table, row, body.properties) as [number, Json];
      if (result[0] === 200) table.rows.set(row.id, row);
      return result;
    }
    if (kind === 'pages') {
      const table = [...tables.values()].find((one) => one.rows.has(target));
      if (!table) return [404, {}];
      const row = table.rows.get(target)!;
      if (body.in_trash) { row.trashed = true; return [200, {}]; }
      return write(table, row, body.properties) as [number, Json];
    }
    return [404, {}];
  };

  return {
    calls,
    addPage: () => { const page = id(next++); pages.set(page, {}); return page; },
    addTable,
    tables,
    /** Las próximas `n` peticiones contestan «demasiado deprisa». */
    slowDown: (n: number) => { busy = n; },
    /** Alguien marca o cambia una fila a mano en Notion. */
    editByHand: (row: Json, values: Json, at: string) => { Object.assign(row.values, values); row.by = 'persona'; row.at = at; },
    fetch: async (url: string, init: Json): Promise<Response> => {
      const path = url.slice('https://api.notion.com/v1'.length);
      calls.push(`${init.method} ${path.replace(/[0-9a-f-]{32,36}/, ':id')}`);
      if (init.headers.Authorization !== `Bearer ${key}`) return Response.json({}, { status: 401 });
      if (busy > 0) { busy--; return Response.json({}, { status: 429, headers: { 'retry-after': '0.01' } }); }
      const [status, body] = answer(init.method, path, init.body ? JSON.parse(init.body) : {});
      return Response.json(body, { status });
    },
  };
}
