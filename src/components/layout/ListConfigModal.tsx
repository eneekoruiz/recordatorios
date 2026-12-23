import { useRef, useState } from 'react';
import type React from 'react';
import { createPortal } from 'react-dom';
import { motion, AnimatePresence } from 'framer-motion';
import {
  BookOpen, Calendar, Check, CheckSquare, CreditCard, Dumbbell, Film, Folder, ShoppingCart, Sparkles, Target,
} from 'lucide-react';
import { useAppStore } from '../../store/useAppStore';
import { LIST_AVAILABLE_COLORS, isReservedFrequencyColor } from '../../constants/colors';
import { LIST_ICON_MAP as ICONS, getListIcon, getSuggestedListIconAndColor } from '../../constants/icons';
import { ensureCaducidadesSections, getListType, LIST_TYPE_CONFIG } from '../../utils/specialLists';
import type { CustomList, ListType, SmartFilter } from '../../models/Task';
import { createListFromTemplate } from '../../data/listTemplates';
import { useModalFocus } from '../../hooks/useModalFocus';
import { focusOnMount } from '../../utils/focusOnMount';
import { showUndoToast } from '../../utils/undoToast';
import { AppleSegmentedControl } from '../ui/AppleSegmentedControl';
import { SheetNavBar } from '../ui/SheetNavBar';
import { SwitchRow } from '../ui/FormRows';
import { ListOptions } from '../lists/ListOptions';
import { SmartFilterEditor } from '../lists/SmartFilterEditor';
import { TemplateGrid } from '../lists/TemplateGrid';

interface ListConfigModalProps {
  isOpen: boolean;
  onClose: () => void;
  listId?: string; // If undefined, it creates a new list
  parentId?: string; // If provided, creates a sub-list
  defaultIsFolder?: boolean;
  /** Se llama con la lista recién creada, para abrirla. */
  onCreated?: (listId: string) => void;
}

const COLORS = LIST_AVAILABLE_COLORS;
// Una fila completa de muestras (7 columnas) antes de «Ver más»: sin muestras huérfanas.
const COLOR_PREVIEW_COUNT = 7;
const ICON_PREVIEW_COUNT = 12;

type Mode = 'list' | 'smart' | 'templates';

const TYPE_KEYS = ['simple', 'shopping', 'routines', 'gym', 'events', 'goals', 'library', 'caducidades', 'que_he_hecho'] as const;
const TYPE_ICON = {
  simple: CheckSquare, shopping: ShoppingCart, routines: Sparkles, gym: Dumbbell, events: Calendar,
  goals: Target, library: Film, caducidades: CreditCard, que_he_hecho: BookOpen,
} satisfies Record<ListType, unknown>;
const TYPE_TEST_ID: Partial<Record<ListType, string>> = { que_he_hecho: 'template-quehehecho-btn' };
/** Icono con el que nace cada tipo (claves de LIST_ICON_MAP). */
const TYPE_LIST_ICON: Record<ListType, string> = {
  simple: 'list', shopping: 'cart', routines: 'sparkles', gym: 'dumbbell', events: 'gift',
  goals: 'star', library: 'video', caducidades: 'card', que_he_hecho: 'book',
};
// Una frase por tipo: lo justo para elegir sin leer un párrafo.
const TYPE_HINT: Record<ListType, string> = {
  simple: 'Para apuntar cosas, sin duraciones ni frecuencias.',
  shopping: 'Los productos se ordenan por pasillos y llevan la cuenta de lo gastado.',
  routines: 'Limpieza y hogar: cada tarea vuelve cuando le toca y sabes cuánto lleva.',
  gym: 'Ejercicios por días, con series, pesos y descansos.',
  events: 'Cumpleaños, citas y fechas señaladas, con cuenta atrás.',
  goals: 'Objetivos del año, con notas de cómo van y balance al final.',
  library: 'Series, películas y libros: lo pendiente, lo que tienes a medias y lo visto.',
  caducidades: 'Carnés, seguros, tarjetas y suscripciones, con aviso antes de que venzan.',
  que_he_hecho: 'Un diario de planes y recuerdos, y con quién los compartiste.',
};

