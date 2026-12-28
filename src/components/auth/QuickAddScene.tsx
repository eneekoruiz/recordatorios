import { useCallback, useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type FormEvent } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion';
import { ArrowUp, Sparkles } from 'lucide-react';
import { getListIcon } from '../../constants/icons';
import { formatRelativeDay } from '../../utils/format';
import { parseNaturalLanguage } from '../../utils/nlp';
import { draftFromText } from '../../utils/taskDraft';
import { ListMark } from '../layout/sidebar/ListRow';
import { AppLogo } from '../ui/AppLogo';

const LISTS: Record<string, { icon: string; color: string }> = {
  salud: { icon: 'heart', color: '#e0325c' },
  compras: { icon: 'cart', color: '#d97706' },
  trabajo: { icon: 'briefcase', color: '#0a6ec2' },
  limpieza: { icon: 'sparkles', color: '#0e8aa8' },
};
const INBOX = { icon: 'inbox', color: '#5753d6' };

/** Lo que se escribe solo. Entre llaves, lo que la app entiende y saca del título. */
const PHRASES = [
  'llamar al dentista {mañana a las 9}',
  'comprar tomates y pan',
  'reunión con el cliente {el jueves a las 11}',
  'fregar el baño {cada sábado}',
  'cumple de Ane {el 14 de marzo}',
];
const plain = (phrase: string) => phrase.replace(/[{}]/g, '');

interface Row { id: number; title: string; when: string; icon: string; color: string; done: boolean }

/** Lo mismo que entiende la barra de la app, dicho en una línea. */
function read(text: string): Omit<Row, 'id' | 'done'> {
  const nlp = parseNaturalLanguage(text);
  const date = nlp.suggestedDueDate;
  const weekday = date?.toLocaleDateString('es-ES', { weekday: 'long' });
  const day = {
    cycle_day: 'Cada día',
    cycle_week: weekday ? `Cada ${weekday}` : 'Cada semana',
    cycle_month: date ? `El día ${date.getDate()} de cada mes` : 'Cada mes',
    cycle_year: 'Cada año',
  }[nlp.suggestedCycleId ?? ''] ?? (date ? formatRelativeDay(date) : '');
  const time = nlp.times[0]?.replace(/^0/, '');
  return { title: draftFromText(text).title, when: [day, time].filter(Boolean).join(', '), ...(LISTS[nlp.suggestedCategory ?? ''] ?? INBOX) };
}

/** Los más antiguos se alejan hacia arriba, como en la rueda de un reloj. */
const ROLL = [{ rotateX: 0, scale: 1, y: 0 }, { rotateX: 11, scale: 0.97, y: 3 }, { rotateX: 25, scale: 0.925, y: 11 }, { rotateX: 40, scale: 0.87, y: 25 }, { rotateX: 58, scale: 0.8, y: 48 }];

/**
 * La app, funcionando antes de entrar: la barra escribe sola y cada frase se convierte en recordatorio.
 * En cuanto alguien la toca, es suya, y lo que apunte se lo lleva dentro.
 */
