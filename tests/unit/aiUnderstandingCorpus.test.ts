import { describe, it, expect } from 'vitest';
import { AIService } from '../../src/services/AIService';
import { understand, type ChatIntent } from '../../src/services/aiUnderstanding';
import type { CustomList, TaskItem } from '../../src/models/Task';

/**
 * Banco de frases reales e imprecisas: dictadas, sin tildes, con muletillas, enfadadas o sin
 * sentido. Cada una debe entenderse por lo que quiere decir, sin convertirse en un recordatorio
 * absurdo («¿Apunto “Jajaja”?») ni recibir siempre la misma respuesta.
 * Además, cada frase se prueba con variantes (sin tildes, en mayúsculas, con «oye» delante…).
 */

const now = new Date();
const at = (days: number, h = 10) => { const d = new Date(now); d.setDate(d.getDate() + days); d.setHours(h, 0, 0, 0); return d.toISOString(); };

const lists: CustomList[] = [
  { id: 'compras', name: 'Compras' }, { id: 'trabajo', name: 'Trabajo' },
  { id: 'limpieza', name: 'Limpieza' }, { id: 'casa', name: 'Casa' },
] as CustomList[];
const tasks: TaskItem[] = [
  { id: 'pan', title: 'Comprar pan', categoryId: 'compras', status: 'pending', created_at: '2026-01-01', dueDate: at(0) },
  { id: 'dentista', title: 'Llamar al dentista', categoryId: 'trabajo', status: 'pending', created_at: '2026-01-01', dueDate: at(1) },
  { id: 'platos', title: 'Fregar los platos', categoryId: 'limpieza', status: 'pending', created_at: '2026-01-01', dueDate: at(0), duration: 10 },
  { id: 'basura', title: 'Sacar la basura', categoryId: 'casa', status: 'pending', created_at: '2026-01-01', dueDate: at(-4), duration: 2 },
  { id: 'plantas', title: 'Regar las plantas', categoryId: 'casa', status: 'pending', created_at: '2026-01-01', dueDate: at(3) },
  { id: 'informe', title: 'Terminar el informe', categoryId: 'trabajo', status: 'pending', created_at: '2026-01-01', dueDate: at(2), duration: 60 },
  { id: 'alquiler', title: 'Pagar el alquiler', categoryId: 'casa', status: 'pending', created_at: '2026-01-01', dueDate: at(-1) },
] as TaskItem[];

