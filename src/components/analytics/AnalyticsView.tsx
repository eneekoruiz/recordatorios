import { useMemo } from 'react';
import { Flame, Target, ArrowUpRight, ListTodo, ChevronLeft, Timer, Wallet, Calendar } from 'lucide-react';
import { motion } from 'framer-motion';
import { useAppStore } from '../../store/useAppStore';
import { useNavigation } from '../../hooks/useNavigation';
import { computeAnalyticsMetrics } from '../../services/TaskService';
import { formatCurrency } from '../../utils/dateUtils';

const HEATMAP_COLORS: Record<0 | 1 | 2 | 3 | 4, string> = {
  0: 'var(--bg-hover)',
  1: 'rgba(52, 199, 89, 0.28)',
  2: 'rgba(52, 199, 89, 0.52)',
  3: 'rgba(52, 199, 89, 0.76)',
  4: '#34C759',
};

export function AnalyticsView() {
  const { reset } = useNavigation();
  const tasks = useAppStore((state) => state.tasks);
  const cycles = useAppStore((state) => state.cycles);
  const lists = useAppStore((state) => state.lists);
  const zenSessions = useAppStore((state) => state.zenSessions);
  const currency = useAppStore((state) => state.currency);

  const metrics = useMemo(
    () => computeAnalyticsMetrics(Object.values(tasks), cycles, lists, zenSessions),
    [tasks, cycles, lists, zenSessions]
  );

  const maxBarCount = Math.max(1, ...metrics.last7Days.map((d) => d.count));

  const containerVariants: any = {
    hidden: { opacity: 0 },
    show: { opacity: 1, transition: { staggerChildren: 0.06 } },
  };

  const itemVariants: any = {
    hidden: { opacity: 0, y: 16 },
    show: { opacity: 1, y: 0, transition: { type: 'spring', stiffness: 300, damping: 24 } },
  };

  return (
    <main style={{ padding: 'var(--space-24)', maxWidth: 1000, margin: '0 auto', overflowY: 'auto', height: '100%' }}>
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 'var(--space-16)' }}>
        <button
          onClick={() => reset('HOME')}
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: '6px',
            background: 'var(--bg-surface)',
            border: '1px solid var(--border-subtle)',
            borderRadius: 'var(--radius-full)',
            padding: '8px 16px',
            color: 'var(--text-primary)',
            fontWeight: 500,
            cursor: 'pointer',
            transition: 'all 0.2s ease',
          }}
        >
          <ChevronLeft size={18} /> Volver a Listas
        </button>
      </div>

      <header style={{ marginBottom: 'var(--space-24)' }}>
        <h1 className="text-display" style={{ color: 'var(--accent-purple)', marginBottom: 0 }}>
          Estadísticas y Hábitos
        </h1>
        <p className="text-secondary" style={{ marginTop: 8 }}>
          Métricas reales basadas en tu historial de tareas completadas y sesiones Zen.
        </p>
      </header>

      <motion.div
        variants={containerVariants}
        initial="hidden"
        animate="show"
        style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-24)', paddingBottom: 40 }}
      >
        {/* Top Metrics Cards */}
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: 'var(--space-16)' }}>
          <motion.div
            variants={itemVariants}
            className="surface-card"
            style={{ padding: 'var(--space-24)', background: 'linear-gradient(135deg, var(--bg-surface) 0%, rgba(255, 59, 48, 0.05) 100%)' }}
          >
            <div className="text-muted" style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: '0.9rem' }}>
              <Flame size={18} color="var(--accent-red)" /> Racha Actual
            </div>
            <div style={{ fontSize: '2.8rem', fontWeight: 700, marginTop: 'var(--space-12)', fontFamily: 'var(--font-display)', letterSpacing: '-0.02em' }}>
              {metrics.currentStreak}{' '}
              <span style={{ fontSize: '1.05rem', color: 'var(--text-tertiary)', fontWeight: 500 }}>días</span>
            </div>
            <div style={{ fontSize: '0.8rem', color: 'var(--text-secondary)', marginTop: 6 }}>
              Mejor racha: <strong>{metrics.bestStreak}</strong> días
            </div>
          </motion.div>

          <motion.div
            variants={itemVariants}
            className="surface-card"
            style={{ padding: 'var(--space-24)', background: 'linear-gradient(135deg, var(--bg-surface) 0%, rgba(52, 199, 89, 0.05) 100%)' }}
          >
            <div className="text-muted" style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: '0.9rem' }}>
              <Target size={18} color="var(--accent-green)" /> Tasa de Éxito
            </div>
            <div
              style={{
                fontSize: '2.8rem',
                fontWeight: 700,
                marginTop: 'var(--space-12)',
                color: metrics.completionRate >= 70 ? 'var(--accent-green)' : 'var(--text-primary)',
                fontFamily: 'var(--font-display)',
                letterSpacing: '-0.02em',
              }}
            >
              {metrics.completionRate}%
            </div>
            <div style={{ fontSize: '0.8rem', color: 'var(--text-secondary)', marginTop: 6 }}>
              <strong>{metrics.completedThisWeek}</strong> completadas esta semana
            </div>
          </motion.div>

          <motion.div
            variants={itemVariants}
            className="surface-card"
            style={{ padding: 'var(--space-24)', background: 'linear-gradient(135deg, var(--bg-surface) 0%, rgba(175, 82, 222, 0.05) 100%)' }}
          >
            <div className="text-muted" style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: '0.9rem' }}>
              <Timer size={18} color="var(--accent-purple)" /> Enfoque Zen
            </div>
            <div style={{ fontSize: '2.8rem', fontWeight: 700, marginTop: 'var(--space-12)', fontFamily: 'var(--font-display)', letterSpacing: '-0.02em' }}>
              {metrics.totalZenMinutes}{' '}
              <span style={{ fontSize: '1.05rem', color: 'var(--text-tertiary)', fontWeight: 500 }}>min</span>
            </div>
            <div style={{ fontSize: '0.8rem', color: 'var(--text-secondary)', marginTop: 6 }}>
              <strong>{metrics.zenSessionCount}</strong> sesiones completadas
            </div>
          </motion.div>

          <motion.div
            variants={itemVariants}
            className="surface-card"
            style={{ padding: 'var(--space-24)', background: 'linear-gradient(135deg, var(--bg-surface) 0%, rgba(10, 132, 255, 0.05) 100%)' }}
          >
            <div className="text-muted" style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: '0.9rem' }}>
              <ListTodo size={18} color="var(--accent-primary)" /> Resumen Tareas
            </div>
            <div style={{ fontSize: '2.8rem', fontWeight: 700, marginTop: 'var(--space-12)', fontFamily: 'var(--font-display)', letterSpacing: '-0.02em' }}>
              {metrics.totalHistoricalCompletions}{' '}
              <span style={{ fontSize: '1.05rem', color: 'var(--text-tertiary)', fontWeight: 500 }}>cierres</span>
            </div>
            <div style={{ fontSize: '0.8rem', color: 'var(--text-secondary)', marginTop: 6 }}>
              {metrics.totalPending} pendientes · {metrics.totalCompleted} al día
            </div>
          </motion.div>
        </div>

        {/* Real 7-Day Activity Bar Chart */}
        <motion.div variants={itemVariants} className="surface-card" style={{ padding: 'var(--space-24)' }}>
          <h3 className="text-title" style={{ margin: '0 0 var(--space-24) 0', display: 'flex', alignItems: 'center', gap: 10 }}>
            <ArrowUpRight size={22} color="var(--accent-primary)" /> Actividad Real (Últimos 7 días)
          </h3>

          <div
            style={{
              display: 'flex',
              alignItems: 'flex-end',
              height: '200px',
              gap: 'var(--space-12)',
              paddingBottom: 'var(--space-12)',
              borderBottom: '1px solid var(--border-subtle)',
            }}
          >
            {metrics.last7Days.map((day) => {
              const heightPct = day.count === 0 ? 4 : Math.max(12, Math.round((day.count / maxBarCount) * 100));
              return (
                <div
                  key={day.dateKey}
                  style={{ flex: 1, height: '100%', display: 'flex', flexDirection: 'column', justifyContent: 'flex-end', alignItems: 'center', gap: 6 }}
                  title={`${day.dateKey}: ${day.count} completadas`}
                >
                  <span style={{ fontSize: '0.78rem', fontWeight: 700, color: day.count > 0 ? 'var(--text-primary)' : 'var(--text-tertiary)' }}>
                    {day.count}
                  </span>
                  <motion.div
                    initial={{ height: 0 }}
                    animate={{ height: `${heightPct}%` }}
                    transition={{ duration: 0.5, type: 'spring', bounce: 0.25 }}
                    style={{
                      width: '100%',
                      maxWidth: 54,
                      background: day.isToday
                        ? 'linear-gradient(180deg, var(--accent-primary) 0%, rgba(10,132,255,0.45) 100%)'
                        : day.count > 0
                          ? 'var(--accent-green)'
                          : 'var(--border-subtle)',
                      borderRadius: '8px 8px 2px 2px',
                    }}
                  />
                </div>
              );
            })}
          </div>
          <div style={{ display: 'flex', justifyContent: 'space-between', marginTop: 12, gap: 'var(--space-12)' }}>
            {metrics.last7Days.map((day) => (
              <span
                key={day.dateKey}
                style={{
                  flex: 1,
                  textAlign: 'center',
                  color: day.isToday ? 'var(--accent-primary)' : 'var(--text-secondary)',
                  fontSize: '0.85rem',
                  fontWeight: day.isToday ? 700 : 500,
                }}
              >
                {day.label}
              </span>
            ))}
          </div>
        </motion.div>

        {/* 12-Week (84-Day) Habit Heatmap */}
        <motion.div variants={itemVariants} className="surface-card" style={{ padding: 'var(--space-24)' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 12, marginBottom: 16 }}>
            <h3 className="text-title" style={{ margin: 0, display: 'flex', alignItems: 'center', gap: 10 }}>
              <Calendar size={20} color="var(--accent-green)" /> Constancia (Últimas 12 semanas)
            </h3>
            <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: '0.75rem', color: 'var(--text-tertiary)' }}>
              <span>Menos</span>
              {([0, 1, 2, 3, 4] as const).map((lvl) => (
                <span
                  key={lvl}
                  style={{
                    width: 12,
                    height: 12,
                    borderRadius: 3,
                    background: HEATMAP_COLORS[lvl],
                    border: '1px solid var(--border-subtle)',
                  }}
                />
              ))}
              <span>Más</span>
            </div>
          </div>

          <div
            style={{
              display: 'grid',
              gridTemplateRows: 'repeat(7, 1fr)',
              gridAutoFlow: 'column',
              gap: 5,
              overflowX: 'auto',
              paddingBottom: 4,
            }}
          >
            {metrics.heatmap84Days.map((cell) => (
              <div
                key={cell.dateKey}
                title={`${cell.label}: ${cell.count} ${cell.count === 1 ? 'tarea completada' : 'tareas completadas'}`}
                style={{
                  width: 16,
                  height: 16,
                  borderRadius: 4,
                  background: HEATMAP_COLORS[cell.level],
                  border: '1px solid var(--border-subtle)',
                }}
              />
            ))}
          </div>
        </motion.div>

        {/* List Breakdown + Optional Financial Summary */}
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(280px, 1fr))', gap: 'var(--space-16)' }}>
          {metrics.listBreakdown.length > 0 && (
            <motion.div variants={itemVariants} className="surface-card" style={{ padding: 'var(--space-24)' }}>
              <h3 className="text-title" style={{ margin: '0 0 16px 0' }}>
                Progreso por Lista
              </h3>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
                {metrics.listBreakdown.map((item) => (
                  <div key={item.id} style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.88rem' }}>
                      <span style={{ fontWeight: 600, display: 'flex', alignItems: 'center', gap: 8 }}>
                        <span style={{ width: 10, height: 10, borderRadius: '50%', background: item.color }} />
                        {item.name}
                      </span>
                      <span style={{ color: 'var(--text-secondary)' }}>
                        {item.completed}/{item.total} ({item.rate}%)
                      </span>
                    </div>
                    <div style={{ height: 6, borderRadius: 999, background: 'var(--bg-hover)', overflow: 'hidden' }}>
                      <div
                        style={{
                          width: `${item.rate}%`,
                          height: '100%',
                          background: item.color,
                          borderRadius: 999,
                          transition: 'width 0.4s ease',
                        }}
                      />
                    </div>
                  </div>
                ))}
              </div>
            </motion.div>
          )}

          {metrics.financialSummary.totalCost > 0 && (
            <motion.div variants={itemVariants} className="surface-card" style={{ padding: 'var(--space-24)' }}>
              <h3 className="text-title" style={{ margin: '0 0 16px 0', display: 'flex', alignItems: 'center', gap: 10 }}>
                <Wallet size={20} color="var(--accent-orange)" /> Resumen Financiero
              </h3>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.95rem' }}>
                  <span style={{ color: 'var(--text-secondary)' }}>Pendiente de compra/pago</span>
                  <strong style={{ color: 'var(--accent-orange)' }}>
                    {formatCurrency(metrics.financialSummary.pendingCost, currency)}
                  </strong>
                </div>
                <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.95rem' }}>
                  <span style={{ color: 'var(--text-secondary)' }}>Completado</span>
                  <strong style={{ color: 'var(--accent-green)' }}>
                    {formatCurrency(metrics.financialSummary.completedCost, currency)}
                  </strong>
                </div>
                <div style={{ height: 1, background: 'var(--border-subtle)' }} />
                <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '1.05rem' }}>
                  <span style={{ fontWeight: 600 }}>Total acumulado</span>
                  <strong>{formatCurrency(metrics.financialSummary.totalCost, currency)}</strong>
                </div>
              </div>
            </motion.div>
          )}
        </div>
      </motion.div>
    </main>
  );
}
