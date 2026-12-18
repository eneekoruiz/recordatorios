import { useState, useEffect, useRef } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { Play, Pause, CheckCircle, X, Sparkles, CloudRain, Waves, RotateCcw, Coffee } from 'lucide-react';
import { useAppStore } from '../../store/useAppStore';
import { SoundService } from '../../services/SoundService';

interface ZenModeProps {
  taskId: string | null;
  onClose: () => void;
}

export function ZenMode({ taskId, onClose }: ZenModeProps) {
  const task = useAppStore((state) => (taskId ? state.tasks[taskId] : undefined));
  const toggleTask = useAppStore((state) => state.toggleTask);
  const addZenSession = useAppStore((state) => state.addZenSession);

  const [mode, setMode] = useState<'focus' | 'break'>('focus');
  const [initialDuration, setInitialDuration] = useState(25 * 60);
  const [timeLeft, setTimeLeft] = useState(25 * 60);
  const [isActive, setIsActive] = useState(false);
  const [ambientType, setAmbientType] = useState<'off' | 'rain' | 'waves'>('off');
  const [completedCycles, setCompletedCycles] = useState(0);

  const endTimeRef = useRef<number | null>(null);
  const sessionLoggedRef = useRef(false);

  // Initialize ONLY when taskId changes (never reset on external store task updates)
  useEffect(() => {
    const currentTask = taskId ? useAppStore.getState().tasks[taskId] : undefined;
    const dur = currentTask?.duration ? currentTask.duration * 60 : 25 * 60;
    setMode('focus');
    setInitialDuration(dur);
    setTimeLeft(dur);
    setIsActive(false);
    setAmbientType('off');
    setCompletedCycles(0);
    endTimeRef.current = null;
    sessionLoggedRef.current = false;
  }, [taskId]);

  // Drift-free timer backed by wall-clock Date.now()
  useEffect(() => {
    if (!isActive) {
      endTimeRef.current = null;
      return;
    }

    endTimeRef.current = Date.now() + timeLeft * 1000;
    sessionLoggedRef.current = false;

    const interval = window.setInterval(() => {
      if (!endTimeRef.current) return;
      const remaining = Math.max(0, Math.ceil((endTimeRef.current - Date.now()) / 1000));
      setTimeLeft(remaining);

      if (remaining === 0) {
        window.clearInterval(interval);
        endTimeRef.current = null;
        setIsActive(false);
        SoundService.playComplete();
        SoundService.stopAmbientSound();

        if (!sessionLoggedRef.current && taskId) {
          sessionLoggedRef.current = true;
          const activeTask = useAppStore.getState().tasks[taskId];
          addZenSession({
            id: crypto.randomUUID(),
            taskId,
            taskTitle: activeTask?.title || 'Enfoque',
            durationSeconds: initialDuration,
            completedAt: new Date().toISOString(),
            mode,
          });
          if (mode === 'focus') {
            setCompletedCycles((c) => c + 1);
            window.dispatchEvent(
              new CustomEvent('show-toast', {
                detail: '🍅 Sesión Pomodoro completada. ¡Tómate un descanso!',
              })
            );
          }
        }
      }
    }, 250);

    return () => window.clearInterval(interval);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isActive]);

  // Ambient audio lifecycle
  useEffect(() => {
    if (ambientType === 'off' || !isActive) {
      SoundService.stopAmbientSound();
    } else {
      SoundService.startAmbientSound(ambientType);
    }
    return () => {
      SoundService.stopAmbientSound();
    };
  }, [ambientType, isActive]);

  // Close with Escape
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        SoundService.stopAmbientSound();
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [onClose]);

  if (!taskId || !task) return null;

  const handleComplete = () => {
    const elapsed = initialDuration - timeLeft;
    if (mode === 'focus' && elapsed >= 60 && !sessionLoggedRef.current) {
      addZenSession({
        id: crypto.randomUUID(),
        taskId: task.id,
        taskTitle: task.title,
        durationSeconds: elapsed,
        completedAt: new Date().toISOString(),
        mode: 'focus',
      });
    }
    SoundService.stopAmbientSound();
    SoundService.playComplete();
    toggleTask(task.id);
    onClose();
  };

  const handleSetPreset = (minutes: number, targetMode: 'focus' | 'break') => {
    const secs = minutes * 60;
    endTimeRef.current = null;
    sessionLoggedRef.current = false;
    setMode(targetMode);
    setInitialDuration(secs);
    setTimeLeft(secs);
    setIsActive(false);
    SoundService.playPop();
  };

  const formatTime = (seconds: number) => {
    const m = Math.floor(seconds / 60);
    const s = seconds % 60;
    return `${m.toString().padStart(2, '0')}:${s.toString().padStart(2, '0')}`;
  };

  const progress = initialDuration > 0 ? (initialDuration - timeLeft) / initialDuration : 0;
  const strokeDashoffset = 2 * Math.PI * 130 * (1 - progress);

  return (
    <AnimatePresence>
      <motion.div
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        exit={{ opacity: 0 }}
        style={{
          position: 'fixed',
          top: 0,
          left: 0,
          right: 0,
          bottom: 0,
          background: 'radial-gradient(ellipse at center, rgba(20, 24, 38, 0.98) 0%, rgba(10, 12, 18, 1) 100%)',
          backdropFilter: 'blur(32px)',
          WebkitBackdropFilter: 'blur(32px)',
          zIndex: 99999,
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          justifyContent: 'space-between',
          padding: 'clamp(20px, 4vw, 48px)',
          boxSizing: 'border-box',
          overflowY: 'auto',
        }}
      >
        {/* Header Bar */}
        <div style={{ width: '100%', maxWidth: 760, display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: 8,
                color: mode === 'focus' ? 'var(--accent-primary)' : '#30d158',
                fontSize: '0.9rem',
                fontWeight: 700,
                letterSpacing: '0.08em',
                textTransform: 'uppercase',
              }}
            >
              {mode === 'focus' ? <Sparkles size={16} /> : <Coffee size={16} />}
              {mode === 'focus' ? 'Modo Enfoque Zen' : 'Descanso Regenerativo'}
            </div>
            {completedCycles > 0 && (
              <span
                style={{
                  fontSize: '0.78rem',
                  fontWeight: 700,
                  padding: '3px 10px',
                  borderRadius: 999,
                  background: 'rgba(48, 209, 88, 0.16)',
                  color: '#30d158',
                }}
              >
                {completedCycles} {completedCycles === 1 ? 'ciclo' : 'ciclos'} hoy
              </span>
            )}
          </div>

          <button
            onClick={() => {
              SoundService.stopAmbientSound();
              onClose();
            }}
            style={{
              width: 44,
              height: 44,
              borderRadius: 22,
              background: 'rgba(255, 255, 255, 0.08)',
              border: '1px solid rgba(255, 255, 255, 0.12)',
              color: 'rgba(255,255,255,0.75)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              cursor: 'pointer',
              transition: 'all 0.2s ease',
            }}
            title="Cerrar (Esc)"
          >
            <X size={20} />
          </button>
        </div>

        {/* Center Container */}
        <motion.div
          initial={{ y: 24, opacity: 0 }}
          animate={{ y: 0, opacity: 1 }}
          transition={{ duration: 0.4, ease: [0.22, 1, 0.36, 1] }}
          style={{ textAlign: 'center', maxWidth: '680px', width: '100%', display: 'flex', flexDirection: 'column', alignItems: 'center' }}
        >
          <h2
            style={{
              fontSize: 'clamp(1.6rem, 4vw, 2.8rem)',
              fontWeight: 700,
              lineHeight: 1.15,
              margin: '0 0 10px 0',
              color: 'white',
              fontFamily: 'var(--font-display)',
              letterSpacing: '-0.02em',
              wordBreak: 'break-word',
            }}
          >
            {task.title}
          </h2>

          {task.description && (
            <p
              style={{
                fontSize: 'clamp(0.95rem, 2vw, 1.15rem)',
                color: 'rgba(255,255,255,0.7)',
                margin: '0 0 24px 0',
                lineHeight: 1.5,
                maxWidth: 520,
                wordBreak: 'break-word',
              }}
            >
              {task.description}
            </p>
          )}

          {/* Circular SVG Timer */}
          <div
            style={{
              position: 'relative',
              width: 280,
              height: 280,
              margin: '12px 0 24px',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
            }}
          >
            <svg width="280" height="280" style={{ transform: 'rotate(-90deg)', position: 'absolute', inset: 0 }}>
              <circle cx="140" cy="140" r="130" stroke="rgba(255, 255, 255, 0.08)" strokeWidth="8" fill="none" />
              <circle
                cx="140"
                cy="140"
                r="130"
                stroke={mode === 'focus' ? 'url(#zenGradient)' : '#30d158'}
                strokeWidth="8"
                strokeDasharray={2 * Math.PI * 130}
                strokeDashoffset={strokeDashoffset}
                strokeLinecap="round"
                fill="none"
                style={{ transition: 'stroke-dashoffset 0.25s linear' }}
              />
              <defs>
                <linearGradient id="zenGradient" x1="0%" y1="0%" x2="100%" y2="100%">
                  <stop offset="0%" stopColor="var(--accent-primary, #0a84ff)" />
                  <stop offset="100%" stopColor="#30d158" />
                </linearGradient>
              </defs>
            </svg>

            <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', zIndex: 1 }}>
              <span
                style={{
                  fontSize: '4.2rem',
                  fontWeight: 800,
                  fontVariantNumeric: 'tabular-nums',
                  color: 'white',
                  letterSpacing: '-0.03em',
                  lineHeight: 1,
                }}
              >
                {formatTime(timeLeft)}
              </span>
              <span style={{ fontSize: '0.85rem', color: 'rgba(255,255,255,0.45)', marginTop: 8, textTransform: 'uppercase', letterSpacing: '0.1em' }}>
                {isActive ? (mode === 'focus' ? 'En progreso' : 'Descansando') : 'En pausa'}
              </span>
            </div>
          </div>

          {/* Preset Buttons (Focus + Break) */}
          <div style={{ display: 'flex', gap: 8, marginBottom: 20, flexWrap: 'wrap', justifyContent: 'center' }}>
            {[
              { label: '15m Express', mins: 15, target: 'focus' as const },
              { label: '25m Pomodoro', mins: 25, target: 'focus' as const },
              { label: '50m Profundo', mins: 50, target: 'focus' as const },
              { label: '☕ 5m Descanso', mins: 5, target: 'break' as const },
              { label: '☕ 15m Pausa', mins: 15, target: 'break' as const },
            ].map((p) => {
              const selected = mode === p.target && initialDuration === p.mins * 60;
              return (
                <button
                  key={`${p.target}_${p.mins}`}
                  onClick={() => handleSetPreset(p.mins, p.target)}
                  style={{
                    padding: '6px 14px',
                    borderRadius: 999,
                    background: selected ? 'rgba(255,255,255,0.2)' : 'rgba(255,255,255,0.06)',
                    border: '1px solid rgba(255,255,255,0.12)',
                    color: selected ? 'white' : 'rgba(255,255,255,0.6)',
                    fontSize: '0.82rem',
                    fontWeight: 600,
                    cursor: 'pointer',
                    transition: 'all 0.15s ease',
                  }}
                >
                  {p.label}
                </button>
              );
            })}
            <button
              onClick={() => {
                endTimeRef.current = null;
                setTimeLeft(initialDuration);
                setIsActive(false);
                SoundService.playPop();
              }}
              style={{
                padding: '6px 12px',
                borderRadius: 999,
                background: 'rgba(255,255,255,0.06)',
                border: '1px solid rgba(255,255,255,0.12)',
                color: 'rgba(255,255,255,0.6)',
                fontSize: '0.82rem',
                display: 'inline-flex',
                alignItems: 'center',
                gap: 4,
                cursor: 'pointer',
              }}
              title="Reiniciar temporizador"
            >
              <RotateCcw size={13} /> Reiniciar
            </button>
          </div>

          {/* Ambient Sound Selector */}
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: 10,
              marginBottom: 28,
              padding: '8px 16px',
              background: 'rgba(255,255,255,0.04)',
              borderRadius: 999,
              border: '1px solid rgba(255,255,255,0.08)',
            }}
          >
            <span style={{ fontSize: '0.8rem', color: 'rgba(255,255,255,0.5)', fontWeight: 600 }}>Ambiente:</span>
            <button
              onClick={() => setAmbientType('off')}
              style={{
                background: ambientType === 'off' ? 'rgba(255,255,255,0.2)' : 'transparent',
                color: ambientType === 'off' ? 'white' : 'rgba(255,255,255,0.5)',
                border: 'none',
                borderRadius: 999,
                padding: '4px 10px',
                fontSize: '0.78rem',
                cursor: 'pointer',
              }}
            >
              Silencio
            </button>
            <button
              onClick={() => setAmbientType('rain')}
              style={{
                background: ambientType === 'rain' ? 'var(--accent-primary)' : 'transparent',
                color: ambientType === 'rain' ? 'white' : 'rgba(255,255,255,0.5)',
                border: 'none',
                borderRadius: 999,
                padding: '4px 10px',
                fontSize: '0.78rem',
                display: 'flex',
                alignItems: 'center',
                gap: 4,
                cursor: 'pointer',
              }}
            >
              <CloudRain size={13} /> Lluvia
            </button>
            <button
              onClick={() => setAmbientType('waves')}
              style={{
                background: ambientType === 'waves' ? 'var(--accent-primary)' : 'transparent',
                color: ambientType === 'waves' ? 'white' : 'rgba(255,255,255,0.5)',
                border: 'none',
                borderRadius: 999,
                padding: '4px 10px',
                fontSize: '0.78rem',
                display: 'flex',
                alignItems: 'center',
                gap: 4,
                cursor: 'pointer',
              }}
            >
              <Waves size={13} /> Olas
            </button>
          </div>

          {/* Primary Action Controls */}
          <div style={{ display: 'flex', gap: 14, width: '100%', maxWidth: 440 }}>
            <button
              onClick={() => {
                SoundService.playPop();
                setIsActive(!isActive);
              }}
              style={{
                flex: 1,
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                gap: 8,
                padding: '16px 24px',
                background: isActive ? 'rgba(255, 255, 255, 0.12)' : 'var(--accent-primary)',
                color: 'white',
                border: 'none',
                borderRadius: 16,
                fontSize: '1.05rem',
                fontWeight: 700,
                cursor: 'pointer',
                boxShadow: isActive ? 'none' : '0 8px 24px rgba(10, 132, 255, 0.4)',
                transition: 'all 0.18s ease',
              }}
            >
              {isActive ? (
                <>
                  <Pause size={18} /> Pausar
                </>
              ) : (
                <>
                  <Play size={18} /> {mode === 'focus' ? 'Iniciar Enfoque' : 'Iniciar Descanso'}
                </>
              )}
            </button>

            <button
              onClick={handleComplete}
              style={{
                flex: 1,
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                gap: 8,
                padding: '16px 24px',
                background: '#30d158',
                color: '#000000',
                border: 'none',
                borderRadius: 16,
                fontSize: '1.05rem',
                fontWeight: 700,
                cursor: 'pointer',
                boxShadow: '0 8px 24px rgba(48, 209, 88, 0.4)',
                transition: 'all 0.18s ease',
              }}
            >
              <CheckCircle size={20} /> Completar
            </button>
          </div>
        </motion.div>

        <div style={{ color: 'rgba(255,255,255,0.35)', fontSize: '0.8rem', marginTop: 16 }}>
          Pulsa <kbd style={{ background: 'rgba(255,255,255,0.1)', padding: '2px 6px', borderRadius: 4, color: 'white' }}>Esc</kbd> para salir en cualquier momento
        </div>
      </motion.div>
    </AnimatePresence>
  );
}
