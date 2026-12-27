import { useState } from 'react';
import { BellRing, MapPin, Search } from 'lucide-react';
import type { TaskForm } from '../../../utils/taskForm';
import { Chips, SelectRow, SwitchRow, TextRow } from '../../ui/FormRows';
import { notify } from '../../ui/confirmDialog';

type Spot = { lat: number; lng: number; address: string };
const KEYS = { home: 'home_location', work: 'work_location' } as const;
const NAMES = { home: 'Casa', work: 'Trabajo' } as const;
const RADII = [{ value: 100, label: '100 metros' }, { value: 250, label: '250 metros' }, { value: 500, label: '500 metros' }, { value: 1000, label: '1 kilómetro' }];

function saved(place: keyof typeof KEYS): Spot | null {
  try { return JSON.parse(localStorage.getItem(KEYS[place]) ?? 'null') as Spot | null; } catch { return null; }
}
const near = (a?: Spot | null, b?: Spot | null) => Boolean(a && b && Math.abs(a.lat - b.lat) < 0.0001 && Math.abs(a.lng - b.lng) < 0.0001);

const whereAmI = (address: string) => new Promise<Spot>((resolve, reject) => {
  if (!navigator.geolocation) { reject(new Error('Este navegador no da la ubicación')); return; }
  navigator.geolocation.getCurrentPosition((p) => resolve({ lat: p.coords.latitude, lng: p.coords.longitude, address }), () => reject(new Error('No he podido saber dónde estás. Mira si el navegador tiene permiso')));
});

/** Un lugar escrito y, aparte, un aviso al llegar a él. */
export function PlaceRows({ form, set }: { form: TaskForm; set: (patch: Partial<TaskForm>) => void }) {
  const { location } = form;
  const [on, setOn] = useState(Boolean(location));
  const [searching, setSearching] = useState(false);
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<{ lat: string; lon: string; display_name: string }[] | null>(null);
  const [busy, setBusy] = useState(false);
  const chosen = near(location, saved('home')) ? 'home' : near(location, saved('work')) ? 'work' : location ? 'here' : undefined;
  const choose = (spot: Spot) => { set({ location: { ...spot, radius: location?.radius ?? 100 } }); setSearching(false); setResults(null); };

  const pick = async (place: 'here' | 'home' | 'work') => {
    const known = place === 'here' ? null : saved(place);
    if (known) { choose(known); return; }
    setBusy(true);
    try {
      const spot = await whereAmI(place === 'here' ? 'Donde estoy ahora' : NAMES[place]);
      if (place !== 'here') { localStorage.setItem(KEYS[place], JSON.stringify(spot)); notify(`He guardado donde estás ahora como «${NAMES[place]}»`); }
      choose(spot);
    } catch (error) { notify((error as Error).message); } finally { setBusy(false); }
  };
  const search = async () => {
    if (!query.trim()) return;
    setBusy(true);
    try {
      const response = await fetch(`https://nominatim.openstreetmap.org/search?format=json&q=${encodeURIComponent(query)}&limit=5`, { headers: { 'Accept-Language': 'es-ES,es;q=0.9' } });
      setResults(await response.json());
    } catch { notify('No he podido buscar la dirección. Mira la conexión y prueba otra vez'); } finally { setBusy(false); }
  };

  return (
    <>
      <TextRow id="campo-location" icon={<MapPin />} iconColor="var(--accent)" title="Lugar" value={form.locationName} placeholder="Dirección o sitio" onChange={(locationName) => set({ locationName })} />
      <SwitchRow
        icon={<BellRing />} iconColor="var(--red)" title="Avisar al llegar" sub={location?.address} checked={on}
        onChange={(next) => { setOn(next); if (!next) set({ location: undefined }); }}
      />
      {on && (
        <div className="form-row is-stack is-detail" aria-busy={busy}>
          <Chips
            label="Avisar al llegar a" options={[{ value: 'here', label: 'Aquí' }, { value: 'home', label: 'Casa' }, { value: 'work', label: 'Trabajo' }, { value: 'search', label: 'Buscar' }]}
            selected={[searching ? 'search' : chosen]} onToggle={(place) => { if (place === 'search') setSearching(true); else void pick(place as 'here'); }}
          />
          {searching && (
            <label className="menu-search">
              <Search size={17} aria-hidden="true" />
              <input type="search" value={query} autoFocus placeholder="Calle, tienda, barrio…" aria-label="Buscar dirección" enterKeyHint="search" onChange={(e) => setQuery(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); void search(); } }} />
            </label>
          )}
          {searching && results && (results.length
            ? <div className="form-results">{results.map((r) => <button key={r.display_name} type="button" className="ios-dropdown-item" onClick={() => choose({ lat: Number(r.lat), lng: Number(r.lon), address: r.display_name })}>{r.display_name}</button>)}</div>
            : <p className="menu-empty">No sale nada con ese nombre</p>)}
        </div>
      )}
      {on && location && <SelectRow title="A qué distancia" value={location.radius} options={RADII} onChange={(radius) => set({ location: { ...location, radius } })} />}
    </>
  );
}