/** El nombre suele decir de qué es la lista. */
function guessType(name: string): ListType | null {
  if (/compra|super\b|supermercado|mercado/i.test(name)) return 'shopping';
  if (/gimnasio|\bgym\b|entren/i.test(name)) return 'gym';
  if (/caduca|suscrip|vencimiento/i.test(name)) return 'caducidades';
  if (/qu[eé]\s*he\s*hecho|bitacora|vivencia/i.test(name)) return 'que_he_hecho';
  if (/serie|pel[ií]cula|libro|lectura|podcast/i.test(name)) return 'library';
  if (/evento|cita|cumple|aniversario|boda|fiesta|reunion/i.test(name)) return 'events';
  if (/prop[oó]sito|meta|objetivo|resoluci[oó]n|sue[nñ]o|deseo/i.test(name)) return 'goals';
  if (/limpieza|quehacer|rutina|care|cuidado|mantenimiento/i.test(name)) return 'routines';
  return null;
}

/** Lo editable de una lista, aparte de nombre, color, icono y tipo. */
const pickOptions = (list?: CustomList | null): Partial<CustomList> => ({
  autoEstimateDuration: list?.autoEstimateDuration ?? true,
  guidedBreaks: list?.guidedBreaks ?? false,
  breakSeconds: list?.breakSeconds ?? 300,
  isFinancial: list?.isFinancial ?? false,
  layout: list?.layout ?? 'list',
  groupBy: list?.groupBy ?? 'sections',
  monthlyBudget: list?.monthlyBudget,
  defaultAlertDays: list?.defaultAlertDays,
  defaultToday: list?.defaultToday ?? false,
  defaultRestSeconds: list?.defaultRestSeconds,
  weeklyGoalDays: list?.weeklyGoalDays,
});

