import React, { useEffect, useMemo, useState } from 'react';
import { Plus, Trash2 } from 'lucide-react';
import { HapticService } from '../../services/HapticService';
import { confirmDialog } from '../ui/confirmDialog';
import { FormGroup } from '../ui/FormRows';
import { BODY_METRICS_EVENT, METRIC_FIELDS, deleteBodyMetric, loadBodyMetrics, type BodyMetricEntry, type BodyMetricField } from './bodyData';
import { BodyMetricModal } from './BodyMetricModal';
import './body.css';

const SUMMARY: BodyMetricField[] = ['weight', 'waist', 'bodyFat', 'muscleMass'];
const CHART = { width: 500, height: 190, side: 26, top: 28, bottom: 34 };
const say = (value: number) => value.toLocaleString('es-ES', { maximumFractionDigits: 1 });
const dayOf = (entry: BodyMetricEntry) => new Date(`${entry.date}T12:00:00`).toLocaleDateString('es-ES', { day: 'numeric', month: 'short' });

export const BodyEvolution: React.FC = () => {
  const [metrics, setMetrics] = useState<BodyMetricEntry[]>(() => loadBodyMetrics());
  const [selectedField, setSelectedField] = useState<BodyMetricField>('weight');
  /** `null` = cerrada; `new` = medición nueva; si no, la que se edita. */
  const [editing, setEditing] = useState<BodyMetricEntry | 'new' | null>(null);

  // Lo que llega de otro dispositivo o de Helen se ve sin salir de la pantalla.
  useEffect(() => {
    const refresh = () => setMetrics(loadBodyMetrics());
    window.addEventListener(BODY_METRICS_EVENT, refresh);
    return () => window.removeEventListener(BODY_METRICS_EVENT, refresh);
  }, []);

  const field = METRIC_FIELDS.find((f) => f.key === selectedField) || METRIC_FIELDS[0];
  /** De cada medida, las veces que se ha tomado, de la más reciente a la más antigua. */
  const taken = useMemo(() => Object.fromEntries(METRIC_FIELDS.map(({ key }) => [key, metrics.filter((m) => m[key])])) as Record<BodyMetricField, BodyMetricEntry[]>, [metrics]);

  const chart = useMemo(() => {
    const series = [...taken[field.key]].reverse().map((m) => ({ day: dayOf(m), value: m[field.key] as number }));
    if (series.length < 2) return null;
    const values = series.map((point) => point.value);
    const low = Math.min(...values);
    const range = Math.max(...values) - low || 1;
    const points = series.map((point, i) => ({
      ...point,
      x: CHART.side + (i / (series.length - 1)) * (CHART.width - CHART.side * 2),
      y: CHART.height - CHART.bottom - ((point.value - low) / range) * (CHART.height - CHART.top - CHART.bottom),
      // Con muchas, solo se escriben la primera y la última: el resto se pisaría.
      labelled: series.length <= 6 || i === 0 || i === series.length - 1,
    }));
    return { points, line: points.map((p, i) => `${i ? 'L' : 'M'} ${p.x} ${p.y}`).join(' ') };
  }, [taken, field.key]);

  const handleDelete = async (entry: BodyMetricEntry) => {
    const ok = await confirmDialog({ title: '¿Eliminar esta medición?', message: `Se borrará la del ${dayOf(entry)}.`, confirmText: 'Eliminar', tone: 'danger' });
    if (!ok) return;
    HapticService.impact('light');
    setMetrics(deleteBodyMetric(entry.id));
  };

  return (
    <>
      <section className="form-group" aria-label="Tus medidas">
        <div className="body-stats">
          {SUMMARY.map((key) => {
            const { label, unit } = METRIC_FIELDS.find((f) => f.key === key)!;
            const [latest, previous] = taken[key];
            const change = latest && previous ? Math.round(((latest[key] as number) - (previous[key] as number)) * 10) / 10 : null;
            return (
              <div key={key} className="body-stat">
                <span className="body-stat-label">{label}</span>
                <span className="body-stat-value">{latest ? <>{say(latest[key] as number)}<small>{unit}</small></> : '–'}</span>
                <span className="body-stat-note">{!latest ? 'Sin medir' : change === null ? dayOf(latest) : change === 0 ? `Igual que el ${dayOf(previous)}` : `${change > 0 ? '+' : ''}${say(change)} ${unit} desde el ${dayOf(previous)}`}</span>
              </div>
            );
          })}
        </div>
        <button type="button" className="form-row is-action" onClick={() => setEditing('new')}>
          <span className="form-row-icon"><Plus size={20} /></span><span className="form-row-text">Registrar medición</span>
        </button>
      </section>

      <FormGroup title="Progreso">
        <div className="body-chips" role="group" aria-label="Medida de la gráfica">
          {METRIC_FIELDS.map((f) => (
            <button key={f.key} type="button" className="form-chip" aria-pressed={f.key === field.key} onClick={() => setSelectedField(f.key)}>{f.label}</button>
          ))}
        </div>
        {chart ? (
          <div className="body-chart">
            <svg viewBox={`0 0 ${CHART.width} ${CHART.height}`} role="img" aria-label={`${field.label}: de ${say(chart.points[0].value)} a ${say(chart.points[chart.points.length - 1].value)} ${field.unit}`}>
              <path d={chart.line} fill="none" stroke="var(--tint)" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" />
              {chart.points.map((p, i) => (
                <g key={i}>
                  <circle cx={p.x} cy={p.y} r="5" fill="var(--tint)" stroke="var(--surface)" strokeWidth="2.5" />
                  {p.labelled && <text className="is-value" x={p.x} y={p.y - 13} textAnchor="middle">{say(p.value)}</text>}
                  {p.labelled && <text x={p.x} y={CHART.height - 8} textAnchor="middle">{p.day}</text>}
                </g>
              ))}
            </svg>
          </div>
        ) : <p className="body-empty">Con dos mediciones de {field.label.toLowerCase()} aparece aquí la gráfica.</p>}
      </FormGroup>

      <FormGroup title="Historial">
        {metrics.length === 0 ? <p className="body-empty">Todavía no hay mediciones.</p> : metrics.map((entry) => {
          const [first, ...rest] = METRIC_FIELDS.filter((f) => entry[f.key]).map((f) => ({ label: f.label, value: `${say(entry[f.key] as number)} ${f.unit}` }));
          const details = [dayOf(entry), ...rest.map((m) => `${m.label} ${m.value}`), entry.notes].filter(Boolean).join(' · ');
          return (
            <div key={entry.id} className="form-row">
              <button type="button" className="manage-open" onClick={() => setEditing(entry)} aria-label={`Editar la medición del ${dayOf(entry)}`}>
                <span className="form-row-title">{!first ? 'Sin datos' : entry.weight ? first.value : `${first.label} ${first.value}`}</span>
                <span className="form-row-sub">{details}</span>
              </button>
              <button type="button" className="form-row-icon-btn" onClick={() => void handleDelete(entry)} aria-label={`Eliminar la medición del ${dayOf(entry)}`}><Trash2 size={18} aria-hidden="true" /></button>
            </div>
          );
        })}
      </FormGroup>

      {editing && <BodyMetricModal onClose={() => setEditing(null)} onSaved={setMetrics} initialData={editing === 'new' ? null : editing} />}
    </>
  );
};
