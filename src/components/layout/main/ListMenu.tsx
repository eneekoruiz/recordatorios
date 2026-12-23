import type { ReactNode } from 'react';
import { Calendar, Check, Columns3, Copy, Dumbbell, FolderPlus, Layers, Play, Printer, RotateCcw, Settings, Share2, ShoppingBasket, SkipForward, Sparkles } from 'lucide-react';
import type { CustomList, TaskSortMode } from '../../../models/Task';
import { HapticService } from '../../../services/HapticService';
import { getListType, isShoppingList, LIST_TYPE_CONFIG } from '../../../utils/specialLists';

export interface ListMenuProps {
  currentView: string;
  currentList?: CustomList;
  isListView: boolean;
  isGym: boolean;
  accentColor: string;
  resolvedShowCompleted: boolean;
  toggleShowCompleted: () => void;
  resolvedShowRest?: boolean;
  toggleShowRest?: () => void;
  completedCount?: number;
  sortBy: TaskSortMode;
  setSortBy: (mode: TaskSortMode) => void;
  canUseRoutineOrder: boolean;
  updateList: (id: string, updates: Partial<CustomList>) => void;
  setIsListConfigOpen: (open: boolean) => void;
  onAddSection: () => void;
  onDuplicateList?: () => void;
  /** Solo si «Empezar» no está ya en la barra. */
  onStartSequence?: () => void;
  onOpenGymRoutineModal?: () => void;
  cycleViewLayout?: 'sections' | 'mixed';
  onToggleCycleViewLayout?: (layout: 'sections' | 'mixed') => void;
  onToggleSkipView?: () => void;
  allViewSkipped?: boolean;
  viewSkipLabel?: string;
  onExportIcs?: () => void;
  onExportPdf?: () => void;
  onOpenIntegrations?: () => void;
  close: () => void;
}

interface MenuItem {
  key: string;
  label: string;
  hint?: string;
  icon?: ReactNode;
  /** Con valor, es una opción que se marca o se desmarca. */
  checked?: boolean;
  aside?: ReactNode;
  run: () => void;
}
interface MenuGroup { title?: string; items: (MenuItem | false | undefined)[] }

const SORTS: { mode: TaskSortMode; label: string; hint?: string }[] = [
  { mode: 'routine', label: 'Orden de limpieza', hint: 'Ventilar primero, suelos y basura al final' },
  { mode: 'manual', label: 'Mi orden' },
  { mode: 'dueDate', label: 'Fecha de vencimiento' },
  { mode: 'priority', label: 'Prioridad' },
  { mode: 'title', label: 'Título (A-Z)' },
  { mode: 'createdAt', label: 'Fecha de creación' },
];

