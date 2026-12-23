import { useState } from 'react';
import { finishAccountSetup } from '../../data/listTemplates';
import { HapticService } from '../../services/HapticService';
import { useAppStore } from '../../store/useAppStore';
import { AppLogo } from '../ui/AppLogo';
import { TemplateGrid } from './TemplateGrid';

/** Primera vez: se elige qué se quiere llevar y la app empieza solo con eso. */
export function WelcomeSetup({ onDone }: { onDone: (firstView: string) => void }) {
  const [selected, setSelected] = useState<string[]>([]);
  const [name, setName] = useState('');
  const setDisplayName = useAppStore((state) => state.setDisplayName);

  const start = (ids: string[]) => {
    HapticService.notification('success');
    if (name.trim()) setDisplayName(name.trim());
    finishAccountSetup(ids);
    onDone(ids.length === 1 ? `list_${ids[0]}` : 'smart_today');
  };

  return (
    <main className="welcome" data-testid="welcome-setup">
      <div className="welcome-body">
        <AppLogo size={52} />
        <h1>¿Qué quieres llevar al día?</h1>
        <p>Elige las listas que te sirvan. Cada una trae sus opciones, y luego puedes cambiarlas, borrarlas o añadir otras.</p>
        <label className="welcome-name">
          <span>¿Cómo te llamas?</span>
          <input type="text" value={name} maxLength={60} placeholder="Opcional" autoComplete="given-name" onChange={(e) => setName(e.target.value)} />
        </label>
        <TemplateGrid
          selected={selected}
          onPick={(t) => {
            HapticService.selection();
            setSelected((prev) => (prev.includes(t.id) ? prev.filter((id) => id !== t.id) : [...prev, t.id]));
          }}
        />
      </div>
      <footer className="welcome-actions">
        <button type="button" className="welcome-start" disabled={!selected.length} onClick={() => start(selected)}>
          {selected.length === 1 ? 'Empezar con 1 lista' : selected.length ? `Empezar con ${selected.length} listas` : 'Elige alguna lista'}
        </button>
        <button type="button" className="welcome-skip" onClick={() => start([])}>Empezar en blanco</button>
      </footer>
    </main>
  );
}
