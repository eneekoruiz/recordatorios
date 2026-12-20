#!/usr/bin/env node
// Recordatorios MCP server (stdio). Lets an AI assistant read and manage your
// lists and tasks through the app's API, with your own account.
//
//   RECORDATORIOS_API_URL   https://<your deployment>
//   RECORDATORIOS_TOKEN     a session token, or:
//   RECORDATORIOS_EMAIL / RECORDATORIOS_PASSWORD
//
// Run with: npm run mcp

import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { z } from 'zod';
import { createApiClient, createTaskTools } from './core.js';

export function buildServer(tools) {
  const server = new McpServer({ name: 'recordatorios', version: '1.0.0' });
  const reply = (run) => async (args) => {
    try {
      return { content: [{ type: 'text', text: JSON.stringify(await run(args), null, 2) }] };
    } catch (error) {
      return { isError: true, content: [{ type: 'text', text: error instanceof Error ? error.message : String(error) }] };
    }
  };
  const listRef = z.string().describe('List id or list name (see list_lists).');
  const date = z.string().describe('ISO 8601 date or date-time, e.g. 2026-12-24 or 2026-12-24T18:00:00+01:00.');
  const priority = z.enum(['none', 'low', 'medium', 'high']);

  server.registerTool('list_lists', {
    title: 'List lists',
    description: 'Lists and folders with their pending task counts.',
    annotations: { readOnlyHint: true },
  }, reply(() => tools.listLists()));

  server.registerTool('list_tasks', {
    title: 'List tasks',
    description: 'Tasks, soonest due first. Filter by list, status, text or due date.',
    inputSchema: {
      listId: listRef.optional(),
      status: z.enum(['pending', 'completed', 'all']).optional().describe('Defaults to pending.'),
      query: z.string().optional().describe('Text to search in title and description.'),
      dueBefore: date.optional(),
    },
    annotations: { readOnlyHint: true },
  }, reply((args) => tools.listTasks(args)));

  server.registerTool('create_task', {
    title: 'Create task',
    description: 'Creates a task. It appears on the user\'s devices right away.',
    inputSchema: {
      title: z.string().min(1),
      listId: listRef.optional(),
      description: z.string().optional(),
      dueDate: date.optional(),
      priority: priority.optional(),
      parentId: z.string().optional().describe('Make it a subtask of this task id.'),
    },
  }, reply((args) => tools.createTask(args)));

  server.registerTool('update_task', {
    title: 'Update task',
    description: 'Changes a task\'s title, notes, due date (null clears it), priority, flag or list.',
    inputSchema: {
      id: z.string(),
      title: z.string().optional(),
      description: z.string().optional(),
      dueDate: date.nullable().optional(),
      priority: priority.optional(),
      flagged: z.boolean().optional(),
      listId: listRef.optional(),
    },
    annotations: { idempotentHint: true },
  }, reply((args) => tools.updateTask(args)));

  server.registerTool('complete_task', {
    title: 'Complete task',
    description: 'Marks a task as done, or pending again with completed=false.',
    inputSchema: { id: z.string(), completed: z.boolean().optional() },
    annotations: { idempotentHint: true },
  }, reply((args) => tools.completeTask(args)));

  server.registerTool('delete_task', {
    title: 'Delete task',
    description: 'Deletes a task on every device.',
    inputSchema: { id: z.string() },
    annotations: { destructiveHint: true },
  }, reply((args) => tools.deleteTask(args)));

  return server;
}

const isMain = import.meta.url === `file://${process.argv[1]}`;
if (isMain) {
  const api = createApiClient({
    baseUrl: process.env.RECORDATORIOS_API_URL,
    token: process.env.RECORDATORIOS_TOKEN,
    email: process.env.RECORDATORIOS_EMAIL,
    password: process.env.RECORDATORIOS_PASSWORD,
  });
  await buildServer(createTaskTools(api)).connect(new StdioServerTransport());
}
