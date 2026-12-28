import { describe, expect, it } from 'vitest';
import type { CustomList, TaskItem } from '../../src/models/Task';
import { answerChange, readChange, readWhen, rephraseChange } from '../../src/services/aiChanges';

// Lunes 28 de diciembre de 2026, a las 10:00.
const now = new Date(2026, 11, 28, 10);
const lists = [{ id: 'casa', name: 'Casa' }, { id: 'trabajo', name: 'Trabajo' }, { id: 'compras', name: 'Compras' }] as unknown as CustomList[];
const task = (id: string, title: string, day?: number, time?: string) => ({
  id, title, categoryId: 'casa', status: 'pending', created_at: '', dueDate: day ? new Date(2026, 11, day, 12).toISOString() : undefined,
  alerts: time ? [{ id: `a${id}`, type: 'at_time', time, label: '' }] : undefined,
}) as unknown as TaskItem;
const tasks = [
  task('dentista', 'Llamar al dentista', 28), task('demo', 'Preparar la demo', 30, '16:00'), task('cena', 'Cena con Ana', 31, '21:00'),
  task('pan', 'Comprar pan'), task('sabanas', 'Cambiar las sábanas', 29), task('gym', 'Gimnasio', 29, '18:00'), task('valla', 'Pintar la valla'), task('regalo', 'Comprar el regalo de Ana'),
];
const at = (d: Date) => `${d.getDate()}/${d.getMonth() + 1} ${d.getHours()}:${String(d.getMinutes()).padStart(2, '0')}`;
const change = (text: string) => {
  const update = answerChange(text, tasks, lists, now)?.taskUpdates?.[0];
  if (!update) return null;
  return [update.taskId, update.deleted && 'fuera', update.dueDate && at(new Date(update.dueDate)), update.newTitle, update.listId, update.priority].filter(Boolean).join(' ');
};

describe('cuándo', () => {
  it.each([
    ['mañana', '29/12'], ['el viernes', '1/1'], ['al 15', '15/1'], ['el 3 de enero', '3/1'], ['pasado mañana por la tarde', '30/12'], ['la semana que viene', '4/1'],
    ['el martes de la semana que viene', '5/1'], ['en 3 días', '31/12'], ['este finde', '2/1'], ['hoy a las 18:30', '28/12'], ['dentro de dos semanas', '11/1'],
  ])('%s', (phrase, day) => { const d = readWhen(phrase, now)!.day!; expect(`${d.getDate()}/${d.getMonth() + 1}`).toBe(day); });
  it.each(['el dentista', 'mañana con Ana', 'cada lunes', 'pan', 'la', ''])('«%s» no es un momento', (phrase) => expect(readWhen(phrase, now)).toBeNull());
});

describe('cambiar lo que ya está', () => {
  it.each([
    ['mueve lo del dentista al viernes', 'dentista 1/1 12:00'],
    ['Oye, ¿puedes pasar lo del dentista a mañana a las 10?', 'dentista 29/12 10:00'],
    ['pásame el dentista a la semana que viene', 'dentista 4/1 12:00'],
    ['cambia la hora de la demo a las 12', 'demo 30/12 12:00'],
    ['la demo es a las 5', 'demo 30/12 17:00'],
    ['la demo mejor el jueves', 'demo 31/12 16:00'],
    ['me han cambiado la cena al sábado', 'cena 2/1 21:00'],
    ['adelanta la cena a las 8', 'cena 31/12 20:00'],
    ['retrasa el gimnasio una hora', 'gym 29/12 19:00'],
    ['adelanta el gimnasio media hora', 'gym 29/12 17:30'],
    ['aplaza lo del dentista dos días', 'dentista 30/12 12:00'],
    ['pospón lo del dentista', 'dentista 29/12 12:00'],
    ['cambia las sábanas el domingo', 'sabanas 3/1 12:00'],
    ['deja lo de la valla para el finde', 'valla 2/1 12:00'],
    ['el gimnasio lo dejo para mañana por la mañana', 'gym 29/12 12:00'],
    ['cancela la cena', 'cena fuera'],
    ['borra lo del dentista', 'dentista fuera'],
    ['ya no hace falta comprar pan', 'pan fuera'],
    ['quiero cancelar lo de la valla', 'valla fuera'],
    ['pasa la demo a Trabajo', 'demo trabajo'],
    ['mete el pan en Compras', null],
    ['pon el pan en la lista Compras', 'pan compras'],
    ['cambia el dentista por el médico', 'dentista Llamar al médico'],
    ['marca lo del dentista como urgente', 'dentista high'],
    ['lo del dentista es muy importante', 'dentista high'],
  ])('%s', (text, expected) => expect(change(text)).toBe(expected));

  it.each([
    'mover el coche mañana', 'cambiar la bombilla el viernes', 'comprar leche mañana', 'el cumpleaños de Ana es el viernes', 'pon la lavadora mañana', 'llamar a mamá a las 5',
    'pasar la ITV el 15 de enero', 'he pasado la aspiradora hoy', 'cambia el aceite del coche', 'recuérdame cancelar Netflix el viernes', 'la reunión es a las 5',
  ])('«%s» es algo nuevo, no un cambio', (text) => expect(answerChange(text, tasks, lists, now)).toBeNull());

  it('si no lo encuentra, lo dice y ofrece apuntarlo', () => {
    const answer = answerChange('cancela la suscripción de Netflix', tasks, lists, now);
    expect(answer?.reply).toBe('No encuentro la suscripción de Netflix entre lo pendiente.');
    expect(answer?.suggestedReplies?.[0]).toBe('Apunta «Cancelar la suscripción de Netflix»');
  });
  it('si hay varios, pregunta cuál, y la respuesta ya sirve', () => {
    const two = [...tasks, task('dentista2', 'Pagar al dentista')];
    const answer = answerChange('mueve lo del dentista al viernes', two, lists, now);
    expect(answer?.suggestedReplies).toEqual(['mueve «Llamar al dentista» al viernes', 'mueve «Pagar al dentista» al viernes']);
    expect(answerChange(answer!.suggestedReplies![1], two, lists, now)?.taskUpdates?.[0].taskId).toBe('dentista2');
  });
  it('a «¿Paso X a mañana?» se le puede contestar con otro día', () => {
    const { taskUpdates } = answerChange('aplaza lo del dentista', tasks, lists, now)!;
    expect(rephraseChange('no, mejor el jueves', taskUpdates)).toBe('Mueve «Llamar al dentista» mejor el jueves');
    expect(change(rephraseChange('no, mejor el jueves', taskUpdates)!)).toBe('dentista 31/12 12:00');
    expect(rephraseChange('¿qué tengo hoy?', taskUpdates)).toBeNull();
    // Lo que no se dice se queda: la hora si solo cambia el día, y el día si solo cambia la hora.
    const friday = answerChange('mueve lo del dentista al viernes a las 10', tasks, lists, now)!.taskUpdates;
    expect(change(rephraseChange('mejor el jueves', friday)!)).toBe('dentista 31/12 10:00');
    expect(change(rephraseChange('¿y si a las 12?', friday)!)).toBe('dentista 1/1 12:00');
  });
  it('dice cómo va a quedar', () => {
    expect(answerChange('mueve lo del dentista al viernes a las 10', tasks, lists, now)?.reply).toBe('¿Paso **Llamar al dentista** al viernes a las 10:00?');
    expect(answerChange('pasa lo del dentista al 15', tasks, lists, now)?.reply).toBe('¿Paso **Llamar al dentista** al 15 de enero?');
  });
  it('sin listas ni recordatorios no se inventa nada', () => expect(readChange('hola')).toBeNull());
});
