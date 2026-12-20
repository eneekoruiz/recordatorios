import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { createApiClient, createTaskTools } from '../server/mcp/core.js';
import { buildServer } from '../server/mcp/index.js';

// Same storage rule as POST /api/sync/push: upsert by id, keep the payload.
function fakeApi(seed = {}) {
  const store = { tasks: new Map(), lists: new Map() };
  for (const t of seed.tasks || []) store.tasks.set(t.id, t);
  for (const l of seed.lists || []) store.lists.set(l.id, l);
  const pushes = [];
  return {
    pushes,
    store,
    pull: async () => ({ tasks: [...store.tasks.values()], lists: [...store.lists.values()], cycles: [], listSections: [] }),
    push: async (body) => { pushes.push(structuredClone(body)); for (const t of body.tasks || []) store.tasks.set(t.id, t); return { success: true }; },
  };
}

const seed = () => fakeApi({
  lists: [
    { id: 'gym', name: 'Gimnasio', color: 'blue' },
    { id: 'home', name: 'Casa', color: 'amber', isFolder: true },
    { id: 'user_preferences_app_settings', name: 'settings', color: '' },
  ],
  tasks: [
    { id: 't1', title: 'Sentadilla', status: 'pending', categoryId: 'gym', version: 1, updated_at: '2026-01-01T00:00:00Z', dueDate: '2026-12-22T10:00:00.000Z' },
    { id: 't2', title: 'Press banca', status: 'completed', categoryId: 'gym', version: 3, updated_at: '2026-01-01T00:00:00Z' },
    { id: 't3', title: 'Borrada', status: 'pending', categoryId: 'gym', version: 1, deleted_at: '2026-01-02T00:00:00Z' },
  ],
});

test('lists hide app preferences and count pending tasks', async () => {
  const lists = await createTaskTools(seed()).listLists();
  assert.deepEqual(lists.map((l) => [l.name, l.pending]), [['Gimnasio', 1], ['Casa', 0]]);
});

test('list_tasks filters by status, list name, text and due date, and skips deleted tasks', async () => {
  const tools = createTaskTools(seed());
  assert.deepEqual((await tools.listTasks()).map((t) => t.id), ['t1']);
  assert.deepEqual((await tools.listTasks({ listId: 'gimnasio', status: 'all' })).map((t) => t.id), ['t1', 't2']);
  assert.deepEqual((await tools.listTasks({ status: 'all', query: 'banca' })).map((t) => t.id), ['t2']);
  assert.deepEqual(await tools.listTasks({ dueBefore: '2026-12-01' }), []);
  await assert.rejects(tools.listTasks({ listId: 'nope' }), /No list/);
});

test('create, update, complete and delete push app-compatible records that win the merge', async () => {
  const api = seed();
  const tools = createTaskTools(api);
  const created = await tools.createTask({ title: '  Remo  ', listId: 'Gimnasio', dueDate: '2026-12-24', priority: 'high' });
  const stored = api.store.tasks.get(created.id);
  assert.equal(stored.title, 'Remo');
  assert.equal(stored.categoryId, 'gym');
  assert.equal(stored.type, 'task');
  assert.equal(stored.version, 1);
  assert.equal(stored.dueDate, '2026-12-24T00:00:00.000Z');

  await tools.updateTask({ id: 't1', title: 'Sentadilla búlgara', dueDate: null });
  assert.equal(api.store.tasks.get('t1').title, 'Sentadilla búlgara');
  assert.equal(api.store.tasks.get('t1').dueDate, undefined);
  assert.equal(api.store.tasks.get('t1').version, 2);

  await tools.completeTask({ id: 't1' });
  const done = api.store.tasks.get('t1');
  assert.equal(done.status, 'completed');
  assert.equal(done.version, 3);
  assert.ok(Date.parse(done.updated_at) > Date.parse('2026-01-01T00:00:00Z'));
  assert.equal(done.completionHistory.length, 1);

  await tools.deleteTask({ id: 't1' });
  assert.ok(api.store.tasks.get('t1').deleted_at);
  assert.deepEqual((await tools.listTasks({ status: 'all' })).map((t) => t.id).includes('t1'), false);
});

test('invalid input is rejected before anything is pushed', async () => {
  const api = seed();
  const tools = createTaskTools(api);
  await assert.rejects(tools.createTask({ title: '   ' }), /title/);
  await assert.rejects(tools.createTask({ title: 'x', dueDate: 'mañana' }), /Invalid date/);
  await assert.rejects(tools.createTask({ title: 'x', listId: 'Casa' }), /folder/);
  await assert.rejects(tools.completeTask({ id: 'missing' }), /No task/);
  assert.equal(api.pushes.length, 0);
});

test('the API client logs in, sends the bearer token and re-logs in once after expiry', async () => {
  const calls = [];
  let tokens = 0;
  const fetchImpl = async (url, init) => {
    calls.push([url, init.headers?.Authorization ?? null]);
    if (url.endsWith('/api/auth/login')) return Response.json({ token: `tok${++tokens}` });
    if (init.headers.Authorization === 'Bearer tok1') return new Response('', { status: 401 });
    return Response.json({ tasks: [], lists: [] });
  };
  const api = createApiClient({ baseUrl: 'https://app.test/', email: 'a@b.c', password: 'pw', fetchImpl });
  await api.pull();
  assert.deepEqual(calls.map(([url, auth]) => [url.replace('https://app.test', ''), auth]), [
    ['/api/auth/login', null],
    ['/api/sync/pull?lastToken=0', 'Bearer tok1'],
    ['/api/auth/login', null],
    ['/api/sync/pull?lastToken=0', 'Bearer tok2'],
  ]);
});

test('an MCP client can discover and call the tools', async () => {
  const api = seed();
  const [clientSide, serverSide] = InMemoryTransport.createLinkedPair();
  await buildServer(createTaskTools(api)).connect(serverSide);
  const client = new Client({ name: 'test', version: '1.0.0' });
  await client.connect(clientSide);

  const { tools } = await client.listTools();
  assert.deepEqual(tools.map((t) => t.name).sort(), ['complete_task', 'create_task', 'delete_task', 'list_lists', 'list_tasks', 'update_task']);

  const created = await client.callTool({ name: 'create_task', arguments: { title: 'Dominadas', listId: 'gym' } });
  assert.equal(JSON.parse(created.content[0].text).list, 'Gimnasio');

  const failed = await client.callTool({ name: 'complete_task', arguments: { id: 'missing' } });
  assert.equal(failed.isError, true);
  await client.close();
});
