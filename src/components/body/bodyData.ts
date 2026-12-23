export interface BodyMetricEntry {
  id: string;
  date: string; // YYYY-MM-DD
  weight?: number | null; // kg (Helen puede apuntar solo una medida)
  waist?: number | null; // cm
  chest?: number | null; // cm
  arm?: number | null; // cm
  hip?: number | null; // cm
  thigh?: number | null; // cm
  bodyFat?: number | null; // %
  muscleMass?: number | null; // kg
  notes?: string | null;
  createdAt: string;
}

export type BodyMetricField = 'weight' | 'waist' | 'chest' | 'arm' | 'hip' | 'thigh' | 'bodyFat' | 'muscleMass';

export const METRIC_FIELDS: { key: BodyMetricField; label: string; unit: string; icon: string }[] = [
  { key: 'weight', label: 'Peso', unit: 'kg', icon: '⚖️' },
  { key: 'waist', label: 'Cintura', unit: 'cm', icon: '📏' },
  { key: 'chest', label: 'Pecho', unit: 'cm', icon: '📐' },
  { key: 'arm', label: 'Brazo', unit: 'cm', icon: '💪' },
  { key: 'hip', label: 'Cadera', unit: 'cm', icon: '👖' },
  { key: 'thigh', label: 'Muslo', unit: 'cm', icon: '🦵' },
  { key: 'bodyFat', label: 'Grasa', unit: '%', icon: '💧' },
  { key: 'muscleMass', label: 'Masa Muscular', unit: 'kg', icon: '⚡' },
];

export const BODY_STORAGE_KEY = 'recordatorios_body_metrics';
/** Lo borrado aquí que aún no sabe el servidor: id → qué día era y cuándo se borró. */
export const BODY_DELETED_KEY = 'recordatorios_body_deleted';
export const BODY_METRICS_EVENT = 'body-metrics-changed';
export type DeletedBodyMetrics = Record<string, { date: string; at: string }>;

export function getTodayDateString(): string {
  const d = new Date();
  const year = d.getFullYear();
  const month = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

export function loadBodyMetrics(): BodyMetricEntry[] {
  try {
    const raw = localStorage.getItem(BODY_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (Array.isArray(parsed)) {
      return parsed.sort((a, b) => b.date.localeCompare(a.date));
    }
    return [];
  } catch {
    return [];
  }
}

export function loadDeletedBodyMetrics(): DeletedBodyMetrics {
  try {
    return JSON.parse(localStorage.getItem(BODY_DELETED_KEY) || '{}') || {};
  } catch {
    return {};
  }
}

/** Escribe las medidas y las marcas de borrado, y avisa a las pantallas. Falla si no hay almacenamiento. */
export function storeBodyMetrics(metrics: BodyMetricEntry[], deleted: DeletedBodyMetrics): void {
  localStorage.setItem(BODY_DELETED_KEY, JSON.stringify(deleted));
  localStorage.setItem(BODY_STORAGE_KEY, JSON.stringify(metrics));
  window.dispatchEvent(new CustomEvent(BODY_METRICS_EVENT));
}

/** Ahora, pero siempre después de lo que sustituye: aunque dos relojes no cuadren, gana el último cambio. */
const laterThan = (previous?: string) => new Date(Math.max(Date.now(), (Date.parse(previous ?? '') || 0) + 1)).toISOString();

/** Guarda lo que queda y apunta como borrado lo que ya no está. */
function replaceBodyMetrics(existing: BodyMetricEntry[], updated: BodyMetricEntry[]): void {
  const kept = new Set(updated.map((m) => m.id));
  const deleted = loadDeletedBodyMetrics();
  for (const m of existing) if (!kept.has(m.id)) deleted[m.id] = { date: m.date, at: laterThan(m.createdAt) };
  try {
    storeBodyMetrics(updated, deleted);
  } catch {
    // Ignore storage errors
  }
}

export function saveBodyMetric(entry: Omit<BodyMetricEntry, 'id' | 'createdAt'> & { id?: string }): BodyMetricEntry[] {
  const existing = loadBodyMetrics();
  const id = entry.id || `body_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`;
  const fullEntry: BodyMetricEntry = {
    ...entry,
    id,
    createdAt: laterThan(existing.find((m) => m.id === id)?.createdAt),
  };

  const filtered = existing.filter((m) => m.id !== id && m.date !== entry.date);
  const updated = [fullEntry, ...filtered].sort((a, b) => b.date.localeCompare(a.date));
  replaceBodyMetrics(existing, updated);
  return updated;
}

export function deleteBodyMetric(id: string): BodyMetricEntry[] {
  const existing = loadBodyMetrics();
  const updated = existing.filter((m) => m.id !== id);
  replaceBodyMetrics(existing, updated);
  return updated;
}
