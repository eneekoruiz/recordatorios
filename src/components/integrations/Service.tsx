import { useState, type ReactNode } from 'react';
import { HapticService } from '../../services/HapticService';
import { LinkRow } from '../ui/FormRows';

export const toast = (detail: string) => { window.dispatchEvent(new CustomEvent('show-toast', { detail })); };

export async function copy(text: string, done: string) {
  HapticService.selection();
  try {
    await navigator.clipboard.writeText(text);
    toast(done);
  } catch {
    toast('No se pudo copiar. Inténtalo de nuevo.');
  }
}

export const openTab = (url: string) => { HapticService.selection(); window.open(url, '_blank', 'noopener'); };

/** Una acción dentro de una conexión. */
export function Action({ children, onClick, disabled, danger }: { children: ReactNode; onClick: () => void; disabled?: boolean; danger?: boolean }) {
  return <button type="button" className={`form-row ${danger ? 'is-danger' : 'is-action'}`} disabled={disabled} onClick={onClick}><span className="form-row-title">{children}</span></button>;
}

/** Una conexión: su fila y, al abrirla, lo que se puede hacer con ella. */
export function Service({ icon, color, title, sub, value, children }: { icon: ReactNode; color: string; title: string; sub?: string; value?: ReactNode; children: ReactNode }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <LinkRow icon={icon} iconColor={color} title={title} sub={sub} value={value} open={open} onClick={() => { HapticService.selection(); setOpen(!open); }} />
      {open && <div className="service">{children}</div>}
    </>
  );
}
