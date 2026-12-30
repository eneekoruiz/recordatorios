import { useEffect, useState } from 'react';
import { useAppStore } from '../../store/useAppStore';
import { apiUrl, isOfflineToken } from '../../sync/syncManager';
import { FormGroup } from '../ui/FormRows';
import { Meter } from '../ui/Meter';

interface CloudUsage {
  bytes: number;
  seconds: number;
  limits: { bytes: number; seconds: number } | null;
}

const number = (value: number) => value.toLocaleString('es-ES', { maximumFractionDigits: value < 10 ? 1 : 0 });
const size = (bytes: number) => (bytes < 1024 ** 3 ? `${number(bytes / 1024 ** 2)} MB` : `${number(bytes / 1024 ** 3)} GB`);
const hours = (seconds: number) => `${number(seconds / 3600)} h`;
const WARN_FROM = 0.7;

/** Lo que lleva gastado este mes la base de datos gratuita, que se para al llegar a su tope. Sin tope no se enseña. */
export function CloudUsageCard() {
  const token = useAppStore((s) => s.token);
  const [usage, setUsage] = useState<CloudUsage | null>(null);

  useEffect(() => {
    if (!token || isOfflineToken(token)) return;
    const leaving = new AbortController();
    fetch(apiUrl('/api/usage'), { headers: { Authorization: `Bearer ${token}` }, signal: leaving.signal })
      .then(async (res) => setUsage(res.ok ? await res.json() : null))
      .catch(() => undefined);
    return () => leaving.abort();
  }, [token]);

  if (!usage?.limits) return null;
  const rows = [
    { title: 'Datos descargados', value: size(usage.bytes), limit: size(usage.limits.bytes), share: usage.bytes / usage.limits.bytes },
    { title: 'Tiempo en marcha', value: hours(usage.seconds), limit: hours(usage.limits.seconds), share: usage.seconds / usage.limits.seconds },
  ];

  return (
    <section data-testid="cloud-usage-card">
      <FormGroup title="Uso de la nube este mes" note="Cuenta aproximada de la base de datos gratuita. Si llega a un tope se para hasta el mes siguiente: la app sigue funcionando y lo sube todo al volver.">
        {rows.map(({ title, value, limit, share }) => (
          <div key={title} className="form-row is-stack progress-row">
            <span className="form-row-line">
              <span className="form-row-title">{title}</span>
              <span className="form-row-value">{value} <small>de {limit}</small></span>
            </span>
            <Meter share={share} color={share >= WARN_FROM ? 'var(--red)' : undefined} />
          </div>
        ))}
      </FormGroup>
    </section>
  );
}