type Kind = ChatIntent['kind'];
const CHAT: Record<string, string[]> = {
  gibberish: ['asdfgh', 'qwerty', 'sdfsdf', 'jkljkl', 'zxcvbn', 'aaaaaa', 'zzzz', 'hjkhjk', 'fghfgh', 'xxxxxx', 'dfgdfg', 'grrrr', 'ppppp', 'trtrtr', 'lkjlkj', '...', '-', 'ñlkjh', 'bcbcbc', 'wwww'],
  laugh: ['jajaja', 'JAJAJA', 'jajajaja', 'jeje', 'jejeje', 'jsjsjs', 'xd', 'XD', 'xdd', 'lol', 'hahaha', 'jajaj'],
  thanks: ['gracias', 'muchas gracias', 'mil gracias', 'gracias!!', 'grax', 'thx', 'genial', 'perfecto', 'perfecto gracias', 'vale gracias', 'ok gracias', 'de lujo', 'guay', 'top', 'eres un crack', 'gracias majo', 'gracias por la ayuda'],
  ack: ['vale', 'ok', 'okey', 'sí', 'si', 'claro', 'de acuerdo', 'entendido', 'sip', '👍', '🙂', 'aja'],
  no: ['no', 'nop', 'nada', 'ninguno', 'que va', 'no gracias', 'ni idea', 'no sé', 'pues nada'],
  cancel: ['olvídalo', 'olvida', 'déjalo', 'da igual', 'no importa', 'cancela', 'cancelar', 'para', 'stop', 'basta', 'no lo apuntes', 'ignóralo', 'nada olvídalo', 'déjalo estar', 'no hace falta', 'me equivoqué'],
  bye: ['adiós', 'hasta luego', 'chao', 'agur', 'nos vemos', 'me voy', 'hasta mañana', 'bye'],
  greeting: ['hola', 'hola!', 'holaa', 'buenas', 'buenos días', 'buenas tardes', 'hey', 'ola', 'kaixo', 'aupa', 'hola buenas', 'holis'],
  howareyou: ['qué tal', 'que tal', 'cómo estás', 'como estas?', 'hola qué tal', 'k tal', 'qtal', 'y tú?', 'todo bien?', 'cómo vas', 'k ase'],
  identity: ['quién eres', 'eres una ia', 'cómo te llamas', 'eres un robot', 'con quién hablo', 'eres chatgpt'],
  capabilities: ['ayuda', 'ayúdame', 'qué puedes hacer', 'qué sabes hacer', 'para qué sirves', 'cómo funciona', 'cómo funciona esto', 'help', 'qué te puedo pedir', 'en qué me puedes ayudar'],
  frustration: ['no me entiendes', 'no me has entendido', 'no es eso', 'eso no es', 'no era eso', 'te equivocas', 'eres tonto', 'eres inútil', 'qué dices', 'no tiene sentido', 'no sirves para nada', 'otra vez lo mismo', 'siempre lo mismo', 'ya te lo he dicho', 'te lo acabo de decir', 'joder', 'qué pesado', 'no lo pillas', 'vaya ia', 'menuda ia'],
  confused: ['qué', '¿qué?', 'cómo', '¿cómo?', 'eh?', 'no entiendo', 'no te entiendo', 'a qué te refieres', 'explícate', '???'],
  repeat: ['repite', 'repítelo', 'otra vez', 'qué has dicho', 'puedes repetir', 'dilo otra vez'],
  time: ['qué hora es', '¿qué hora es?', 'me dices la hora', 'que hora es'],
  date: ['qué día es hoy', 'a qué día estamos', 'a cuánto estamos', 'qué fecha es', 'en qué mes estamos', 'hoy qué día es'],
  venting: ['estoy cansado', 'estoy cansada', 'estoy agotado', 'vaya día', 'qué día más largo', 'me siento fatal', 'estoy de bajón', 'estoy agobiado', 'estoy estresada', 'no puedo más', 'tengo mucho lío', 'estoy hecho polvo', 'llevo un día horrible'],
  unmotivated: ['no tengo ganas', 'qué pereza', 'me da pereza', 'no me apetece nada', 'sin ganas', 'motívame', 'anímame', 'no sé por dónde empezar'],
  smalltalk: ['cuéntame un chiste', 'dime un chiste', 'te quiero', 'me caes bien', 'eres genial', 'me aburro', 'test', 'prueba', 'probando', 'qué tiempo hace'],
  vague: ['eso', 'esto', 'lo otro', 'lo de siempre', 'aquello', 'mmm', 'eh pues bueno a ver', 'o sea'],
  loneTime: ['mañana', 'pasado mañana', 'el lunes', 'esta tarde', 'a las 5', 'luego', 'el finde', 'la semana que viene'],
};

const QUERIES: Record<string, string[]> = {
  tomorrow: ['qué tengo mañana', 'que tengo mñn', '¿y mañana qué tengo?', 'qué hay para mañana', 'qué me toca mañana', 'dime lo de mañana', 'mañana qué tengo?', 'oye qué tengo para mañana'],
  week: ['qué tengo esta semana', 'qué hay esta semana', 'qué me espera esta semana', '¿qué tengo los próximos días?', 'dime qué tengo esta semana'],
  overdue: ['qué se me ha pasado', 'qué tengo atrasado', 'qué tengo vencido', 'tengo algo con retraso?', 'qué me he dejado', 'qué se me ha olvidado', 'lo que llevo arrastrando', 'qué tareas tengo atrasadas'],
  count: ['cuántas me quedan', 'cuántas tareas tengo', 'cuántos recordatorios hay', 'cuántas me faltan'],
  doneToday: ['qué he hecho hoy', 'cuántas llevo', 'qué llevo hecho', 'qué he completado'],
};

// Lo de «¿qué tengo hoy?» y «¿por dónde empiezo?» lo responde aiPlanning: aquí solo que no se apunte.
const TODAY = ['qué tengo hoy', 'q tngo oy', 'que me queda para hoy', 'qué hay pendiente hoy', 'por cuál empiezo', 'por donde empiezo', 'qué hago ahora', 'qué me toca', 'qué priorizo', 'oye pues qué tengo hoy'];

const DONE: [string, string][] = [
  ['ya he comprado el pan', 'pan'], ['he comprado pan', 'pan'], ['ya compré el pan', 'pan'], ['acabo de comprar el pan', 'pan'],
  ['he fregado los platos', 'platos'], ['ya fregué los platos', 'platos'], ['hecho lo de los platos', 'platos'], ['lo de los platos ya está hecho', 'platos'],
  ['acabo de llamar al dentista', 'dentista'], ['ya he llamado al dentista', 'dentista'], ['ya llamé al dentista', 'dentista'], ['listo lo del dentista', 'dentista'],
  ['he sacado la basura', 'basura'], ['ya he regado las plantas', 'plantas'], ['terminado el informe', 'informe'], ['he pagado el alquiler', 'alquiler'],
  ['oye ya he sacado la basura', 'basura'], ['ya he pagado el alquiler eh', 'alquiler'], ['YA HE COMPRADO EL PAN', 'pan'], ['ya he fregado los platos por fin', 'platos'],
];

