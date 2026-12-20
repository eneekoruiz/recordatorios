import React, { useState, useMemo } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { HeartPulse, Sparkles, Check, Edit3, BatteryCharging, Zap } from 'lucide-react';
import { useAppStore } from '../../store/useAppStore';
import { HapticService } from '../../services/HapticService';
import { SoundService } from '../../services/SoundService';
import { ConfettiService } from '../../services/ConfettiService';
import './DailyMoodCheckInCard.css';

export type MoodType = 'radiant' | 'good' | 'calm' | 'tired' | 'low';

export interface DailyCheckInRecord {
  date: string; // YYYY-MM-DD
  mood: MoodType;
  energy: number; // 1 to 5
  note?: string;
  tags?: string[];
  timestamp: number;
}

const MOODS: { type: MoodType; emoji: string; label: string; color: string }[] = [
  { type: 'radiant', emoji: '🤩', label: 'Increíble', color: '#FF9500' },
  { type: 'good', emoji: '😊', label: 'Bien', color: '#34C759' },
  { type: 'calm', emoji: '😌', label: 'Tranquilo', color: '#007AFF' },
  { type: 'tired', emoji: '🥱', label: 'Cansado', color: '#AF52DE' },
  { type: 'low', emoji: '😔', label: 'Regular', color: '#FF3B30' },
];

const QUICK_TAGS = ['Dormí bien', 'Con energía', 'Mucho curro', 'Buen entreno', 'Tranquilo', 'Estrés'];

const getTodayDateStr = (date: Date = new Date()): string => {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
};

