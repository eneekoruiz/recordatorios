import { describe, it, expect, beforeEach } from 'vitest';
import { handleMcpRequest } from '../../server/mcp.js';
import { createMemoryPrisma } from '../support/memoryPrisma.js';

const U = 'u1';
let prisma;
const now = new Date().toISOString();
const addTask = (id, payload = {}) =>
  prisma.task.create({ data: { id: `${U}:${id}`, userId: U, payload: { id, title: id, categoryId: 'gimnasio', status: 'pending', version: 1, cycle_id: 'cycle_week', updated_at: now, ...payload } } });
const call = async (name, args) => {
  const res = await handleMcpRequest({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args } }, prisma, U);
  return res.result ? JSON.parse(res.result.content[0].text) : res;
};
const all = async () => (await prisma.task.findMany({ where: { userId: U } })).map((r) => r.payload);

describe('MCP — log_workout', () => {
  beforeEach(async () => {
    prisma = createMemoryPrisma();
    await prisma.list.create({ data: { id: `${U}:gimnasio`, userId: U, payload: { id: 'gimnasio', name: 'Gimnasio' } } });
    await addTask('sq', { title: 'Sentadilla en multipower', targetCount: 4 });
    await addTask('bp', { title: 'Press horizontal en máquina', targetCount: 3 });
  });

  it('is listed as a tool', async () => {
    const res = await handleMcpRequest({ jsonrpc: '2.0', id: 1, method: 'tools/list' }, prisma, U);
    expect(res.result.tools.map((t) => t.name)).toContain('log_workout');
  });

  it('logs every set on the matching routine exercise and leaves unknown ones in «Qué he hecho»', async () => {
    const out = await call('log_workout', { entries: [
      { exercise: 'sentadilla multipower', sets: [{ weightKg: 40 }, { weightKg: 60 }, { weightKg: 65 }] },
      { exercise: 'press horizontal', sets: [{ weightKg: 40 }, { weightKg: 45 }, { weightKg: 50 }] },
      { exercise: 'hip thrust', sets: [{ weightKg: 40, reps: 12 }], notes: 'Molestia' },
    ] });
    expect(out.success).toBe(true);
    const tasks = await all();
    const sq = tasks.find((t) => t.id === 'sq');
    expect(sq.weightLogs.map((l) => l.weightKg)).toEqual([40, 60, 65]);
    expect(sq.currentCount).toBe(3);
    expect(sq.completionHistory || []).toHaveLength(0);
    const bp = tasks.find((t) => t.id === 'bp');
    expect(bp.completionHistory).toHaveLength(1);
    const loose = tasks.find((t) => t.categoryId === 'que_he_hecho');
    expect(loose).toMatchObject({ title: 'Gimnasio · Hip thrust', status: 'completed' });
    expect(loose.weightLogs[0]).toMatchObject({ weightKg: 40, reps: 12 });
  });

  it('never invents kilos when they are not given', async () => {
    await call('log_workout', { entries: [{ exercise: 'press horizontal', sets: [{}, {}] }] });
    const bp = (await all()).find((t) => t.id === 'bp');
    expect(bp.weightLogs || []).toEqual([]);
    expect(bp.currentCount).toBe(2);
  });
});
