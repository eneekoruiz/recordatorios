// Task operations for the MCP server. They go through the app's own sync API
// with the user's session, so every change respects auth, merges with the
// same last-write-wins rule as the app (version, then updated_at) and reaches
// the user's other devices live over Server-Sent Events.

import { randomUUID } from 'node:crypto';

const PREFERENCES = /^user_preferences_/;
const PRIORITIES = ['none', 'low', 'medium', 'high'];

export function createApiClient({ baseUrl, token, email, password, fetchImpl = fetch }) {
  if (!baseUrl) throw new Error('RECORDATORIOS_API_URL is required (e.g. https://your-app.vercel.app).');
  const root = baseUrl.replace(/\/+$/, '');
  let session = token || null;

  async function login() {
    if (!email || !password) throw new Error('Set RECORDATORIOS_TOKEN, or RECORDATORIOS_EMAIL and RECORDATORIOS_PASSWORD.');
    const res = await fetchImpl(`${root}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email, password }),
    });
    if (!res.ok) throw new Error(`Login failed (${res.status}).`);
    const data = await res.json();
    if (typeof data?.token !== 'string') throw new Error('Login did not return a session.');
    session = data.token;
  }

  async function request(path, init = {}, retry = true) {
    if (!session) await login();
    const res = await fetchImpl(`${root}${path}`, {
      ...init,
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${session}`, ...(init.headers || {}) },
    });
    if ((res.status === 401 || res.status === 403) && retry && email && password) {
      session = null;
      return request(path, init, false);
    }
    if (!res.ok) throw new Error(`Request to ${path} failed (${res.status}).`);
    return res.json();
  }

  return {
    pull: () => request('/api/sync/pull?lastToken=0'),
    push: (body) => request('/api/sync/push', { method: 'POST', body: JSON.stringify(body) }),
  };
}

const live = (item) => item && !item.deleted_at;
const isDone = (task) => task.status === 'completed';

function publicTask(task, listsById) {
  return {
    id: task.id,
    title: task.title,
    status: task.status,
    list: task.categoryId ? (listsById.get(task.categoryId)?.name ?? task.categoryId) : null,
    listId: task.categoryId ?? null,
    dueDate: task.dueDate ?? null,
    priority: task.priority ?? 'none',
    flagged: Boolean(task.flagged),
    description: task.description ?? null,
    parentId: task.parentId ?? null,
  };
}

function bump(task, changes) {
  return { ...task, ...changes, version: (task.version || 1) + 1, updated_at: new Date().toISOString() };
}

function validDate(value) {
  if (value == null) return undefined;
  const time = Date.parse(value);
  if (!Number.isFinite(time)) throw new Error(`Invalid date: ${value}`);
  return new Date(time).toISOString();
}

export function createTaskTools(api) {
  async function snapshot() {
    const data = await api.pull();
    const lists = (data.lists || []).filter((l) => live(l) && !PREFERENCES.test(l.id));
    const tasks = (data.tasks || []).filter(live);
    return { lists, tasks, listsById: new Map(lists.map((l) => [l.id, l])) };
  }

  async function findTask(id) {
    const { tasks, listsById } = await snapshot();
    const task = tasks.find((t) => t.id === id);
    if (!task) throw new Error(`No task with id ${id}.`);
    return { task, listsById };
  }

  function resolveList(lists, listId) {
    if (listId == null) return undefined;
    const list = lists.find((l) => l.id === listId || l.name.toLowerCase() === String(listId).toLowerCase());
    if (!list) throw new Error(`No list "${listId}". Use list_lists to see the available lists.`);
    if (list.isFolder) throw new Error(`"${list.name}" is a folder, not a list.`);
    return list.id;
  }

  return {
    async listLists() {
      const { lists, tasks } = await snapshot();
      return lists.map((l) => ({
        id: l.id,
        name: l.name,
        isFolder: Boolean(l.isFolder),
        parentId: l.parentId ?? null,
        pending: tasks.filter((t) => t.categoryId === l.id && !isDone(t)).length,
      }));
    },

    async listTasks({ listId, status = 'pending', query, dueBefore } = {}) {
      const { lists, tasks, listsById } = await snapshot();
      const list = listId == null ? undefined : resolveList(lists, listId);
      const limit = dueBefore ? Date.parse(validDate(dueBefore)) : null;
      const needle = query?.toLowerCase();
      return tasks
        .filter((t) => (list ? t.categoryId === list : true))
        .filter((t) => (status === 'all' ? true : status === 'completed' ? isDone(t) : !isDone(t)))
        .filter((t) => (needle ? `${t.title} ${t.description ?? ''}`.toLowerCase().includes(needle) : true))
        .filter((t) => (limit != null ? t.dueDate && Date.parse(t.dueDate) <= limit : true))
        .sort((a, b) => (Date.parse(a.dueDate ?? '9999') - Date.parse(b.dueDate ?? '9999')) || a.title.localeCompare(b.title))
        .map((t) => publicTask(t, listsById));
    },

    async createTask({ title, listId, description, dueDate, priority, parentId }) {
      if (!title?.trim()) throw new Error('A task needs a title.');
      if (priority && !PRIORITIES.includes(priority)) throw new Error(`Priority must be one of ${PRIORITIES.join(', ')}.`);
      const { lists, listsById } = await snapshot();
      const now = new Date().toISOString();
      const task = {
        id: randomUUID(),
        user_id: '',
        type: 'task',
        title: title.trim(),
        status: 'pending',
        version: 1,
        created_at: now,
        updated_at: now,
        ...(listId != null && { categoryId: resolveList(lists, listId) }),
        ...(description && { description }),
        ...(dueDate && { dueDate: validDate(dueDate) }),
        ...(priority && { priority }),
        ...(parentId && { parentId }),
      };
      await api.push({ tasks: [task] });
      return publicTask(task, listsById);
    },

    async updateTask({ id, ...changes }) {
      const { task, listsById } = await findTask(id);
      const patch = {};
      if (changes.title !== undefined) {
        if (!changes.title.trim()) throw new Error('The title cannot be empty.');
        patch.title = changes.title.trim();
      }
      if (changes.description !== undefined) patch.description = changes.description;
      if (changes.dueDate !== undefined) patch.dueDate = changes.dueDate === null ? undefined : validDate(changes.dueDate);
      if (changes.priority !== undefined) {
        if (!PRIORITIES.includes(changes.priority)) throw new Error(`Priority must be one of ${PRIORITIES.join(', ')}.`);
        patch.priority = changes.priority;
      }
      if (changes.flagged !== undefined) patch.flagged = changes.flagged;
      if (changes.listId !== undefined) patch.categoryId = resolveList([...listsById.values()], changes.listId);
      const updated = bump(task, patch);
      await api.push({ tasks: [updated] });
      return publicTask(updated, listsById);
    },

    async completeTask({ id, completed = true }) {
      const { task, listsById } = await findTask(id);
      const now = Date.now();
      const updated = completed
        ? bump(task, { status: 'completed', completed_at: new Date(now).toISOString(), completionHistory: [...(task.completionHistory || []), now] })
        : bump(task, { status: 'pending', completed_at: undefined });
      await api.push({ tasks: [updated] });
      return publicTask(updated, listsById);
    },

    async deleteTask({ id }) {
      const { task } = await findTask(id);
      // Soft delete, like the app: the record syncs as deleted to every device.
      await api.push({ tasks: [bump(task, { deleted_at: new Date().toISOString() })] });
      return { id, deleted: true };
    },
  };
}