export function QuickAddScene({ onLines }: { onLines: (lines: string[]) => void }) {
  const isStill = useReducedMotion();
  const [room] = useState(() => (window.matchMedia('(min-width: 700px) and (min-height: 700px)').matches ? 4 : 3));
  const [rows, setRows] = useState<Row[]>(() => PHRASES.slice(-room).map((line, id) => ({ id, done: false, ...read(plain(line)) })));
  const [typed, setTyped] = useState('');
  const [phrase, setPhrase] = useState('');
  const [isMine, setIsMine] = useState(false);
  const [text, setText] = useState('');
  const mine = useRef<string[]>([]);
  const nextId = useRef(PHRASES.length);
  const field = useRef<HTMLTextAreaElement>(null);
  const stage = useRef<HTMLDivElement>(null);

  const add = useCallback((line: string) => {
    const row = { id: nextId.current++, done: false, ...read(line) };
    setRows((now) => [...now, row].slice(-room - 1));
    // La más antigua se da por hecha y se va.
    window.setTimeout(() => setRows((now) => (now.length > room ? now.map((r, i) => (i === 0 ? { ...r, done: true } : r)) : now)), 700);
    window.setTimeout(() => setRows((now) => (now.length > room ? now.slice(1) : now)), 1500);
  }, [room]);

  useEffect(() => {
    if (isStill || isMine) return;
    let isOver = false;
    const wait = (ms: number) => new Promise((resolve) => window.setTimeout(resolve, ms));
    void (async () => {
      await wait(900);
      for (let turn = 0; !isOver; turn = (turn + 1) % PHRASES.length) {
        // Con la escena escondida (otra pestaña, o el formulario abierto en un móvil) no se escribe.
        while (!isOver && (document.hidden || !stage.current?.offsetParent)) await wait(400);
        const next = PHRASES[turn];
        setPhrase(next);
        for (let end = 1; end <= plain(next).length && !isOver; end += 1) {
          setTyped(plain(next).slice(0, end));
          await wait(30 + Math.random() * 45);
        }
        await wait(750);
        if (isOver) return;
        add(plain(next));
        setTyped('');
        await wait(2100);
      }
    })();
    return () => { isOver = true; };
  }, [isStill, isMine, add]);

  useLayoutEffect(() => {
    if (!field.current) return;
    field.current.style.height = 'auto';
    field.current.style.height = `${field.current.scrollHeight}px`;
  }, [text]);

  const submit = (event?: FormEvent) => {
    event?.preventDefault();
    const line = text.trim();
    if (!line) return field.current?.focus();
    add(line);
    mine.current = [...mine.current, line];
    onLines(mine.current);
    setText('');
  };

  // Lo entendido se pinta con el color del acento en cuanto se acaba de escribir.
  const from = phrase.indexOf('{');
  const isRead = from >= 0 && typed.length === plain(phrase).length;
  const color = rows[rows.length - 1]?.color ?? INBOX.color;

  return (
    <section className="door-scene" style={{ '--tint': color } as CSSProperties} aria-label="Prueba a apuntar algo">
      <p className="door-brand"><AppLogo size={30} />Recordatorios</p>
      <div className="door-stage" ref={stage}>
        <ul className="door-rows">
          <AnimatePresence initial={false} mode="popLayout">
            {rows.map((row, i) => (
              <motion.li
                key={row.id}
                layout={!isStill}
                className="door-row"
                data-done={row.done || undefined}
                style={{ '--tint': row.color } as CSSProperties}
                initial={isStill ? false : { opacity: 0, y: 84, rotateX: -64, scale: 0.92 }}
                animate={{ opacity: 1, ...ROLL[rows.length - 1 - i] }}
                exit={{ opacity: 0, y: 24, rotateX: 84, scale: 0.74 }}
                transition={{ type: 'spring', stiffness: 260, damping: 26 }}
              >
                <button type="button" className="task-check" data-state={row.done ? 'done' : 'todo'} aria-label={row.title} aria-pressed={row.done} onClick={() => setRows((now) => now.map((r) => (r.id === row.id ? { ...r, done: !r.done } : r)))}>
                  <svg viewBox="0 0 24 24" aria-hidden="true">
                    <circle className="task-check-ring" cx="12" cy="12" r="11" />
                    <circle className="task-check-fill" cx="12" cy="12" r="12" />
                    <path className="task-check-tick" pathLength={1} d="M7.2 12.5l3.2 3.2 6.4-6.9" />
                  </svg>
                </button>
                <span className="door-row-text">
                  <strong>{row.title}</strong>
                  {row.when && <span>{row.when}</span>}
                </span>
                <ListMark icon={getListIcon(row.icon)} color={row.color} />
              </motion.li>
            ))}
          </AnimatePresence>
        </ul>
        <form className="ask-bar door-bar" data-ready={isMine || undefined} onSubmit={submit}>
          <span className="door-spark" aria-hidden="true"><Sparkles size={19} strokeWidth={2.1} /></span>
          <div className="door-field">
            <textarea
              ref={field}
              rows={1}
              value={text}
              aria-label="Apunta algo para probar"
              placeholder={isMine || isStill ? 'Escribe algo tuyo' : ''}
              autoComplete="off"
              enterKeyHint="send"
              onFocus={() => setIsMine(true)}
              onChange={(event) => setText(event.target.value)}
              onKeyDown={(event) => { if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) submit(event); }}
            />
            {!isMine && !isStill && (
              <span className="door-typing" aria-hidden="true">
                {isRead ? <>{typed.slice(0, from)}<em>{typed.slice(from)}</em></> : typed}
                <i />
              </span>
            )}
          </div>
          <button type="submit" className="ask-send" aria-label="Apuntar"><ArrowUp size={20} strokeWidth={2.5} aria-hidden="true" /></button>
        </form>
      </div>
    </section>
  );
}
