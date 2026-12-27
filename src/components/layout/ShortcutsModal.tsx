import { useEffect, type FC } from 'react';
import { AnimatePresence } from 'framer-motion';
import { FormGroup } from '../ui/FormRows';
import { FormSheet } from '../ui/FormSheet';
import { modKey } from '../../utils/platform';

interface ShortcutsModalProps {
  isOpen: boolean;
  onClose: () => void;
}

export const ShortcutsModal: FC<ShortcutsModalProps> = ({ isOpen, onClose }) => {
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (isOpen && e.key === 'Escape') {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, onClose]);

  const mod = modKey();

  // Solo los atajos que la app implementa de verdad (App.tsx).
  const groups: { title: string; items: { label: string; keys: string[] }[] }[] = [
    {
      title: 'Ir a',
      items: [
        { label: 'Diario', keys: ['1'] },
        { label: 'Semanal', keys: ['2'] },
        { label: 'Todos', keys: ['3'] },
        { label: 'Bandeja de entrada', keys: ['4'] },
        { label: 'Estadísticas', keys: ['5'] },
        { label: 'Importar', keys: ['6'] },
      ],
    },
    {
      title: 'Acciones',
      items: [
        { label: 'Buscar', keys: ['/'] },
        { label: 'Buscar (desde cualquier campo)', keys: [mod, 'K'] },
        { label: 'Nuevo recordatorio', keys: ['N'] },
        { label: 'Asistente', keys: [mod, 'J'] },
        { label: 'Deshacer la última eliminación', keys: [mod, 'Z'] },
        { label: 'Cerrar', keys: ['Esc'] },
        { label: 'Mostrar estos atajos', keys: ['?'] },
      ],
    },
    {
      title: 'Gestos',
      items: [
        { label: 'Completar un recordatorio', keys: ['Deslizar →'] },
        { label: 'Eliminar un recordatorio', keys: ['← Deslizar'] },
        { label: 'Más opciones', keys: ['Mantener pulsado'] },
        { label: 'Volver a las listas (móvil)', keys: ['Desde el borde →'] },
      ],
    },
  ];

  return (
    <AnimatePresence>
      {isOpen && (
        <FormSheet readOnly title="Atajos de teclado" onClose={onClose} onConfirm={onClose} confirmLabel="Listo" cancelLabel={null} testId="shortcuts-modal">
          {groups.map((group) => (
            <FormGroup key={group.title} title={group.title}>
              {group.items.map((item) => (
                <div key={item.label} className="form-row">
                  <span className="form-row-text">{item.label}</span>
                  <span className="kbd-group">{item.keys.map((k) => <kbd key={k} className="kbd">{k}</kbd>)}</span>
                </div>
              ))}
            </FormGroup>
          ))}
        </FormSheet>
      )}
    </AnimatePresence>
  );
};
