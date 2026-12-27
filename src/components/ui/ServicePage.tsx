import { useState, type ComponentType, type CSSProperties, type ReactNode } from 'react';
import { ChevronLeft } from 'lucide-react';
import { HapticService } from '../../services/HapticService';

interface ServicePageProps {
  title: string;
  icon: ComponentType<{ size?: number; strokeWidth?: number }>;
  /** El color del velo y del icono, como el de una lista. */
  tint: string;
  onBack: () => void;
  /** Botones de la barra, arriba a la derecha. */
  actions?: ReactNode;
  /** Lo que va pegado al título: un selector, un atajo. */
  controls?: ReactNode;
  className?: string;
  children: ReactNode;
}

/** Las pantallas que no son una lista (Estadísticas, Entrenamiento, Importar…), con la misma barra y el mismo título que ellas. */
export function ServicePage({ title, icon: Icon, tint, onBack, actions, controls, className = '', children }: ServicePageProps) {
  const [scrolled, setScrolled] = useState(false);
  return (
    <main className={`main-content ${className}`.trim()} aria-label={title} data-scrolled={scrolled || undefined} style={{ '--tint': tint } as CSSProperties}>
      <header className="topbar" data-scrolled={scrolled || undefined}>
        <button type="button" className="bar-btn is-back" data-testid="content-back-btn" aria-label="Listas" title="Volver a las listas" onClick={() => { HapticService.selection(); onBack(); }}>
          <ChevronLeft size={24} strokeWidth={2.2} aria-hidden="true" />
        </button>
        <span className="topbar-title" aria-hidden="true">{title}</span>
        {actions && <div className="topbar-actions">{actions}</div>}
      </header>
      <div className="content-scroll is-service" onScroll={(e) => setScrolled(e.currentTarget.scrollTop > 48)}>
        <div>
          <header className="content-header">
            <div className="page-head">
              <span className="page-icon" style={{ color: '#ffffff' }} aria-hidden="true"><Icon size={26} strokeWidth={2} /></span>
              <div className="page-head-text"><h1 className="view-title">{title}</h1></div>
            </div>
            {controls && <div className="page-controls">{controls}</div>}
          </header>
          <div className="service-body form-stack">{children}</div>
        </div>
      </div>
    </main>
  );
}
