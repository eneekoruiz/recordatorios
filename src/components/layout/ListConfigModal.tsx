import { useState, type CSSProperties } from 'react';
import { AnimatePresence } from 'framer-motion';
import { BookOpen, Calendar, CheckSquare, CreditCard, Dumbbell, Film, Folder, ShoppingCart, Sparkles, Target } from 'lucide-react';
import { LIST_AVAILABLE_COLORS as COLORS, isReservedFrequencyColor } from '../../constants/colors';
import { LIST_ICON_MAP as ICONS, getListIcon, getSuggestedListIconAndColor } from '../../constants/icons';
import { createListFromTemplate } from '../../data/listTemplates';
import type { CustomList, ListType, SmartFilter } from '../../models/Task';
import { HapticService } from '../../services/HapticService';
import { useAppStore } from '../../store/useAppStore';
import { ensureCaducidadesSections, getListType, LIST_TYPE_CONFIG } from '../../utils/specialLists';
import { showUndoToast } from '../../utils/undoToast';
import { ListOptions } from '../lists/ListOptions';
import { SmartFilterEditor } from '../lists/SmartFilterEditor';
import { TemplateGrid } from '../lists/TemplateGrid';
import { AppearanceFields, COLOR_PREVIEW, NameHero } from '../ui/AppearanceFields';
import { AppleSegmentedControl } from '../ui/AppleSegmentedControl';
import { notify } from '../ui/confirmDialog';
import { FormGroup, SwitchRow } from '../ui/FormRows';
import { FormSheet } from '../ui/FormSheet';

interface ListConfigModalProps {
  isOpen: boolean;
  onClose: () => void;
  listId?: string; // If undefined, it creates a new list
  parentId?: string; // If provided, creates a sub-list
  defaultIsFolder?: boolean;
  /** Se llama con la lista recién creada, para abrirla. */
  onCreated?: (listId: string) => void;
}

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

/** Crear una lista o cambiarla: qué es, cómo se ve y las opciones de su tipo. */
export function ListConfigModal({ isOpen, ...props }: ListConfigModalProps) {
  return <AnimatePresence>{isOpen && <ListForm key={props.listId ?? (props.defaultIsFolder ? 'folder' : 'new')} {...props} />}</AnimatePresence>;
}

