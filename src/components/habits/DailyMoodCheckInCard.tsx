import React, { useEffect, useMemo, useState } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { ChevronDown } from 'lucide-react';
import { useAppStore } from '../../store/useAppStore';
import { HapticService } from '../../services/HapticService';
import { SoundService } from '../../services/SoundService';
import { MoodPicker } from '../mood/MoodPicker';
import { MOODS, MOOD_HISTORY_EVENT, dateKey, loadMoodHistory, saveMoodRecord, type DailyCheckInRecord, type MoodType } from '../mood/moodHistory';
import './DailyMoodCheckInCard.css';

export type { MoodType, DailyCheckInRecord } from '../mood/moodHistory';

const OPEN_KEY = 'mood_card_open';

/**
 * «¿Cómo estás hoy?» en Bienestar. Plegada es una sola fila (cómo estás hoy y la semana en
 * puntos de color); al tocarla se abre para apuntar o cambiar ánimo, energía y una nota.
 */
export const DailyMoodCheckInCard: React.FC<{ referenceDate?: Date }> = ({ referenceDate }) => {
  const day = useMemo(() => referenceDate || new Date(), [referenceDate]);
  const today = dateKey(day);

  const tasks = useAppStore(s => s.tasks);
  const toggleTask = useAppStore(s => s.toggleTask);
  const updateTask = useAppStore(s => s.updateTask);

  const [history, setHistory] = useState<Record<string, DailyCheckInRecord>>(loadMoodHistory);
  const record = history[today];

  const [open, setOpen] = useState<boolean>(() => {
    try { return localStorage.getItem(OPEN_KEY) === '1'; } catch { return false; }
  });
  const [mood, setMood] = useState<MoodType | null>(record?.mood ?? null);
  const [energy, setEnergy] = useState<number>(record?.energy ?? 3);
  const [note, setNote] = useState<string>(record?.note ?? '');

  // Si se apunta desde el saludo (u otro sitio), la tarjeta se entera.
  useEffect(() => {
    const sync = () => setHistory(loadMoodHistory());
    window.addEventListener(MOOD_HISTORY_EVENT, sync);
    return () => window.removeEventListener(MOOD_HISTORY_EVENT, sync);
  }, []);

  const syncKey = `${today}|${record?.timestamp ?? ''}`;
  const [prevKey, setPrevKey] = useState(syncKey);
  if (prevKey !== syncKey) {
    setPrevKey(syncKey);
    setMood(record?.mood ?? null);
    setEnergy(record?.energy ?? 3);
    setNote(record?.note ?? '');
  }

  const toggleOpen = () => {
    HapticService.selection();
    setOpen(o => {
      try { localStorage.setItem(OPEN_KEY, o ? '0' : '1'); } catch { /* sin almacenamiento */ }
      return !o;
    });
  };

  const estadoTask = useMemo(
    () => Object.values(tasks).find(t => !t.deleted_at && /registrar estado diario|estado del d[ií]a|c[oó]mo te has sentido/i.test(t.title)),
    [tasks],
  );

  const dirty = !!mood && (mood !== record?.mood || energy !== record?.energy || note.trim() !== (record?.note ?? ''));

  const save = () => {
    if (!mood) return;
    HapticService.notification('success');
    SoundService.playComplete();
    const next: DailyCheckInRecord = {
      date: today, mood, energy,
      note: note.trim() || undefined,
      tags: record?.tags,
      timestamp: Date.now(),
    };
    setHistory(saveMoodRecord(next));
    if (estadoTask && estadoTask.status !== 'completed') {
      const m = MOODS.find(x => x.type === mood);
      updateTask(estadoTask.id, { notes: `${m?.emoji ?? ''} ${m?.label ?? ''} · Energía ${energy}/5${note.trim() ? ` · «${note.trim()}»` : ''}` });
      toggleTask(estadoTask.id, false, day);
    }
    setOpen(false);
    try { localStorage.setItem(OPEN_KEY, '0'); } catch { /* sin almacenamiento */ }
  };

  const week = useMemo(() => {
    const out: { key: string; color?: string; label: string; isToday: boolean }[] = [];
    for (let i = 6; i >= 0; i--) {
      const d = new Date(day);
      d.setDate(d.getDate() - i);
      const k = dateKey(d);
      const m = MOODS.find(x => x.type === history[k]?.mood);
      out.push({ key: k, color: m?.color, label: `${d.toLocaleDateString('es-ES', { weekday: 'long' })}: ${m?.label ?? 'sin apuntar'}`, isToday: i === 0 });
    }
    return out;
  }, [day, history]);

  const current = MOODS.find(m => m.type === record?.mood);

  return (
    <section className={`mood-card${open ? ' is-open' : ''}`} data-testid="daily-mood-card">
      <button type="button" className="mood-card-row" onClick={toggleOpen} aria-expanded={open} data-testid="mood-card-toggle">
        <span className="mood-card-face" aria-hidden="true">{current?.emoji ?? '🙂'}</span>
        <span className="mood-card-text">
          <span className="mood-card-title">{current ? `Hoy, ${current.label.toLowerCase()}` : '¿Cómo estás hoy?'}</span>
          <span className="mood-card-sub">
            {current ? `Energía ${record!.energy}/5${record!.note ? ` · ${record!.note}` : ''}` : 'Sin apuntar · toca para hacerlo'}
          </span>
        </span>
        <span className="mood-week" aria-label="Últimos 7 días">
          {week.map(d => (
            <span key={d.key} title={d.label} className={`mood-week-dot${d.isToday ? ' is-today' : ''}`} style={d.color ? { background: d.color } : undefined} />
          ))}
        </span>
        <ChevronDown size={18} className="mood-card-chevron" aria-hidden="true" />
      </button>

      <AnimatePresence initial={false}>
        {open && (
          <motion.div
            key="body"
            className="mood-card-body"
            initial={{ height: 0, opacity: 0 }}
            animate={{ height: 'auto', opacity: 1 }}
            exit={{ height: 0, opacity: 0 }}
            transition={{ duration: 0.28, ease: [0.2, 0.8, 0.2, 1] }}
          >
            <div className="mood-card-inner">
              <MoodPicker value={mood} onPick={m => { HapticService.selection(); setMood(m); }} />

              <div className="mood-energy">
                <span className="mood-energy-label">Energía</span>
                <div className="mood-energy-bar" role="radiogroup" aria-label="Energía">
                  {[1, 2, 3, 4, 5].map(n => (
                    <button
                      key={n}
                      type="button"
                      role="radio"
                      aria-checked={energy === n}
                      aria-label={`Energía ${n} de 5`}
                      className={`mood-energy-seg${energy >= n ? ' is-on' : ''}`}
                      onClick={() => { HapticService.selection(); setEnergy(n); }}
                    />
                  ))}
                </div>
                <span className="mood-energy-value">{energy}/5</span>
              </div>

              <input
                type="text"
                className="mood-note"
                placeholder="Una nota, si quieres"
                value={note}
                onChange={e => setNote(e.target.value)}
                maxLength={120}
              />

              <button type="button" className="mood-save" disabled={!dirty} onClick={save} data-testid="mood-save">
                {record ? 'Guardar cambios' : 'Apuntar'}
              </button>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </section>
  );
};