export const DailyMoodCheckInCard: React.FC<{ referenceDate?: Date }> = ({ referenceDate }) => {
  const effectiveDate = useMemo(() => referenceDate || new Date(), [referenceDate]);
  const dateStr = getTodayDateStr(effectiveDate);

  const tasks = useAppStore((state) => state.tasks);
  const toggleTask = useAppStore((state) => state.toggleTask);
  const updateTask = useAppStore((state) => state.updateTask);

  // Local storage history
  const [history, setHistory] = useState<Record<string, DailyCheckInRecord>>(() => {
    try {
      const saved = localStorage.getItem('recordatorios_mood_history');
      return saved ? JSON.parse(saved) : {};
    } catch {
      return {};
    }
  });

  const todayRecord = history[dateStr];
  const syncKey = `${dateStr}|${todayRecord?.timestamp ?? 'empty'}`;
  const [prevSyncKey, setPrevSyncKey] = useState(syncKey);

  const [selectedMood, setSelectedMood] = useState<MoodType | null>(todayRecord?.mood || null);
  const [selectedEnergy, setSelectedEnergy] = useState<number>(todayRecord?.energy || 3);
  const [note, setNote] = useState<string>(todayRecord?.note || '');
  const [selectedTags, setSelectedTags] = useState<string[]>(todayRecord?.tags || []);
  const [isEditing, setIsEditing] = useState<boolean>(!todayRecord);

  if (prevSyncKey !== syncKey) {
    setPrevSyncKey(syncKey);
    if (todayRecord) {
      setSelectedMood(todayRecord.mood);
      setSelectedEnergy(todayRecord.energy);
      setNote(todayRecord.note || '');
      setSelectedTags(todayRecord.tags || []);
      setIsEditing(false);
    } else {
      setSelectedMood(null);
      setSelectedEnergy(3);
      setNote('');
      setSelectedTags([]);
      setIsEditing(true);
    }
  }

  // Find task "Registrar estado diario"
  const estadoTask = useMemo(() => {
    return Object.values(tasks).find(
      (t) => !t.deleted_at && /registrar estado diario|estado del d[ií]a|c[oó]mo te has sentido/i.test(t.title)
    );
  }, [tasks]);

  const handleSelectMood = (mood: MoodType) => {
    HapticService.selection();
    SoundService.playPop();
    setSelectedMood(mood);
  };

  const handleSelectEnergy = (val: number) => {
    HapticService.selection();
    setSelectedEnergy(val);
  };

  const handleToggleTag = (tag: string) => {
    HapticService.selection();
    setSelectedTags((prev) =>
      prev.includes(tag) ? prev.filter((t) => t !== tag) : [...prev, tag]
    );
  };

  const handleSave = () => {
    if (!selectedMood) return;

    HapticService.notification('success');
    SoundService.playComplete();
    ConfettiService.fire({ count: 35 });

    const newRecord: DailyCheckInRecord = {
      date: dateStr,
      mood: selectedMood,
      energy: selectedEnergy,
      note: note.trim() || undefined,
      tags: selectedTags.length > 0 ? selectedTags : undefined,
      timestamp: Date.now(),
    };

    const newHistory = { ...history, [dateStr]: newRecord };
    setHistory(newHistory);
    try {
      localStorage.setItem('recordatorios_mood_history', JSON.stringify(newHistory));
    } catch {}

    // Mark task "Registrar estado diario" as completed if present
    if (estadoTask && estadoTask.status !== 'completed') {
      const moodObj = MOODS.find((m) => m.type === selectedMood);
      const noteDetails = `${moodObj?.emoji || ''} ${moodObj?.label || ''} · Energía ${selectedEnergy}/5${note.trim() ? ` · "${note.trim()}"` : ''}`;
      updateTask(estadoTask.id, {
        notes: noteDetails,
      });
      toggleTask(estadoTask.id, false, effectiveDate);
    }

    setIsEditing(false);
  };

  const activeMoodObj = MOODS.find((m) => m.type === (todayRecord?.mood || selectedMood));

  // Recent 7 days trail
  const recentDays = useMemo(() => {
    const list = [];
    for (let i = 6; i >= 0; i--) {
      const d = new Date(effectiveDate);
      d.setDate(d.getDate() - i);
      const s = getTodayDateStr(d);
      const rec = history[s];
      const dayShort = d.toLocaleDateString('es-ES', { weekday: 'narrow' }).toUpperCase();
      list.push({ dateStr: s, isToday: i === 0, rec, dayShort });
    }
    return list;
  }, [effectiveDate, history]);

  return (
    <div className="daily-mood-card">
      <div className="mood-card-header">
        <div className="mood-header-left">
          <div className="mood-header-icon" style={{ backgroundColor: '#FF2D55' }}>
            <HeartPulse size={16} color="#fff" strokeWidth={2.4} />
          </div>
          <div>
            <h3 className="mood-card-title">¿Cómo te has sentido hoy?</h3>
            <p className="mood-card-subtitle">
              {effectiveDate.toLocaleDateString('es-ES', { weekday: 'long', day: 'numeric', month: 'long' })}
            </p>
          </div>
        </div>

        {todayRecord && !isEditing && (
          <button
            type="button"
            className="mood-edit-btn"
            onClick={() => {
              HapticService.selection();
              setIsEditing(true);
            }}
            title="Modificar registro de hoy"
          >
            <Edit3 size={13} />
            <span>Editar</span>
          </button>
        )}
      </div>

      <AnimatePresence mode="wait">
        {!isEditing && todayRecord ? (
          <motion.div
            key="summary"
            initial={{ opacity: 0, y: 4 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -4 }}
            className="mood-summary-box"
          >
            <div className="mood-summary-main">
              <span className="mood-summary-emoji">{activeMoodObj?.emoji}</span>
              <div className="mood-summary-text">
                <span className="mood-summary-label" style={{ color: activeMoodObj?.color }}>
                  {activeMoodObj?.label}
                </span>
                <span className="mood-summary-energy">
                  <Zap size={12} fill="currentColor" /> Energía: {todayRecord.energy}/5
                </span>
              </div>
              <div className="mood-completed-pill">
                <Check size={12} strokeWidth={2.8} />
                <span>Registrado</span>
              </div>
            </div>

            {todayRecord.note && (
              <p className="mood-summary-note">«{todayRecord.note}»</p>
            )}

            {todayRecord.tags && todayRecord.tags.length > 0 && (
              <div className="mood-tags-row">
                {todayRecord.tags.map((t) => (
                  <span key={t} className="mood-tag-badge">
                    {t}
                  </span>
                ))}
              </div>
            )}
          </motion.div>
        ) : (
          <motion.div
            key="form"
            initial={{ opacity: 0, y: 4 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -4 }}
            className="mood-form-container"
          >
            {/* 1. Selector de Ánimo */}
            <div className="mood-options-grid">
              {MOODS.map((m) => {
                const isSelected = selectedMood === m.type;
                return (
                  <button
                    key={m.type}
                    type="button"
                    className={`mood-option-btn ${isSelected ? 'is-selected' : ''}`}
                    onClick={() => handleSelectMood(m.type)}
                    style={{ ['--mood-color' as string]: m.color }}
                  >
                    <span className="mood-emoji">{m.emoji}</span>
                    <span className="mood-name">{m.label}</span>
                  </button>
                );
              })}
            </div>

            {/* 2. Nivel de Energía */}
            <div className="mood-energy-section">
              <div className="mood-section-label">
                <BatteryCharging size={13} />
                <span>Nivel de energía: {selectedEnergy}/5</span>
              </div>
              <div className="mood-energy-pills">
                {[1, 2, 3, 4, 5].map((lvl) => (
                  <button
                    key={lvl}
                    type="button"
                    className={`energy-pill ${selectedEnergy >= lvl ? 'is-active' : ''}`}
                    onClick={() => handleSelectEnergy(lvl)}
                    title={`Nivel ${lvl} de energía`}
                  >
                    {lvl}
                  </button>
                ))}
              </div>
            </div>

            {/* 3. Etiquetas Rápidas */}
            <div className="mood-quick-tags">
              {QUICK_TAGS.map((tag) => {
                const isTagActive = selectedTags.includes(tag);
                return (
                  <button
                    key={tag}
                    type="button"
                    className={`quick-tag-chip ${isTagActive ? 'is-active' : ''}`}
                    onClick={() => handleToggleTag(tag)}
                  >
                    {tag}
                  </button>
                );
              })}
            </div>

            {/* 4. Nota breve */}
            <div className="mood-note-wrapper">
              <input
                type="text"
                className="mood-note-input"
                placeholder="¿Alguna nota o reflexión sobre hoy? (opcional)"
                value={note}
                onChange={(e) => setNote(e.target.value)}
                maxLength={120}
              />
            </div>

            {/* 5. Botón Guardar */}
            <button
              type="button"
              className="mood-save-btn"
              disabled={!selectedMood}
              onClick={handleSave}
            >
              <Sparkles size={15} />
              <span>Guardar registro de hoy</span>
            </button>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Mini historial 7 días */}
      <div className="mood-history-row">
        {recentDays.map((day) => (
          <div key={day.dateStr} className={`mood-history-day ${day.isToday ? 'is-today' : ''}`}>
            <span className="history-day-name">{day.dayShort}</span>
            <div className="history-day-circle">
              {day.rec ? (
                <span title={`${day.dateStr}: ${day.rec.mood}`}>{MOODS.find((m) => m.type === day.rec?.mood)?.emoji}</span>
              ) : (
                <span className="history-empty-dot" />
              )}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
};