function ListForm({ onClose, listId, parentId, defaultIsFolder, onCreated }: Omit<ListConfigModalProps, 'isOpen'>) {
  const lists = useAppStore((state) => state.lists);
  const existing = listId ? lists.find((l) => l.id === listId) : undefined;

  const [mode, setMode] = useState<Mode>(existing?.smartFilter ? 'smart' : 'list');
  const [name, setName] = useState(existing?.name ?? '');
  // Cada lista nueva estrena el siguiente color de los que se ven.
  const [color, setColor] = useState<string>(existing ? (existing.color && !isReservedFrequencyColor(existing.color) ? existing.color : COLORS[0]) : COLORS[lists.length % COLOR_PREVIEW]);
  const [icon, setIcon] = useState(existing?.icon || (existing?.isFolder || defaultIsFolder ? 'folder' : 'list'));
  const [isFolder, setIsFolder] = useState(existing ? Boolean(existing.isFolder) : Boolean(defaultIsFolder));
  const [listType, setListType] = useState<ListType>(existing ? getListType(existing, existing.id) : 'simple');
  const [options, setOptions] = useState<Partial<CustomList>>(() => pickOptions(existing));
  const [filter, setFilter] = useState<SmartFilter>(existing?.smartFilter ?? {});
  const smart = mode === 'smart';

  const rename = (value: string) => {
    setName(value);
    if (existing || isFolder || smart) return;
    const suggested = getSuggestedListIconAndColor(value);
    if (suggested) { setIcon(suggested.icon); setColor(suggested.color); }
    const guessed = guessType(value);
    if (guessed) setListType(guessed);
  };

  const chooseMode = (next: Mode) => {
    setMode(next);
    if (next === 'smart' && icon === 'list') setIcon('zap');
    if (next === 'list' && icon === 'zap') setIcon('list');
  };

  const canSave = Boolean(name.trim()) && (!smart || Object.values(filter).some(Boolean));
  const save = () => {
    if (!canSave) return;
    const { updateList, addList, listSections, addListSection } = useAppStore.getState();
    const cleanName = name.trim();
    const plain = !isFolder && !smart;
    const type = plain ? listType : undefined;
    const data: Omit<CustomList, 'id'> = {
      name: cleanName,
      color,
      icon: isFolder && icon === 'list' ? 'folder' : icon,
      isFolder: smart ? false : isFolder,
      listType: type,
      specialType: type === 'caducidades' || type === 'que_he_hecho' ? type : undefined,
      smartFilter: smart ? filter : undefined,
      ...(plain ? { ...options, breakSeconds: options.guidedBreaks ? options.breakSeconds : undefined } : {}),
    };
    const kind = isFolder ? 'Carpeta' : 'Lista';
    const id = existing?.id ?? `${cleanName.toLowerCase().replace(/\s+/g, '-')}-${Date.now()}`;
    if (existing) updateList(id, data);
    else {
      addList({ id, parentId, showCompleted: false, ...data });
      if (!isFolder) onCreated?.(id);
    }
    notify(`${kind} «${cleanName}» ${existing ? 'actualizada' : 'creada'}`);
    if (type === 'caducidades') ensureCaducidadesSections(id, listSections, addListSection);
    onClose();
  };

  const title = existing
    ? (existing.isFolder ? 'Editar carpeta' : 'Editar lista')
    : isFolder ? 'Nueva carpeta' : parentId ? 'Nueva lista anidada' : 'Nueva lista';

  return (
    <FormSheet title={title} onClose={onClose} onConfirm={mode === 'templates' ? undefined : save} confirmLabel={existing ? 'Guardar' : 'Crear'} confirmDisabled={!canSave} tint={color}>
      {!existing && !isFolder && !parentId && (
        <AppleSegmentedControl<Mode>
          fullWidth ariaLabel="Qué quieres crear" value={mode} onChange={chooseMode}
          options={[{ value: 'list', label: 'Lista' }, { value: 'smart', label: 'Inteligente' }, { value: 'templates', label: 'Plantillas' }]}
        />
      )}

      {mode === 'templates' ? (
        <TemplateGrid
          owned={lists.filter((l) => !l.deleted_at).map((l) => l.id)}
          onPick={(template) => {
            const id = createListFromTemplate(template);
            onClose();
            onCreated?.(id);
            showUndoToast(`Lista «${template.name}» creada`, () => { useAppStore.getState().removeList(id); });
          }}
        />
      ) : (
        <>
          <NameHero icon={getListIcon(icon)} color={color} value={name} onChange={rename} onEnter={save} label={isFolder ? 'Nombre de la carpeta' : 'Nombre de la lista'} />
          {smart && <SmartFilterEditor filter={filter} onChange={setFilter} />}
          {!isFolder && !smart && (
            <>
              <FormGroup title="Para qué es" className="is-padded" note={TYPE_HINT[listType]}>
                <div className="type-grid" role="radiogroup" aria-label="Tipo de lista">
                  {TYPE_KEYS.map((key) => {
                    const Icon = TYPE_ICON[key];
                    return (
                      <button
                        key={key} type="button" role="radio" aria-checked={listType === key} data-testid={TYPE_TEST_ID[key] ?? `template-${key}-btn`}
                        className="type-tile" style={{ ['--tile' as string]: LIST_TYPE_CONFIG[key].color } as CSSProperties}
                        onClick={() => {
                          HapticService.selection();
                          setListType(key);
                          if (existing) return;
                          setIcon(TYPE_LIST_ICON[key]);
                          if (key === 'shopping') setOptions((o) => ({ ...o, groupBy: 'aisles', isFinancial: true }));
                        }}
                      >
                        <Icon size={22} strokeWidth={2} aria-hidden="true" />
                        <span>{LIST_TYPE_CONFIG[key].badgeLabel}</span>
                      </button>
                    );
                  })}
                </div>
              </FormGroup>
              <ListOptions type={listType} draft={options} onChange={(patch) => setOptions((o) => ({ ...o, ...patch }))} />
            </>
          )}
          <AppearanceFields colors={COLORS} color={color} onColor={setColor} icons={ICONS} icon={icon} onIcon={setIcon} />
          {!smart && (
            <FormGroup>
              <SwitchRow
                title="Es una carpeta" sub="Agrupa listas en lugar de recordatorios" icon={<Folder size={20} />} checked={isFolder}
                onChange={(next) => {
                  setIsFolder(next);
                  if (next && icon === 'list') setIcon('folder');
                  if (!next && (icon === 'folder' || icon === 'folder-open')) setIcon('list');
                }}
              />
            </FormGroup>
          )}
        </>
      )}
    </FormSheet>
  );
}