const TASKS = [
  'comprar leche', 'pan, huevos y leche', 'llamar a mamá mañana', 'recuérdame tomar la pastilla a las 9', 'apunta cita médico el jueves',
  'tengo que pagar la luz', 'hay que limpiar el baño', 'pedir cita en la peluquería', 'devolver el libro a la biblioteca', 'reservar mesa para el sábado',
  'cumpleaños de Ana el 3 de enero', 'comprar regalo para Laura', 'mañana a las 10 reunión con Pedro', 'sacar al perro', 'lavar el coche el finde',
  'renovar el DNI', 'recoger el paquete en correos', 'enviar el email a Juan', 'estudiar para el examen', 'regar las plantas cada 3 días',
  'cortarme el pelo una vez al mes', 'oye apúntame comprar pilas', 'pues nada recuérdame llamar al banco', 'apunta que tengo que ir al dentista',
  'estoy cansado, recuérdame dormir pronto', 'dentista el martes a las 5', 'comprar tomates', 'llevar el coche al taller', 'pagar el gimnasio',
  'preparar la maleta', 'mandar el currículum', 'pedir hora para el médico', 'comprar entradas para el concierto', 'escribir a Marta',
  'no me dejes olvidar la cartera', 'necesito comprar champú', 'debo llamar al casero', 'avísame a las 8 para salir', 'mete en compras yogures',
  'pon en limpieza aspirar el salón',
];

const variants = (s: string): string[] => {
  const plain = s.normalize('NFD').replace(/[\u0300-\u036f]/g, '');
  return [...new Set([s, plain, s.toUpperCase(), `${s}?`.replace(/\?\?$/, '?')])];
};

describe('banco de frases: conversación (nunca se apunta)', () => {
  for (const [kind, phrases] of Object.entries(CHAT)) {
    for (const p of phrases) {
      it(`${kind}: «${p}»`, async () => {
        expect(understand(p)?.kind).toBe(kind as Kind);
        const r = await AIService.processPrompt(p, lists, [], tasks);
        expect(r.tasks).toHaveLength(0);
        expect(r.taskUpdates ?? []).toHaveLength(0);
        expect(r.reply.trim().length).toBeGreaterThan(0);
        expect(r.reply).not.toMatch(/¿Apunto|No veo nada que apuntar|sin un modelo de IA/);
      });
    }
  }
});

describe('banco de frases: consultas por fechas', () => {
  for (const [scope, phrases] of Object.entries(QUERIES)) {
    for (const p of phrases) {
      it(`${scope}: «${p}»`, async () => {
        const i = understand(p);
        expect(i).toEqual({ kind: 'query', scope });
        const r = await AIService.processPrompt(p, lists, [], tasks);
        expect(r.tasks).toHaveLength(0);
        expect(r.reply).not.toMatch(/¿Apunto|No veo nada que apuntar|sin un modelo de IA/);
      });
    }
  }

  it('mañana enseña lo de mañana, la semana agrupa por días y lo atrasado dice desde cuándo', async () => {
    expect((await AIService.processPrompt('qué tengo mañana', lists, [], tasks)).reply).toContain('Llamar al dentista');
    const week = (await AIService.processPrompt('qué tengo esta semana', lists, [], tasks)).reply;
    expect(week).toContain('Terminar el informe');
    expect(week).toContain('Regar las plantas');
    const overdue = (await AIService.processPrompt('qué se me ha pasado', lists, [], tasks)).reply;
    expect(overdue).toMatch(/Sacar la basura.*hace 4 días/);
    expect(overdue).toContain('Pagar el alquiler');
    expect(overdue).not.toContain('Comprar pan');
  });

  for (const p of TODAY) {
    it(`hoy / por dónde empezar: «${p}»`, async () => {
      const r = await AIService.processPrompt(p, lists, [], tasks);
      expect(r.tasks).toHaveLength(0);
      expect(r.reply).not.toMatch(/¿Apunto|No veo nada que apuntar/);
    });
  }
});

