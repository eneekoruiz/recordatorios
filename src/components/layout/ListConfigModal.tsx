import { useState, useEffect } from 'react';
import { createPortal } from 'react-dom';
import { motion, AnimatePresence } from 'framer-motion';
import { Check, Folder, X } from 'lucide-react';
import { useAppStore } from '../../store/useAppStore';
import { LIST_ICON_MAP, LIST_ICON_NAMES, getListIcon } from '../../constants/icons';

interface ListConfigModalProps {
  isOpen: boolean;
  onClose: () => void;
  listId?: string; // If undefined, it creates a new list
  parentId?: string; // If provided, creates a sub-list
  defaultIsFolder?: boolean;
}

const COLORS = [
  // iOS Default & Primaries
  '#0a84ff', '#30d158', '#ff9f0a', '#ff375f', '#bf5af2', '#ffd60a', '#5e5ce6', '#8e8e93',
  // Pastels & Soft Tones
  '#A2D2FF', '#BDE0FE', '#FFAFCC', '#FFC8DD', '#CDB4DB', '#F4A261', '#E9C46A', '#2A9D8F',
  // Darks & Muted
  '#264653', '#1D3557', '#457B9D', '#E63946', '#6D6875', '#B5838D', '#E5989B', '#4A4E69',
];

export function ListConfigModal({ isOpen, onClose, listId, parentId, defaultIsFolder }: ListConfigModalProps) {
  const lists = useAppStore((state) => state.lists);
  const addList = useAppStore((state) => state.addList);
  const updateList = useAppStore((state) => state.updateList);

  const existingList = listId ? lists.find((l) => l.id === listId) : null;

  const [name, setName] = useState('');
  const [color, setColor] = useState(COLORS[0]);
  const [icon, setIcon] = useState('list');
  const [isFocused, setIsFocused] = useState(false);
  const [isFolder, setIsFolder] = useState(defaultIsFolder || false);
  const [showAllColors, setShowAllColors] = useState(false);
  const [showAllIcons, setShowAllIcons] = useState(false);

  useEffect(() => {
    if (isOpen) {
      if (existingList) {
        setName(existingList.name);
        setColor(existingList.color);
        const initialIcon = existingList.icon || (existingList.isFolder ? 'folder' : 'list');
        setIcon(initialIcon);
        setIsFolder(Boolean(existingList.isFolder));
        setShowAllColors(!COLORS.slice(0, 8).includes(existingList.color));
        setShowAllIcons(!LIST_ICON_NAMES.slice(0, 12).includes(initialIcon));
      } else {
        setName('');
        const initialColor = COLORS[Math.floor(Math.random() * 8)];
        setColor(initialColor);
        const initialIcon = defaultIsFolder ? 'folder' : 'list';
        setIcon(initialIcon);
        setIsFolder(Boolean(defaultIsFolder));
        setShowAllColors(false);
        setShowAllIcons(false);
      }
    }
  }, [isOpen, existingList, defaultIsFolder]);

  if (!isOpen) return null;

  const handleSave = () => {
    if (!name.trim()) return;

    if (existingList) {
      updateList(existingList.id, {
        name: name.trim(),
        color,
        icon,
        isFolder,
      });
      window.dispatchEvent(
        new CustomEvent('show-toast', {
          detail: `${isFolder ? 'Carpeta' : 'Lista'} "${name.trim()}" actualizada`,
        })
      );
    } else {
      const newId = name.trim().toLowerCase().replace(/\s+/g, '-') + '-' + Date.now();
      addList({
        id: newId,
        parentId,
        name: name.trim(),
        color,
        icon: isFolder && icon === 'list' ? 'folder' : icon,
        isFinancial: false,
        showCompleted: false,
        isFolder,
      });
      window.dispatchEvent(
        new CustomEvent('show-toast', {
          detail: parentId
            ? `${isFolder ? 'Subcarpeta' : 'Lista anidada'} "${name.trim()}" creada con éxito`
            : `${isFolder ? 'Carpeta' : 'Lista'} "${name.trim()}" creada con éxito`,
        })
      );
    }
    onClose();
  };

  const PreviewIcon = getListIcon(icon, isFolder);

  return createPortal(
    <AnimatePresence>
      <div
        className="prompt-overlay list-config-overlay"
        onClick={onClose}
        style={{ zIndex: 100000, position: 'fixed', inset: 0 }}
      >
        <motion.div
          className="list-config-modal"
          initial={{ opacity: 0, scale: 0.95, y: 30 }}
          animate={{ opacity: 1, scale: 1, y: 0 }}
          exit={{ opacity: 0, scale: 0.95, y: 30 }}
          transition={{ type: 'spring', damping: 28, stiffness: 380 }}
          onClick={(e) => e.stopPropagation()}
          style={{
            background: 'var(--bg-elevated)',
            border: '1px solid var(--border-subtle)',
          }}
        >
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <h3
              style={{
                margin: 0,
                fontSize: '1.25rem',
                fontWeight: 700,
                color: 'var(--text-primary)',
                letterSpacing: '-0.01em',
              }}
            >
              {existingList
                ? existingList.isFolder
                  ? 'Editar Carpeta'
                  : 'Editar Lista'
                : isFolder
                  ? 'Nueva Carpeta'
                  : parentId
                    ? 'Nueva Lista Anidada'
                    : 'Nueva Lista'}
            </h3>
            <button
              type="button"
              onClick={onClose}
              style={{
                width: 32,
                height: 32,
                borderRadius: '50%',
                background: 'var(--bg-hover)',
                border: '1px solid var(--border-subtle)',
                color: 'var(--text-secondary)',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                cursor: 'pointer',
                transition: 'background 0.15s ease',
              }}
              onMouseEnter={(e) => (e.currentTarget.style.background = 'var(--bg-pressed)')}
              onMouseLeave={(e) => (e.currentTarget.style.background = 'var(--bg-hover)')}
              aria-label="Cerrar modal"
            >
              <X size={16} />
            </button>
          </div>

          <div style={{ display: 'flex', flexDirection: 'column', gap: 22 }}>
            {/* Header Preview */}
            <div style={{ display: 'flex', justifyContent: 'center', margin: '4px 0 4px' }}>
              <motion.div
                animate={{
                  backgroundColor: color,
                  boxShadow: `0 12px 32px ${color}55, inset 0 2px 4px rgba(255,255,255,0.4)`,
                }}
                transition={{ duration: 0.2 }}
                style={{
                  width: 76,
                  height: 76,
                  borderRadius: '50%',
                  background: color,
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  boxShadow: `0 12px 32px ${color}55, inset 0 2px 4px rgba(255,255,255,0.4)`,
                }}
              >
                <PreviewIcon size={36} color="white" />
              </motion.div>
            </div>

            {/* Title Input */}
            <div style={{ width: '100%' }}>
              <input
                type="text"
                value={name}
                onChange={(e) => setName(e.target.value)}
                onFocus={() => setIsFocused(true)}
                onBlur={() => setIsFocused(false)}
                placeholder={isFolder ? 'Nombre de la carpeta' : 'Nombre de la lista'}
                autoFocus
                style={{
                  background: isFocused ? 'var(--bg-elevated)' : 'var(--bg-base)',
                  border: isFocused ? `1.5px solid ${color}` : '1px solid var(--border-subtle)',
                  borderRadius: 16,
                  padding: '14px 18px',
                  fontSize: '1.15rem',
                  fontWeight: 600,
                  color: 'var(--text-primary)',
                  textAlign: 'center',
                  width: '100%',
                  outline: 'none',
                  boxShadow: isFocused ? `0 0 0 4px ${color}26` : 'none',
                  transition: 'all 0.2s ease',
                }}
              />
            </div>

            {/* Is Folder Switch */}
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                background: 'var(--bg-base)',
                border: '1px solid var(--border-subtle)',
                borderRadius: 14,
                padding: '12px 16px',
                cursor: 'pointer',
              }}
              onClick={() => {
                const next = !isFolder;
                setIsFolder(next);
                if (next && icon === 'list') setIcon('folder');
                if (!next && (icon === 'folder' || icon === 'folder-open')) setIcon('list');
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
                <Folder size={20} color={isFolder ? color : 'var(--text-secondary)'} />
                <div style={{ display: 'flex', flexDirection: 'column' }}>
                  <span style={{ fontSize: '0.95rem', fontWeight: 600, color: 'var(--text-primary)' }}>
                    Es una carpeta
                  </span>
                  <span style={{ fontSize: '0.75rem', color: 'var(--text-tertiary)' }}>
                    Agrupa listas y subcarpetas sin contener tareas directamente
                  </span>
                </div>
              </div>
              <div
                style={{
                  width: 44,
                  height: 26,
                  borderRadius: 13,
                  background: isFolder ? color : 'var(--border-color)',
                  position: 'relative',
                  transition: 'background-color 0.2s ease',
                  flexShrink: 0,
                }}
              >
                <div
                  style={{
                    width: 22,
                    height: 22,
                    borderRadius: '50%',
                    background: '#ffffff',
                    position: 'absolute',
                    top: 2,
                    left: isFolder ? 20 : 2,
                    transition: 'left 0.2s cubic-bezier(0.34, 1.56, 0.64, 1)',
                    boxShadow: '0 2px 4px rgba(0,0,0,0.2)',
                  }}
                />
              </div>
            </div>

            {/* Colors */}
            <div>
              <span
                style={{
                  display: 'block',
                  marginBottom: 10,
                  fontSize: '0.82rem',
                  fontWeight: 700,
                  color: 'var(--text-secondary)',
                  letterSpacing: '0.04em',
                  textTransform: 'uppercase',
                }}
              >
                Color
              </span>
              <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap', justifyContent: 'center' }}>
                {(showAllColors ? COLORS : COLORS.slice(0, 8)).map((c) => {
                  const isSelected = color === c;
                  return (
                    <button
                      key={c}
                      type="button"
                      onClick={() => setColor(c)}
                      style={{
                        width: 38,
                        height: 38,
                        borderRadius: '50%',
                        background: c,
                        border: isSelected ? '2px solid white' : '2px solid transparent',
                        outline: isSelected ? `2px solid ${c}` : 'none',
                        outlineOffset: 2,
                        cursor: 'pointer',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        boxShadow: isSelected ? `0 4px 12px ${c}66` : '0 2px 6px rgba(0,0,0,0.12)',
                        transition: 'all 0.15s ease',
                        transform: isSelected ? 'scale(1.08)' : 'scale(1)',
                      }}
                    >
                      {isSelected && (
                        <Check
                          size={18}
                          color="white"
                          strokeWidth={3}
                          style={{ filter: 'drop-shadow(0 1px 2px rgba(0,0,0,0.3))' }}
                        />
                      )}
                    </button>
                  );
                })}
              </div>
              <div style={{ display: 'flex', justifyContent: 'center', marginTop: 10 }}>
                <button
                  type="button"
                  onClick={() => setShowAllColors(!showAllColors)}
                  style={{
                    background: 'transparent',
                    border: '1px solid var(--border-subtle)',
                    color: 'var(--accent-primary)',
                    fontSize: '0.8rem',
                    fontWeight: 600,
                    cursor: 'pointer',
                    padding: '6px 14px',
                    borderRadius: '16px',
                    transition: 'all 0.15s ease',
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: '6px',
                  }}
                  onMouseEnter={(e) => {
                    e.currentTarget.style.background = 'var(--accent-glow)';
                  }}
                  onMouseLeave={(e) => {
                    e.currentTarget.style.background = 'transparent';
                  }}
                >
                  {showAllColors ? 'Ver menos' : `Ver más (${COLORS.length - 8} más)`}
                </button>
              </div>
            </div>

            {/* Icons */}
            <div>
              <span
                style={{
                  display: 'block',
                  marginBottom: 10,
                  fontSize: '0.82rem',
                  fontWeight: 700,
                  color: 'var(--text-secondary)',
                  letterSpacing: '0.04em',
                  textTransform: 'uppercase',
                }}
              >
                Icono
              </span>
              <div
                style={{
                  background: 'var(--bg-base)',
                  border: '1px solid var(--border-subtle)',
                  borderRadius: 20,
                  padding: 16,
                  display: 'grid',
                  gridTemplateColumns: 'repeat(auto-fill, minmax(44px, 1fr))',
                  gap: 10,
                  maxHeight: showAllIcons ? 220 : 'auto',
                  overflowY: showAllIcons ? 'auto' : 'visible',
                  scrollbarWidth: 'thin',
                  transition: 'max-height 0.25s ease',
                }}
              >
                {(showAllIcons ? LIST_ICON_NAMES : LIST_ICON_NAMES.slice(0, 12)).map((k) => {
                  const IconComp = LIST_ICON_MAP[k];
                  const isActive = icon === k;
                  return (
                    <button
                      key={k}
                      type="button"
                      onClick={() => setIcon(k)}
                      style={{
                        width: 44,
                        height: 44,
                        borderRadius: '50%',
                        background: isActive ? color : 'var(--bg-elevated)',
                        border: isActive ? '1px solid transparent' : '1px solid var(--border-subtle)',
                        cursor: 'pointer',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        boxShadow: isActive ? `0 4px 12px ${color}50` : 'none',
                        transition: 'all 0.15s ease',
                        transform: isActive ? 'scale(1.05)' : 'scale(1)',
                      }}
                      onMouseEnter={(e) => {
                        if (!isActive) e.currentTarget.style.background = 'var(--bg-hover)';
                      }}
                      onMouseLeave={(e) => {
                        if (!isActive) e.currentTarget.style.background = 'var(--bg-elevated)';
                      }}
                    >
                      <IconComp size={22} color={isActive ? 'white' : 'var(--text-secondary)'} />
                    </button>
                  );
                })}
              </div>
              <div style={{ display: 'flex', justifyContent: 'center', marginTop: 10 }}>
                <button
                  type="button"
                  onClick={() => setShowAllIcons(!showAllIcons)}
                  style={{
                    background: 'transparent',
                    border: '1px solid var(--border-subtle)',
                    color: 'var(--accent-primary)',
                    fontSize: '0.8rem',
                    fontWeight: 600,
                    cursor: 'pointer',
                    padding: '6px 14px',
                    borderRadius: '16px',
                    transition: 'all 0.15s ease',
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: '6px',
                  }}
                  onMouseEnter={(e) => {
                    e.currentTarget.style.background = 'var(--accent-glow)';
                  }}
                  onMouseLeave={(e) => {
                    e.currentTarget.style.background = 'transparent';
                  }}
                >
                  {showAllIcons ? 'Ver menos' : `Ver más (${LIST_ICON_NAMES.length - 12} más)`}
                </button>
              </div>
            </div>
          </div>

          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 12, marginTop: 'auto', paddingTop: 8 }}>
            <button
              type="button"
              onClick={onClose}
              style={{
                padding: '12px 20px',
                background: 'var(--bg-hover)',
                border: '1px solid var(--border-subtle)',
                borderRadius: 14,
                color: 'var(--text-primary)',
                fontWeight: 600,
                fontSize: '0.95rem',
                cursor: 'pointer',
                transition: 'all 0.15s ease',
                margin: 0,
              }}
              onMouseEnter={(e) => (e.currentTarget.style.background = 'var(--bg-pressed)')}
              onMouseLeave={(e) => (e.currentTarget.style.background = 'var(--bg-hover)')}
            >
              Cancelar
            </button>
            <button
              type="button"
              onClick={handleSave}
              disabled={!name.trim()}
              style={{
                padding: '12px 28px',
                background: name.trim() ? color : 'var(--bg-hover)',
                border: 'none',
                borderRadius: 14,
                color: name.trim() ? 'white' : 'var(--text-tertiary)',
                fontWeight: 650,
                fontSize: '0.95rem',
                cursor: !name.trim() ? 'not-allowed' : 'pointer',
                opacity: !name.trim() ? 0.55 : 1,
                boxShadow: name.trim() ? `0 4px 16px ${color}50` : 'none',
                transition: 'all 0.2s ease',
                margin: 0,
              }}
            >
              {existingList ? 'Guardar' : 'Crear'}
            </button>
          </div>
        </motion.div>
      </div>
    </AnimatePresence>,
    document.body
  );
}