export function ListConfigModal({ isOpen, onClose, listId, parentId, defaultIsFolder, onCreated }: ListConfigModalProps) {
  const sheetRef = useRef<HTMLDivElement>(null);
  useModalFocus(sheetRef, isOpen, onClose);
  const lists = useAppStore(state => state.lists);
  const addList = useAppStore(state => state.addList);
  const updateList = useAppStore(state => state.updateList);
  const removeList = useAppStore(state => state.removeList);
  const addListSection = useAppStore(state => state.addListSection);
  const listSections = useAppStore(state => state.listSections);

  const existingList = listId ? lists.find(l => l.id === listId) : null;

  const [mode, setMode] = useState<Mode>('list');
  const [name, setName] = useState('');
  const [color, setColor] = useState<string>(COLORS[0]);
  const [icon, setIcon] = useState('list');
  const [isFolder, setIsFolder] = useState(defaultIsFolder || false);
  const [listType, setListType] = useState<ListType>('simple');
  const [options, setOptions] = useState<Partial<CustomList>>(pickOptions());
  const [filter, setFilter] = useState<SmartFilter>({});
  const [showAllColors, setShowAllColors] = useState(false);
  const [showAllIcons, setShowAllIcons] = useState(false);

  // El formulario se rellena al abrirse (o al cambiar de lista), durante el render.
  // Antes era un efecto que dependía del objeto de la lista y reiniciaba lo escrito
  // si llegaba una sincronización con el modal abierto.
  const formKey = isOpen ? `${listId || ''}|${defaultIsFolder ? 'folder' : 'list'}` : null;
  const [loadedFormKey, setLoadedFormKey] = useState<string | null>(null);
  if (formKey !== loadedFormKey) {
    setLoadedFormKey(formKey);
    if (formKey !== null) {
      const initialColor = existingList
        ? (isReservedFrequencyColor(existingList.color) ? COLORS[0] : existingList.color || COLORS[0])
        // Cada lista nueva estrena el siguiente color de la paleta visible.
        : COLORS[lists.length % COLOR_PREVIEW_COUNT];
      const initialIcon = existingList?.icon || (existingList?.isFolder || defaultIsFolder ? 'folder' : 'list');
      setMode(existingList?.smartFilter ? 'smart' : 'list');
      setName(existingList?.name ?? '');
      setColor(initialColor);
      setIcon(initialIcon);
      setIsFolder(existingList ? Boolean(existingList.isFolder) : Boolean(defaultIsFolder));
      setListType(existingList ? getListType(existingList, existingList.id) : 'simple');
      setOptions(pickOptions(existingList));
      setFilter(existingList?.smartFilter ?? {});
      setShowAllColors(!COLORS.slice(0, COLOR_PREVIEW_COUNT).some((c) => c.toLowerCase() === initialColor.toLowerCase()));
      setShowAllIcons(!Object.keys(ICONS).slice(0, ICON_PREVIEW_COUNT).includes(initialIcon));
    }
  }

  if (!isOpen) return null;

  const isSmart = mode === 'smart';

  const handleNameChange = (val: string) => {
    setName(val);
    if (existingList || isFolder || isSmart) return;
    const suggested = getSuggestedListIconAndColor(val);
    if (suggested) {
      setIcon(suggested.icon);
      setColor(suggested.color);
    }
    const guessed = guessType(val);
    if (guessed) setListType(guessed);
  };

  const chooseMode = (next: Mode) => {
    setMode(next);
    if (next === 'smart' && icon === 'list') setIcon('zap');
    if (next === 'list' && icon === 'zap') setIcon('list');
  };

  const canSave = Boolean(name.trim()) && (!isSmart || Object.values(filter).some(Boolean));

  const handleSave = () => {
    if (!canSave) return;
    const cleanName = name.trim();
    const isPlain = !isFolder && !isSmart;
    const type = isPlain ? listType : undefined;
    const data: Omit<CustomList, 'id'> = {
      name: cleanName,
      color,
      icon: isFolder && icon === 'list' ? 'folder' : icon,
      isFolder: isSmart ? false : isFolder,
      listType: type,
      specialType: type === 'caducidades' || type === 'que_he_hecho' ? type : undefined,
      smartFilter: isSmart ? filter : undefined,
      ...(isPlain ? { ...options, breakSeconds: options.guidedBreaks ? options.breakSeconds : undefined } : {}),
    };
    const kind = isFolder ? 'Carpeta' : 'Lista';
    let id = existingList?.id;
    if (id) {
      updateList(id, data);
      window.dispatchEvent(new CustomEvent('show-toast', { detail: `${kind} «${cleanName}» actualizada` }));
    } else {
      id = `${cleanName.toLowerCase().replace(/\s+/g, '-')}-${Date.now()}`;
      addList({ id, parentId, showCompleted: false, ...data });
      window.dispatchEvent(new CustomEvent('show-toast', { detail: `${kind} «${cleanName}» creada` }));
      if (!isFolder) onCreated?.(id);
    }
    if (type === 'caducidades') ensureCaducidadesSections(id, listSections, addListSection);
    onClose();
  };

  const title = existingList
    ? (existingList.isFolder ? 'Editar carpeta' : 'Editar lista')
    : (isFolder ? 'Nueva carpeta' : (parentId ? 'Nueva lista anidada' : 'Nueva lista'));
  const HeroIcon = getListIcon(icon);
  const visibleIcons = showAllIcons ? Object.keys(ICONS) : Object.keys(ICONS).slice(0, ICON_PREVIEW_COUNT);

  return createPortal(
    <AnimatePresence>
      <div className="prompt-overlay list-config-overlay" onClick={onClose} style={{ zIndex: 100000, position: 'fixed', inset: 0 }}>
        <motion.div
          className="list-config-modal form-sheet"
          role="dialog"
          aria-modal="true"
          aria-label={title}
          initial={{ opacity: 0, scale: 0.96, y: 24 }}
          animate={{ opacity: 1, scale: 1, y: 0 }}
          exit={{ opacity: 0, scale: 0.96, y: 24 }}
          transition={{ type: 'spring', damping: 30, stiffness: 400 }}
          onClick={e => e.stopPropagation()}
          onKeyDown={e => { if (e.key === 'Escape') onClose(); }}
          style={{ ['--hero-color' as string]: color } as React.CSSProperties} ref={sheetRef}
        >
          <SheetNavBar
            title={title}
            onCancel={onClose}
            onConfirm={mode === 'templates' ? undefined : handleSave}
            confirmLabel={existingList ? 'Guardar' : 'Crear'}
            confirmDisabled={!canSave}
          />

          <div className="form-sheet-body">
            {!existingList && !isFolder && !parentId && (
              <AppleSegmentedControl<Mode>
                fullWidth ariaLabel="Qué quieres crear" value={mode} onChange={chooseMode}
                options={[{ value: 'list', label: 'Lista' }, { value: 'smart', label: 'Inteligente' }, { value: 'templates', label: 'Plantillas' }]}
              />
            )}

            {mode === 'templates' ? (
              <TemplateGrid
                owned={lists.filter(l => !l.deleted_at).map(l => l.id)}
                onPick={(template) => {
                  const id = createListFromTemplate(template);
                  onClose();
                  onCreated?.(id);
                  showUndoToast(`Lista «${template.name}» creada`, () => { removeList(id); });
                }}
              />
            ) : (<>
            {/* Icono + nombre */}
            <div className="form-group form-hero">
              <div className="form-hero-icon" style={{ background: color, ['--hero-color' as string]: `${color}88` } as React.CSSProperties}>
                <HeroIcon size={34} color="white" />
              </div>
              <input
                type="text"
                className="form-name-input"
                value={name}
                onChange={e => handleNameChange(e.target.value)}
                onKeyDown={e => {
                  if (e.key === 'Enter' && canSave && !e.nativeEvent.isComposing) {
                    e.preventDefault();
                    e.stopPropagation();
                    handleSave();
                  }
                }}
                placeholder={isFolder ? 'Nombre de la carpeta' : 'Nombre de la lista'}
                aria-label={isFolder ? 'Nombre de la carpeta' : 'Nombre de la lista'}
                ref={focusOnMount}
              />
            </div>

            {isSmart && <SmartFilterEditor filter={filter} onChange={setFilter} />}

            {/* Tipo de lista */}
            {!isFolder && !isSmart && (
              <div>
                <p className="form-group-label">Tipo</p>
                <div className="form-group is-padded">
                  <div className="type-grid" role="radiogroup" aria-label="Tipo de lista">
                    {TYPE_KEYS.map(typeKey => {
                      const item = LIST_TYPE_CONFIG[typeKey];
                      const isSelected = listType === typeKey;
                      const TypeIcon = TYPE_ICON[typeKey];
                      return (
                        <button
                          key={typeKey}
                          type="button"
                          role="radio"
                          aria-checked={isSelected}
                          data-testid={TYPE_TEST_ID[typeKey] ?? `template-${typeKey}-btn`}
                          className={`type-tile${isSelected ? ' is-selected' : ''}`}
                          style={{ ['--tile-color' as string]: item.color } as React.CSSProperties}
                          onClick={() => {
                            setListType(typeKey);
                            if (typeKey === 'shopping' && !existingList) setOptions(o => ({ ...o, groupBy: 'aisles', isFinancial: true }));
                            if (!existingList) setIcon(TYPE_LIST_ICON[typeKey]);
                          }}
                        >
                          <TypeIcon size={19} strokeWidth={2.2} />
                          <span>{item.badgeLabel}</span>
                        </button>
                      );
                    })}
                  </div>
                </div>
                <p className="form-group-footer">{TYPE_HINT[listType]}</p>
              </div>
            )}

            {!isFolder && !isSmart && (
              <ListOptions type={listType} draft={options} onChange={(patch) => setOptions(o => ({ ...o, ...patch }))} />
            )}

            {/* Color */}
            <div>
              <p className="form-group-label">Color</p>
              <div className="form-group is-padded">
                <div className="swatch-grid color-grid">
                  {(showAllColors ? COLORS : COLORS.slice(0, COLOR_PREVIEW_COUNT)).map(c => {
                    const isSelected = color === c;
                    return (
                      <button
                        key={c}
                        type="button"
                        className={`swatch${isSelected ? ' is-selected' : ''}`}
                        style={{ background: c, ['--swatch' as string]: c } as React.CSSProperties}
                        onClick={() => setColor(c)}
                        aria-label={`Color ${c}`}
                        aria-pressed={isSelected}
                      >
                        {isSelected && <Check size={16} color="white" strokeWidth={3} />}
                      </button>
                    );
                  })}
                </div>
                <button type="button" className="form-more-btn" onClick={() => setShowAllColors(!showAllColors)}>
                  {showAllColors ? 'Menos colores' : 'Más colores'}
                </button>
              </div>
              </div>

            {/* Icono */}
            <div>
              <p className="form-group-label">Icono</p>
              <div className="form-group is-padded">
                <div className="swatch-grid" style={{ gridTemplateColumns: 'repeat(auto-fill, minmax(42px, 1fr))' }}>
                  {visibleIcons.map(k => {
                    const IconComp = ICONS[k];
                    const isActive = icon === k;
                    return (
                      <button
                        key={k}
                        type="button"
                        className={`icon-choice${isActive ? ' is-selected' : ''}`}
                        onClick={() => setIcon(k)}
                        aria-label={`Icono ${k}`}
                        aria-pressed={isActive}
                      >
                        <IconComp size={20} />
                      </button>
                    );
                  })}
                </div>
                <button type="button" className="form-more-btn" onClick={() => setShowAllIcons(!showAllIcons)}>
                  {showAllIcons ? 'Menos iconos' : 'Más iconos'}
                </button>
              </div>
              </div>

            {!isSmart && (
              <div className="form-group">
                <SwitchRow
                  title="Es una carpeta" sub="Agrupa listas en lugar de recordatorios" icon={<Folder size={16} />}
                  checked={isFolder}
                  onChange={(next) => {
                    setIsFolder(next);
                    if (next && icon === 'list') setIcon('folder');
                    if (!next && (icon === 'folder' || icon === 'folder-open')) setIcon('list');
                  }}
                />
              </div>
            )}
            </>)}
          </div>
        </motion.div>
      </div>
    </AnimatePresence>,
    document.body
  );
}