/** Contenido del menú «···»: el mismo en la hoja del móvil y en el desplegable del ordenador. */
export function ListMenu(props: ListMenuProps) {
  const { currentList, isListView, isGym, updateList, close } = props;
  const list = isListView ? currentList : undefined;
  const type = currentList ? getListType(currentList, props.currentView) : 'simple';
  const isShopping = isShoppingList(props.currentView, currentList);
  const canUseColumns = Boolean(list) && (type === 'simple' || type === 'library' || type === 'goals');

  const groups: MenuGroup[] = [
    {
      items: [
        isListView && { key: 'section', label: 'Nueva sección', icon: <FolderPlus size={17} />, run: props.onAddSection },
        Boolean(props.onStartSequence) && { key: 'start', label: 'Empezar lista', icon: <Play size={16} fill="currentColor" style={{ color: props.accentColor }} />, run: props.onStartSequence! },
        isGym && Boolean(props.onOpenGymRoutineModal) && { key: 'routine', label: 'Cambiar de rutina', icon: <Dumbbell size={17} />, run: props.onOpenGymRoutineModal! },
      ],
    },
    {
      items: [
        {
          key: 'completed', label: 'Mostrar completados', checked: props.resolvedShowCompleted, run: props.toggleShowCompleted,
          aside: props.completedCount ? <span className="list-menu-count">{props.completedCount}</span> : undefined,
        },
        isGym && Boolean(props.toggleShowRest) && { key: 'rest', label: 'Mostrar descansos', checked: props.resolvedShowRest, run: props.toggleShowRest! },
        Boolean(list) && isShopping && {
          key: 'aisles', label: 'Ordenar por pasillos', icon: <ShoppingBasket size={17} />, checked: list?.groupBy === 'aisles',
          run: () => updateList(list!.id, { groupBy: list!.groupBy === 'aisles' ? 'sections' : 'aisles' }),
        },
        canUseColumns && {
          key: 'columns', label: 'Ver en columnas', icon: <Columns3 size={17} />, checked: list?.layout === 'columns',
          run: () => updateList(list!.id, { layout: list!.layout === 'columns' ? 'list' : 'columns' }),
        },
      ],
    },
    {
      title: 'Organización',
      items: props.onToggleCycleViewLayout ? [
        { key: 'sections', label: 'Por secciones', icon: <Layers size={17} />, checked: props.cycleViewLayout === 'sections', run: () => props.onToggleCycleViewLayout!('sections') },
        { key: 'mixed', label: 'Todas seguidas', icon: <Sparkles size={17} />, checked: props.cycleViewLayout === 'mixed', run: () => props.onToggleCycleViewLayout!('mixed') },
      ] : [],
    },
    {
      title: 'Ordenar por',
      items: SORTS.filter((s) => s.mode !== 'routine' || props.canUseRoutineOrder).map((s) => ({
        key: s.mode, label: s.label, hint: s.hint, checked: props.sortBy === s.mode, run: () => props.setSortBy(s.mode),
      })),
    },
    {
      items: [
        Boolean(props.onToggleSkipView) && {
          key: 'skip', run: props.onToggleSkipView!,
          label: props.allViewSkipped ? `Deshacer omisión de ${props.viewSkipLabel}` : `Omitir pendientes de ${props.viewSkipLabel}`,
          icon: props.allViewSkipped ? <RotateCcw size={17} /> : <SkipForward size={17} />,
        },
        Boolean(currentList) && {
          key: 'config', label: currentList?.isFolder ? 'Personalizar carpeta' : 'Personalizar lista', icon: <Settings size={17} />,
          aside: list ? <span className="list-menu-type">{LIST_TYPE_CONFIG[type].badgeLabel}</span> : undefined,
          run: () => props.setIsListConfigOpen(true),
        },
        Boolean(list && props.onDuplicateList) && { key: 'duplicate', label: 'Duplicar lista', icon: <Copy size={17} />, run: props.onDuplicateList! },
      ],
    },
    {
      items: [
        Boolean(props.onExportPdf) && { key: 'pdf', label: 'Imprimir o guardar en PDF', icon: <Printer size={17} />, run: props.onExportPdf! },
        Boolean(props.onExportIcs) && { key: 'ics', label: 'Llevar al calendario (.ics)', icon: <Calendar size={17} />, run: props.onExportIcs! },
        Boolean(props.onOpenIntegrations) && { key: 'apps', label: 'Conectar con otras apps', icon: <Share2 size={17} />, run: props.onOpenIntegrations! },
      ],
    },
  ];

  return (
    <div className="list-menu">
      {groups.map(({ title, items }, index) => {
        const shown = items.filter((item): item is MenuItem => Boolean(item));
        if (!shown.length) return null;
        return (
          <div key={title ?? index} className="list-menu-group" role="group" aria-label={title}>
            {title && <p className="list-menu-title">{title}</p>}
            {shown.map((item) => (
              <button
                key={item.key} type="button" className="ios-dropdown-item list-menu-item"
                role={item.checked === undefined ? 'menuitem' : 'menuitemcheckbox'} aria-checked={item.checked}
                onClick={() => { HapticService.selection(); close(); item.run(); }}
              >
                {item.icon}
                <span className="list-menu-label">
                  {item.label}
                  {item.hint && <small>{item.hint}</small>}
                </span>
                {item.aside}
                {item.checked && <Check size={17} strokeWidth={2.6} className="list-menu-check" aria-hidden="true" />}
              </button>
            ))}
          </div>
        );
      })}
    </div>
  );
}