describe('banco de frases: «ya lo he hecho»', () => {
  for (const [p, id] of DONE) {
    it(`«${p}» → ${id}`, async () => {
      const r = await AIService.processPrompt(p, lists, [], tasks);
      expect(r.tasks).toHaveLength(0);
      expect(r.taskUpdates?.[0]).toMatchObject({ taskId: id, status: 'completed' });
    });
  }

  it('si no encuentra la tarea lo dice, sin apuntar «ya he comprado…» como pendiente', async () => {
    const r = await AIService.processPrompt('ya he comprado las bombillas', lists, [], tasks);
    expect(r.tasks).toHaveLength(0);
    expect(r.reply).toMatch(/No encuentro/);
  });

  it('un entreno no se confunde con «ya lo he hecho»', () => {
    expect(understand('he hecho press banca 3x10 con 40 kg')).toBeNull();
    expect(understand('ya he ido al gimnasio')).toBeNull();
  });
});

describe('banco de frases: lo que sí hay que apuntar', () => {
  for (const p of TASKS) {
    it(`apunta: «${p}»`, async () => {
      expect(understand(p)).toBeNull();
      const r = await AIService.processPrompt(p, lists, [], tasks);
      expect(r.tasks.length).toBeGreaterThan(0);
    });
  }
});

describe('variantes: sin tildes, mayúsculas, interrogación', () => {
  const sample: [string, string][] = Object.entries(CHAT).flatMap(([k, ps]) => ps.slice(0, 4).map(p => [k, p] as [string, string]));
  for (const [kind, base] of sample) {
    for (const v of variants(base).slice(1)) {
      it(`${kind}: «${v}»`, () => {
        const got = understand(v)?.kind;
        // «¿qué?» y «qué?» son la misma duda; «eso?» pasa de vago a duda: ambas valen.
        if (kind === 'vague' || kind === 'ack' || kind === 'no') expect(got).toBeTruthy();
        else expect(got).toBe(kind);
      });
    }
  }
});

describe('nunca en bucle', () => {
  it('la misma tontería tres veces recibe tres respuestas distintas', async () => {
    const history: { role: 'user' | 'assistant'; text: string }[] = [];
    const replies: string[] = [];
    for (let i = 0; i < 3; i++) {
      const r = await AIService.processPrompt('asdfgh', lists, history, tasks);
      replies.push(r.reply);
      history.push({ role: 'user', text: 'asdfgh' }, { role: 'assistant', text: r.reply });
    }
    expect(new Set(replies).size).toBe(3);
  });

  it('las quejas seguidas no repiten la misma disculpa', async () => {
    const history: { role: 'user' | 'assistant'; text: string }[] = [];
    const replies: string[] = [];
    for (const p of ['no me entiendes', 'que no me entiendes', 'eres tonto', 'no es eso']) {
      const r = await AIService.processPrompt(p, lists, history, tasks);
      replies.push(r.reply);
      history.push({ role: 'user', text: p }, { role: 'assistant', text: r.reply });
    }
    for (let i = 1; i < replies.length; i++) expect(replies[i]).not.toBe(replies[i - 1]);
  });

  it('si repite su mensaje porque no le sirvió, se le ofrece otra salida', async () => {
    const history: { role: 'user' | 'assistant'; text: string }[] = [
      { role: 'user', text: 'lo otro' },
      { role: 'assistant', text: '¿A qué te refieres? Dime qué quieres apuntar o consultar.' },
    ];
    const r = await AIService.processPrompt('lo otro', lists, history, tasks);
    expect(r.reply).not.toBe('¿A qué te refieres? Dime qué quieres apuntar o consultar.');
    expect(r.suggestedReplies?.length).toBeGreaterThan(0);
  });

  it('«¿qué?» tras una propuesta explica la propuesta con otras palabras', async () => {
    const history: { role: 'user' | 'assistant'; text: string }[] = [
      { role: 'user', text: 'cejas una vez al mes' },
      { role: 'assistant', text: '¿Apunto «Hacerme las cejas» cada mes en Care?' },
    ];
    const r = await AIService.processPrompt('¿qué?', lists, history, tasks);
    expect(r.reply).toContain('Te preguntaba si guardo «Hacerme las cejas»');
  });

  it('«repite» repite lo último', async () => {
    const history: { role: 'user' | 'assistant'; text: string }[] = [{ role: 'user', text: 'hola' }, { role: 'assistant', text: 'Buenas. Cuéntame.' }];
    expect((await AIService.processPrompt('repite', lists, history, tasks)).reply).toBe('Buenas. Cuéntame.');
  });
});

it('el banco tiene más de 300 frases', () => {
  const n = Object.values(CHAT).flat().length + Object.values(QUERIES).flat().length + TODAY.length + DONE.length + TASKS.length;
  const v = Object.values(CHAT).flatMap(ps => ps.slice(0, 4)).reduce((m, p) => m + variants(p).length - 1, 0);
  expect(n + v).toBeGreaterThan(300);
});
