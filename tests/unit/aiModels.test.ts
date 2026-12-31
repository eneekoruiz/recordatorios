import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AIService, type AIConfig } from '../../src/services/AIService';
import { useAppStore } from '../../src/store/useAppStore';

// Los modelos caducan: con el nombre de uno retirado, cada mensaje daba la vuelta por todos y acababa contestando el
// móvil. Aquí se mira qué se pide, no qué contestan.
const PHRASE = 'organízame lo de la mudanza como mejor lo veas, que ando perdido con las cajas y los permisos';
const answer = { reply: 'Vale.', tasks: [] };
type Asked = { url: string; body: any };

function world(replies: Array<{ status: number; body: unknown }>) {
  const asked: Asked[] = [];
  vi.stubGlobal('fetch', async (url: string, init: { body: string }) => {
    asked.push({ url: String(url), body: JSON.parse(init.body) });
    const { status, body } = replies[asked.length - 1] ?? replies.at(-1)!;
    return new Response(JSON.stringify(body), { status });
  });
  return asked;
}
const use = (config: AIConfig) => useAppStore.setState({ userId: 'u1', aiConfig: config } as never);
const google = { status: 200, body: { candidates: [{ content: { parts: [{ text: JSON.stringify(answer) }] } }] } };

describe('los modelos a los que se pregunta', () => {
  beforeEach(() => vi.spyOn(console, 'warn').mockImplementation(() => {}));
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    useAppStore.setState({ userId: null, aiConfig: undefined } as never);
  });

  it('Gemini: ninguno retirado, y sin pararse a pensar', async () => {
    use({ provider: 'gemini', apiKey: 'AIza-de-mentira' });
    const asked = world([google]);
    await AIService.processPrompt(PHRASE, []);
    expect(asked).toHaveLength(1);
    expect(asked[0].url).toMatch(/models\/gemini-3\.5-flash-lite:generateContent$/);
    expect(asked[0].body.generationConfig.thinkingConfig).toEqual({ thinkingLevel: 'minimal' });
  });

  it('Gemini: sin cupo en uno responde otro, y a los demás no se les pide lo que no admiten', async () => {
    use({ provider: 'gemini', apiKey: 'AIza-de-mentira' });
    const full = { status: 429, body: { error: { message: 'sin cupo' } } };
    const asked = world([full, full, full, google]);
    const { reply } = await AIService.processPrompt(PHRASE, []);
    expect(reply).toBe('Vale.');
    const names = asked.map(({ url }) => url.match(/models\/([^:]+):/)![1]);
    expect(new Set(names).size).toBe(4);
    expect(names.filter((name) => /^gemini-(?:1|2)\./.test(name))).toEqual([]);
    expect(asked.slice(1).every(({ body }) => body.generationConfig.thinkingConfig === undefined)).toBe(true);
  });

  it('OpenAI: el modelo de ahora, sin pararse a pensar', async () => {
    use({ provider: 'openai', apiKey: 'sk-de-mentira' });
    const asked = world([{ status: 200, body: { choices: [{ message: { content: JSON.stringify(answer) } }] } }]);
    await AIService.processPrompt(PHRASE, []);
    expect(asked[0].body).toMatchObject({ model: 'gpt-6-luna', reasoning_effort: 'none' });
  });
});
