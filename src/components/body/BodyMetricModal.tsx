import React, { useRef, useState } from 'react';
import { HapticService } from '../../services/HapticService';
import { FormSheet } from '../ui/FormSheet';
import { METRIC_FIELDS, getTodayDateString, saveBodyMetric, type BodyMetricEntry, type BodyMetricField } from './bodyData';
import './body.css';

interface BodyMetricModalProps {
  onClose: () => void;
  onSaved: (metrics: BodyMetricEntry[]) => void;
  /** Medición que se edita; sin ella, una nueva. */
  initialData?: BodyMetricEntry | null;
}

const MAIN_FIELDS: BodyMetricField[] = ['weight', 'bodyFat', 'muscleMass'];
/** Topes para cazar una coma olvidada (745 por 74,5). */
const LIMITS: Partial<Record<BodyMetricField, [number, number]>> = { weight: [20, 300], bodyFat: [3, 60], muscleMass: [10, 150] };

const parseNum = (value = ''): number | null => {
  const n = parseFloat(value.replace(',', '.'));
  return Number.isFinite(n) && n > 0 ? n : null;
};

export const BodyMetricModal: React.FC<BodyMetricModalProps> = ({ onClose, onSaved, initialData }) => {
  const formRef = useRef<HTMLFormElement>(null);
  const [date, setDate] = useState(initialData?.date || getTodayDateString());
  const [values, setValues] = useState<Partial<Record<BodyMetricField, string>>>(() =>
    Object.fromEntries(METRIC_FIELDS.map(({ key }) => [key, initialData?.[key] ? String(initialData[key]) : ''])));
  const [notes, setNotes] = useState(initialData?.notes || '');
  const isEmpty = !METRIC_FIELDS.some(({ key }) => parseNum(values[key]));

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (isEmpty || !date) return;
    HapticService.impact('medium');
    const measures = Object.fromEntries(METRIC_FIELDS.map(({ key }) => [key, parseNum(values[key])]));
    onSaved(saveBodyMetric({ id: initialData?.id, date, ...measures, notes: notes.trim() || null }));
    onClose();
  };

  const renderFields = (main: boolean) => METRIC_FIELDS.filter(({ key }) => MAIN_FIELDS.includes(key) === main).map(({ key, label, unit }) => {
    const [min, max] = LIMITS[key] ?? [10, 250];
    return (
      <label key={key} className="form-row body-field">
        <span className="form-row-text"><span className="form-row-title">{label}</span></span>
        <input
          type="number"
          inputMode="decimal"
          step="0.1"
          min={min}
          max={max}
          placeholder="Sin medir"
          value={values[key]}
          onChange={(e) => setValues((current) => ({ ...current, [key]: e.target.value }))}
        />
        <span className="body-field-unit">{unit}</span>
      </label>
    );
  });

  return (
    <FormSheet
      title={initialData ? 'Editar medición' : 'Nueva medición'}
      onClose={onClose}
      onConfirm={() => formRef.current?.requestSubmit()}
      confirmLabel="Guardar"
      confirmDisabled={isEmpty || !date}
    >
      <form ref={formRef} className="body-form" onSubmit={handleSubmit}>
        <div className="form-group">
          <label className="form-row body-field">
            <span className="form-row-text"><span className="form-row-title">Fecha</span></span>
            <input type="date" value={date} onChange={(e) => setDate(e.target.value)} required />
          </label>
          {renderFields(true)}
        </div>
        <p className="form-group-label">Medidas</p>
        <div className="form-group">{renderFields(false)}</div>
        <p className="form-group-label">Notas</p>
        <div className="form-group">
          <textarea className="form-input body-notes" aria-label="Notas" placeholder="Hora de pesaje, sensaciones…" value={notes} onChange={(e) => setNotes(e.target.value)} />
        </div>
        {/* Intro en un campo guarda, como en cualquier formulario. */}
        <button type="submit" hidden />
      </form>
    </FormSheet>
  );
};
