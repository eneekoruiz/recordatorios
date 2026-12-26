import { useState, useEffect, useRef, useMemo } from 'react';
import { isTaskDurationDisabled } from '../../utils/taskDuration';
import { createPortal } from 'react-dom';
import { X } from 'lucide-react';
import { motion, AnimatePresence } from 'framer-motion';
import { useAppStore } from '../../store/useAppStore';
import { showUndoToast } from '../../utils/undoToast';
import { withoutTags } from '../../utils/listOptions';
import { parseNaturalLanguage } from '../../utils/nlp';
import { ConfirmModal } from '../ui/ConfirmModal';
import { isCaducidadesList, getListType, isGymList, isShoppingList, isLifeLibraryList } from '../../utils/specialLists';
import { DrawerLibrarySection } from './drawer/DrawerLibrarySection';
import { detectTaskSmartSuggestion } from '../../utils/taskSmartSuggestions';
import { getExerciseAlternatives, GYM_EXERCISE_CATALOG } from '../../utils/gymExercises';
import { SoundService } from '../../services/SoundService';
import { HapticService } from '../../services/HapticService';
import './TaskDrawer.css';

// Modular drawer subcomponents
import { DrawerHeaderSection } from './drawer/DrawerHeaderSection';
import { DrawerDateTimeSection } from './drawer/DrawerDateTimeSection';
import { DrawerRecurrenceSection } from './drawer/DrawerRecurrenceSection';
import { DrawerLocationSection } from './drawer/DrawerLocationSection';
import { DrawerRequirementsSection } from './drawer/DrawerRequirementsSection';
import { DrawerMetaSection } from './drawer/DrawerMetaSection';
import { DrawerFinanceSection } from './drawer/DrawerFinanceSection';
import { DrawerPeopleSection } from './drawer/DrawerPeopleSection';
import { DrawerExpirationSection } from './drawer/DrawerExpirationSection';
import { useModalFocus, isTopmostModal } from "../../hooks/useModalFocus";
import { validDateOrNull } from '../../utils/inputGuards';

interface TaskDrawerProps {
  isOpen: boolean;
  onClose: () => void;
  defaultCategoryId?: string;
  defaultSectionId?: string;
  taskId?: string;
  initialFocus?: string;
  /** Texto ya escrito en la barra de añadir al abrir el editor completo. */
  initialTitle?: string;
}

type TitleChip = { type: 'time' | 'date' | 'cycle' | 'priority' | 'category'; label: string };

/** Chips de lo que se entiende del título (solo visual). */
function readTitleChips(text: string, cycles: { id: string; name: string }[]): TitleChip[] {
  const nlp = parseNaturalLanguage(text);
  const chips: TitleChip[] = [];
  nlp.times.forEach(t => chips.push({ type: 'time', label: t }));
  if (nlp.suggestedDueDate) {
    chips.push({ type: 'date', label: nlp.suggestedDueDate.toLocaleDateString('es-ES', { weekday: 'short', day: 'numeric', month: 'short' }) });
  }
  if (nlp.suggestedCycleId) {
    chips.push({ type: 'cycle', label: cycles.find(c => c.id === nlp.suggestedCycleId)?.name || 'Ciclo' });
  }
  if (nlp.suggestedPriority) {
    chips.push({ type: 'priority', label: nlp.suggestedPriority === 'high' ? 'Alta' : nlp.suggestedPriority === 'medium' ? 'Media' : 'Baja' });
  }
  if (nlp.suggestedCategory) chips.push({ type: 'category', label: `@${nlp.suggestedCategory}` });
  return chips;
}

export function TaskDrawer({ isOpen, onClose, defaultCategoryId, defaultSectionId, taskId, initialFocus, initialTitle }: TaskDrawerProps) {
  const addTask = useAppStore(state => state.addTask);
  const updateTask = useAppStore(state => state.updateTask);
  const deleteTask = useAppStore(state => state.deleteTask);
  const cycles = useAppStore(state => state.cycles);
  const lists = useAppStore(state => state.lists);
  const listSections = useAppStore(state => state.listSections);
  const addListSection = useAppStore(state => state.addListSection);

  const [title, setTitle] = useState('');
  const [notes, setNotes] = useState('');
  const [cycleId, setCycleId] = useState<string | undefined>(undefined);
  const [dueDate, setDueDate] = useState<Date>(new Date());
  const [category, setCategory] = useState(defaultCategoryId || 'inbox');
  // Tipo de la lista destino: decide qué secciones del editor tienen sentido
  const listType = getListType(lists.find((l) => l.id === category), category);
  const [type, setType] = useState<'task' | 'log'>('task');
  const [alerts, setAlerts] = useState<import('../../models/Task').AlertDef[]>([]);
  const [isListening, setIsListening] = useState(false);
  const [blockedBy, setBlockedBy] = useState<string[]>([]);
  const [sectionId, setSectionId] = useState<string | undefined>(defaultSectionId);

  // Card collapsible states (collapsed by default for clean learning curve)
  const [cardTimeOpen, setCardTimeOpen] = useState(false);
  const [cardRepeatOpen, setCardRepeatOpen] = useState(false);
  const [cardReqOpen, setCardReqOpen] = useState(false);
  const [cardDetailsOpen, setCardDetailsOpen] = useState(false);
  const [cardFinanceOpen, setCardFinanceOpen] = useState(false);
  const [cardCaducidadOpen, setCardCaducidadOpen] = useState(false);
  const [cardPeopleOpen, setCardPeopleOpen] = useState(false);
  const [cardLibraryOpen, setCardLibraryOpen] = useState(false);

  const [hasDate, setHasDate] = useState(false);
  const [hasTime, setHasTime] = useState(false);
  const [url, setUrl] = useState('');
  const [flagged, setFlagged] = useState(false);
  const [priority, setPriority] = useState<'none' | 'low' | 'medium' | 'high'>('none');
  const [locationName, setLocationName] = useState('');
  const [hasLocationAlert, setHasLocationAlert] = useState(false);
  const [locationLat, setLocationLat] = useState<number | null>(null);
  const [locationLng, setLocationLng] = useState<number | null>(null);
  const [locationRadius, setLocationRadius] = useState<number>(100);
  const [locationAddress, setLocationAddress] = useState<string>('');

  // Location Presets
  const [homeLocation, setHomeLocation] = useState<{ lat: number; lng: number; address: string } | null>(() => {
    const val = localStorage.getItem('home_location');
    return val ? JSON.parse(val) : null;
  });
  const [workLocation, setWorkLocation] = useState<{ lat: number; lng: number; address: string } | null>(() => {
    const val = localStorage.getItem('work_location');
    return val ? JSON.parse(val) : null;
  });
  const [selectedPreset, setSelectedPreset] = useState<'current' | 'home' | 'work' | 'custom'>('current');
  const [searchQuery, setSearchQuery] = useState('');
  const [searchResults, setSearchResults] = useState<{ lat: string; lon: string; display_name: string }[]>([]);
  const [isSearching, setIsSearching] = useState(false);

  const [showInlineInput, setShowInlineInput] = useState(false);
  const [inlineInputValue, setInlineInputValue] = useState('');
  const [isConfirmOpen, setIsConfirmOpen] = useState(false);
  const [confirmProps, setConfirmProps] = useState({ title: '', message: '', onConfirm: () => {} });
  const [toast, setToast] = useState<string | null>(null);

  const showAlert = (msg: string) => {
    setToast(msg);
    setTimeout(() => setToast(null), 3000);
  };

  const [image, setImage] = useState('');

  // Finance Fields
  const [isDetailed, setIsDetailed] = useState(false);
  const [price, setPrice] = useState<number | undefined>(undefined);
  const [quantity, setQuantity] = useState<number>(1);
  const [brand, setBrand] = useState('');
  const [duration, setDuration] = useState<number | ''>('');
  const [disableDuration, setDisableDuration] = useState<boolean>(false);
  const [isParallel, setIsParallel] = useState<boolean>(false);
  const [parallelDuration, setParallelDuration] = useState<number | undefined>(undefined);
  const [targetCount, setTargetCount] = useState<number | undefined>(undefined);
  const [restDuration, setRestDuration] = useState<number | undefined>(undefined);
  const [currentCount, setCurrentCount] = useState<number | undefined>(undefined);
  const [isDrawerSuggestionDismissed, setIsDrawerSuggestionDismissed] = useState(false);
  const [timeOfDay, setTimeOfDay] = useState<'morning' | 'afternoon' | 'night' | undefined>(undefined);
  const [, setShowAdvanced] = useState(false);
  const [people, setPeople] = useState<string[]>([]);
  const [tags, setTags] = useState<string[]>([]);
  const [personInput, setPersonInput] = useState('');
  const [expirationType, setExpirationType] = useState<'card' | 'subscription' | 'other' | undefined>(undefined);
  const [vibe, setVibe] = useState<string | undefined>(undefined);
  const [issuerMask, setIssuerMask] = useState<string>('');
  const [autoRollover, setAutoRollover] = useState<boolean>(true);
  const [subscriptionPeriod, setSubscriptionPeriod] = useState<'monthly' | 'yearly'>('monthly');
  const [managementUrl, setManagementUrl] = useState<string>('');

  // Media Tracker Fields (Biblioteca de Vida: Series, Películas, Música, Libros...)
  const [mediaType, setMediaType] = useState<'series' | 'movie' | 'book' | 'music' | 'podcast' | 'other' | undefined>(undefined);
  const [mediaStatus, setMediaStatus] = useState<'want_to_watch' | 'in_progress' | 'completed' | 'dropped' | 'favorite' | undefined>(undefined);
  const [mediaRating, setMediaRating] = useState<number | undefined>(undefined);
  const [mediaPlatform, setMediaPlatform] = useState<string>('');
  const [mediaSeasonEpisode, setMediaSeasonEpisode] = useState<string>('');
  const [mediaNotes, setMediaNotes] = useState<string>('');
  const [mediaRecommendedBy, setMediaRecommendedBy] = useState<string>('');

  // El título lo ha escrito (o dictado) el usuario en esta apertura: solo entonces se
  // muestran los chips de lo que se ha entendido.
  const [titleEdited, setTitleEdited] = useState(false);

  const task = useAppStore(state => taskId ? state.tasks[taskId] : undefined);

  // Aplica al formulario lo que se entiende del título: hora (aviso), fecha, repetición y
  // prioridad. Se llama al escribir o dictar, nunca al abrir una tarea ya guardada.
  function applyTitleSuggestions(text: string, haptic: boolean) {
    if (!text) return;
    const nlp = parseNaturalLanguage(text);
    if (nlp.times.length > 0) {
      setAlerts(prev => {
        const fresh = nlp.times
          .filter(t => !prev.some(a => a.time === t))
          .map(t => ({ id: `alert_at_${t.replace(':', '')}`, type: 'at_time' as const, time: t }));
        return fresh.length > 0 ? [...prev, ...fresh] : prev;
      });
      // Un toque suave solo cuando aparece una hora nueva, no en cada pulsación.
      const isNewTime = nlp.times.some(t => !alerts.some(a => a.time === t));
      if (haptic && isNewTime && typeof navigator !== 'undefined' && 'vibrate' in navigator && navigator.vibrate) navigator.vibrate(20);
    }
    if (nlp.suggestedDueDate) {
      setDueDate(nlp.suggestedDueDate);
      setHasDate(true);
    }
    if (nlp.suggestedPriority) setPriority(nlp.suggestedPriority);
  }

  // El formulario se carga al abrirse (o si cambia qué se edita), durante el render. Antes era
  // un efecto que dependía del objeto de la tarea: una sincronización a mitad de edición
  // reiniciaba lo escrito. El editor solo guarda al pulsar «Guardar».
  const formKey = isOpen
    ? [taskId || 'nuevo', task ? 'cargada' : 'sin-cargar', defaultCategoryId, defaultSectionId, initialFocus, initialTitle].join('|')
    : null;
  const [loadedFormKey, setLoadedFormKey] = useState<string | null>(null);
  if (formKey !== loadedFormKey) {
    setLoadedFormKey(formKey);
    setIsDrawerSuggestionDismissed(false);
    if (formKey !== null) {
      if (task) {
        setTitle(task.title || '');
        setNotes(task.description || '');
        setCycleId(task.cycle_id || undefined);
        setDueDate(validDateOrNull(task.dueDate) ?? new Date());
        setCategory(task.categoryId || 'inbox');
        setType(task.type || 'task');
        setAlerts(task.alerts || []);
        setBlockedBy(task.blockedBy || []);
        setSectionId(task.sectionId || undefined);
        setFlagged(!!task.flagged);
        setPriority(task.priority || 'none');
        setLocationName(task.locationName || '');
        setHasLocationAlert(!!task.location);
        setLocationLat(task.location ? task.location.lat : null);
        setLocationLng(task.location ? task.location.lng : null);
        setLocationRadius(task.location ? task.location.radius : 100);
        setLocationAddress(task.location ? task.location.address : '');

        // Hydrate selected preset if it matches home/work within close tolerance
        if (task.location) {
          const homeVal = localStorage.getItem('home_location');
          const workVal = localStorage.getItem('work_location');
          const home = homeVal ? JSON.parse(homeVal) : null;
          const work = workVal ? JSON.parse(workVal) : null;
          const isHome = home && Math.abs(task.location.lat - home.lat) < 0.0001 && Math.abs(task.location.lng - home.lng) < 0.0001;
          const isWork = work && Math.abs(task.location.lat - work.lat) < 0.0001 && Math.abs(task.location.lng - work.lng) < 0.0001;

          if (isHome) {
            setSelectedPreset('home');
          } else if (isWork) {
            setSelectedPreset('work');
          } else {
            setSelectedPreset('custom');
          }
        } else {
          setSelectedPreset('current');
        }
        setUrl(task.url || '');
        setImage(task.image || '');
        setIsDetailed(!!task.isDetailed);
        setPrice(task.price !== undefined ? task.price : undefined);
        setQuantity(task.quantity !== undefined ? task.quantity : 1);
        const isDurDisabled = isTaskDurationDisabled(task);
        setDisableDuration(isDurDisabled);
        setDuration(isDurDisabled ? 0 : (typeof task.duration === 'number' ? task.duration : ''));
        setIsParallel(Boolean(task.isParallel));
        setParallelDuration(task.parallelDuration);
        setTargetCount(task.targetCount);
        setRestDuration(task.restDuration);
        setCurrentCount(task.currentCount);
        setTimeOfDay(task.timeOfDay);
        setHasDate(!!task.dueDate);
        setHasTime(!!task.alerts?.some(a => a.type === 'at_time'));

        setPeople(task.people || []);
        setTags(task.tags || []);
        const taskIsCad = isCaducidadesList(task.categoryId);
        const taskIsSub = task.sectionId?.includes('suscrip');
        setExpirationType(task.expirationType || (taskIsCad ? (taskIsSub ? 'subscription' : 'card') : undefined));
        setVibe(task.vibe);
        setIssuerMask(task.issuerMask || '');
        setAutoRollover(task.autoRollover ?? true);
        setSubscriptionPeriod(task.subscriptionPeriod || 'monthly');
        setManagementUrl(task.managementUrl || '');
        setMediaType(task.mediaType);
        setMediaStatus(task.mediaStatus);
        setMediaRating(task.mediaRating);
        setMediaPlatform(task.mediaPlatform || '');
        setMediaSeasonEpisode(task.mediaSeasonEpisode || '');
        setMediaNotes(task.mediaNotes || '');
        setMediaRecommendedBy(task.mediaRecommendedBy || '');
        setTitleEdited(false);

        // Abrir inteligentemente solo las tarjetas que contienen datos relevantes o el foco solicitado
        setCardTimeOpen(
          initialFocus !== 'duration' && (initialFocus === 'date' || initialFocus === 'timeOfDay' ||
          Boolean(task.dueDate || task.alerts?.length || task.timeOfDay))
        );
        setCardRepeatOpen(
          initialFocus === 'frequency' || initialFocus === 'location' ||
          Boolean(task.cycle_id || task.location)
        );
        setCardReqOpen(Boolean(task.blockedBy?.length));
        setCardDetailsOpen(initialFocus === 'tags' || Boolean(task.tags?.length || task.url || task.image || task.flagged || (task.priority && task.priority !== 'none')));
        setCardFinanceOpen(
          initialFocus === 'price' ||
          task.price !== undefined || Boolean(task.brand) || (task.quantity || 1) > 1
        );
        setCardCaducidadOpen(
          initialFocus === 'expiration' ||
          Boolean(task.expirationType) || isCaducidadesList(task.categoryId)
        );
        setCardPeopleOpen(
          initialFocus === 'people' ||
          Boolean(task.people?.length) || task.categoryId === 'que_he_hecho'
        );
        setCardLibraryOpen(
          initialFocus === 'library' ||
          Boolean(task.mediaType || task.mediaStatus || isLifeLibraryList(task.categoryId))
        );
      } else {
        // Reset defaults
        setTitle(initialTitle || '');
        setNotes('');
        setDueDate(new Date());
        setCategory(defaultCategoryId || 'inbox');
        setType('task');
        setAlerts([]);
        setBlockedBy([]);
        setSectionId(defaultSectionId);
        setFlagged(false);
        setPriority('none');
        setLocationName('');
        setHasLocationAlert(false);
        setLocationLat(null);
        setLocationLng(null);
        setLocationRadius(100);
        setLocationAddress('');
        setSelectedPreset('current');
        setUrl('');
        setImage('');
        setIsDetailed(false);
        setPrice(undefined);
        setQuantity(1);
        setBrand('');
        setDuration('');
        setDisableDuration(false);
        setIsParallel(false);
        setParallelDuration(undefined);
        const isCad = isCaducidadesList(defaultCategoryId);
        const isShopping = defaultCategoryId === 'compras' || defaultCategoryId?.toLowerCase().includes('compra');
        const isLib = isLifeLibraryList(defaultCategoryId);
        const isSub = defaultSectionId?.includes('suscrip');
        setHasDate(isCad || initialFocus === 'date');
        setHasTime(false);
        setPeople([]);
        setTags([]);
        setExpirationType(isCad ? (isSub ? 'subscription' : 'card') : undefined);
        setVibe(undefined);
        setIssuerMask('');
        setAutoRollover(true);
        setSubscriptionPeriod('monthly');

        // Al crear, mantener interfaz limpia salvo si se solicitó un foco específico
        setCardTimeOpen(initialFocus === 'date' || initialFocus === 'timeOfDay');
        setCardRepeatOpen(initialFocus === 'frequency' || initialFocus === 'location');
        setCardReqOpen(false);
        setCardDetailsOpen(false);
        setCardFinanceOpen(Boolean(isShopping) || initialFocus === 'price');
        setCardCaducidadOpen(isCad || initialFocus === 'expiration');
        setCardPeopleOpen(defaultCategoryId === 'que_he_hecho' || initialFocus === 'people');
        setCardLibraryOpen(Boolean(isLib) || initialFocus === 'library');
        setCycleId(undefined);
        setTimeOfDay(undefined);
        setManagementUrl('');
        setMediaType(isLib ? 'movie' : undefined);
        setMediaStatus(isLib ? 'want_to_watch' : undefined);
        setMediaRating(undefined);
        setMediaPlatform('');
        setMediaSeasonEpisode('');
        setMediaNotes('');
        setMediaRecommendedBy('');
        // Borrador de la barra rápida: se aplica lo que dice («mañana a las 10»…).
        setTitleEdited(Boolean(initialTitle));
        if (initialTitle) applyTitleSuggestions(initialTitle, false);
      }
    }
  }

  // Enfoque directo y desplazamiento al campo solicitado cuando el usuario pulsa para editarlo
  useEffect(() => {
    if (!isOpen || !initialFocus) return;

    const performFocus = () => {
      let targetEl: HTMLElement | null = null;
      if (initialFocus === 'duration') {
        targetEl = document.getElementById('drawer-duration-row') || document.querySelector('.apple-timer-picker') || document.getElementById('drawer-duration-input');
      } else if (initialFocus === 'frequency') {
        targetEl = document.getElementById('drawer-recurrence-select') || document.getElementById('drawer-recurrence-row');
      } else if (initialFocus === 'date') {
        targetEl = document.getElementById('drawer-date-input') || document.querySelector('.drawer-date-input');
      } else if (initialFocus === 'price') {
        targetEl = document.getElementById('drawer-price-input') || document.querySelector('.drawer-price-input');
      } else if (initialFocus === 'people') {
        targetEl = document.getElementById('drawer-person-input') || document.querySelector('.drawer-person-input');
      } else if (initialFocus === 'location') {
        targetEl = document.getElementById('drawer-location-input') || document.querySelector('.drawer-location-input');
      } else if (initialFocus === 'expiration') {
        targetEl = document.getElementById('drawer-expiration-section');
      }

      if (targetEl) {
        const container = drawerRef.current?.querySelector('.drawer-content') as HTMLElement | null;
        if (container) {
          const containerRect = container.getBoundingClientRect();
          const targetRect = targetEl.getBoundingClientRect();
          // Solo hacer scroll si el elemento no está completamente a la vista
          const isVisible = targetRect.top >= containerRect.top + 20 && targetRect.bottom <= containerRect.bottom - 20;
          if (!isVisible) {
            const offset = (targetRect.top - containerRect.top) + container.scrollTop - 40;
            container.scrollTo({ top: Math.max(0, offset), behavior: 'smooth' });
          }
        }
        if (targetEl instanceof HTMLInputElement || targetEl instanceof HTMLTextAreaElement || targetEl instanceof HTMLButtonElement) {
          targetEl.focus({ preventScroll: true });
          if (targetEl instanceof HTMLInputElement && targetEl.type !== 'date') {
            targetEl.select();
          }
        }
        targetEl.classList.remove('apple-focus-pulse');
        void targetEl.offsetWidth;
        targetEl.classList.add('apple-focus-pulse');
        setTimeout(() => targetEl?.classList.remove('apple-focus-pulse'), 1600);
      }
    };

    // Esperar a que concluya la animación de apertura del drawer (240ms) antes de medir coordenadas
    const t = setTimeout(performFocus, 260);

    return () => {
      clearTimeout(t);
    };
  }, [isOpen, initialFocus, taskId]);

  // Bloquear scroll del fondo en móviles para que no se desplace el modal
  useEffect(() => {
    if (!isOpen) return;
    const originalOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    window.scrollTo(0, 0);
    return () => {
      document.body.style.overflow = originalOverflow;
    };
  }, [isOpen]);

  const drawerRef = useRef<HTMLDivElement>(null);
    useModalFocus(drawerRef, isOpen, onClose);

  useEffect(() => {
    if (!isOpen) return;
    const handlePointerDown = (e: PointerEvent) => {
      if (!isTopmostModal(drawerRef.current) || (e.target instanceof Element && e.target.closest('[role="listbox"]'))) return;
      if (drawerRef.current && !drawerRef.current.contains(e.target as Node)) {
        setTimeout(() => onClose(), 10);
      }
    };
    document.addEventListener('pointerdown', handlePointerDown);
    return () => document.removeEventListener('pointerdown', handlePointerDown);
  }, [isOpen, onClose]);

  useEffect(() => {
    if (!isOpen) return;
    const previousActiveElement = document.activeElement as HTMLElement | null;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      } else if (e.key === 'Tab') {
        const drawerEl = drawerRef.current;
        if (!drawerEl) return;
        const focusable = drawerEl.querySelectorAll<HTMLElement>(
          'button, [href], input, select, textarea, [tabindex]:not([tabindex="-1"])'
        );
        if (focusable.length === 0) return;
        const first = focusable[0];
        const last = focusable[focusable.length - 1];
        if (e.shiftKey) {
          if (document.activeElement === first || !drawerEl.contains(document.activeElement)) {
            e.preventDefault();
            last.focus({ preventScroll: true });
          }
        } else {
          if (document.activeElement === last || !drawerEl.contains(document.activeElement)) {
            e.preventDefault();
            first.focus({ preventScroll: true });
          }
        }
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
      if (previousActiveElement && typeof previousActiveElement.focus === 'function') {
        previousActiveElement.focus({ preventScroll: true });
      }
    };
  }, [isOpen, onClose]);


  const availableTasks = Object.values(useAppStore(state => state.tasks)).filter(t => t.status === 'pending' && !t.deleted_at);

  const suggestedChips = useMemo(
    () => (titleEdited && title ? readTitleChips(title, cycles) : []),
    [titleEdited, title, cycles]
  );

  const smartSuggestion = useMemo(() => {
    if (isDrawerSuggestionDismissed) return null;
    return detectTaskSmartSuggestion({
      title,
      targetCount,
      cycle_id: cycleId,
      duration,
      price,
      people,
      locationName
    });
  }, [isDrawerSuggestionDismissed, title, targetCount, cycleId, duration, price, people, locationName]);

  const handleApplySmartSuggestion = () => {
    if (!smartSuggestion) return;
    setTitle(smartSuggestion.cleanTitle);
    if (smartSuggestion.patch.cycle_id !== undefined) setCycleId(smartSuggestion.patch.cycle_id);
    if (smartSuggestion.patch.duration !== undefined) setDuration(smartSuggestion.patch.duration);
    if (smartSuggestion.patch.targetCount !== undefined) {
      setTargetCount(smartSuggestion.patch.targetCount);
      setCurrentCount(0);
    }
    if (smartSuggestion.patch.price !== undefined) setPrice(smartSuggestion.patch.price);
    if (smartSuggestion.patch.people !== undefined) setPeople(smartSuggestion.patch.people);
    if (smartSuggestion.patch.locationName !== undefined) setLocationName(smartSuggestion.patch.locationName);
    SoundService.playPop();
    HapticService.impact('medium');
  };

  const handleDismissSmartSuggestion = () => {
    setIsDrawerSuggestionDismissed(true);
    HapticService.selection();
  };

  const handleTitleInput = (value: string) => {
    setTitle(value);
    setTitleEdited(true);
    setIsDrawerSuggestionDismissed(false);
    applyTitleSuggestions(value, true);
  };

  const saveHomeLocation = (loc: { lat: number; lng: number; address: string }) => {
    localStorage.setItem('home_location', JSON.stringify(loc));
    setHomeLocation(loc);
  };

  const saveWorkLocation = (loc: { lat: number; lng: number; address: string }) => {
    localStorage.setItem('work_location', JSON.stringify(loc));
    setWorkLocation(loc);
  };

  const obtenerUbicacionActual = () => {
    if (!navigator.geolocation) {
      showAlert('La geolocalización no está soportada por tu navegador.');
      return;
    }
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setLocationLat(pos.coords.latitude);
        setLocationLng(pos.coords.longitude);
        if (!locationAddress) {
          setLocationAddress('Mi ubicación actual');
        }
      },
      (err) => {
        showAlert(`Error obteniendo coordenadas: ${err.message}`);
      }
    );
  };

  const selectPresetLocation = (preset: 'current' | 'home' | 'work' | 'custom') => {
    setSelectedPreset(preset);
    if (preset === 'current') {
      obtenerUbicacionActual();
    } else if (preset === 'home') {
      if (homeLocation) {
        setLocationLat(homeLocation.lat);
        setLocationLng(homeLocation.lng);
        setLocationAddress(homeLocation.address);
      } else {
        setConfirmProps({
          title: 'Configurar Casa',
          message: 'No tienes configurada la ubicación de Casa. ¿Quieres obtener tu ubicación actual y guardarla como Casa?',
          onConfirm: () => {
            if (!navigator.geolocation) {
              showAlert('Geolocalización no soportada.');
              return;
            }
            navigator.geolocation.getCurrentPosition(
              (pos) => {
                const loc = { lat: pos.coords.latitude, lng: pos.coords.longitude, address: 'Casa' };
                saveHomeLocation(loc);
                setLocationLat(loc.lat);
                setLocationLng(loc.lng);
                setLocationAddress(loc.address);
              },
              (err) => showAlert(`Error: ${err.message}`)
            );
          }
        });
        setIsConfirmOpen(true);
        setSelectedPreset('custom');
      }
    } else if (preset === 'work') {
      if (workLocation) {
        setLocationLat(workLocation.lat);
        setLocationLng(workLocation.lng);
        setLocationAddress(workLocation.address);
      } else {
        setConfirmProps({
          title: 'Configurar Trabajo',
          message: 'No tienes configurada la ubicación de Trabajo. ¿Quieres obtener tu ubicación actual y guardarla como Trabajo?',
          onConfirm: () => {
            if (!navigator.geolocation) {
              showAlert('Geolocalización no soportada.');
              return;
            }
            navigator.geolocation.getCurrentPosition(
              (pos) => {
                const loc = { lat: pos.coords.latitude, lng: pos.coords.longitude, address: 'Trabajo' };
                saveWorkLocation(loc);
                setLocationLat(loc.lat);
                setLocationLng(loc.lng);
                setLocationAddress(loc.address);
              },
              (err) => showAlert(`Error: ${err.message}`)
            );
          }
        });
        setIsConfirmOpen(true);
        setSelectedPreset('custom');
      }
    }
  };

  const handleAddressSearch = async () => {
    if (!searchQuery.trim()) return;
    setIsSearching(true);
    try {
      const res = await fetch(`https://nominatim.openstreetmap.org/search?format=json&q=${encodeURIComponent(searchQuery)}&limit=5`, {
        headers: {
          'Accept-Language': 'es-ES,es;q=0.9'
        }
      });
      const data = await res.json();
      setSearchResults(data);
    } catch (err) {
      console.error(err);
      showAlert('Error al buscar dirección. Por favor inténtalo de nuevo.');
    } finally {
      setIsSearching(false);
    }
  };

  const handleSelectSearchResult = (result: { lat: string; lon: string; display_name: string }) => {
    const lat = parseFloat(result.lat);
    const lng = parseFloat(result.lon);
    const address = result.display_name;

    setLocationLat(lat);
    setLocationLng(lng);
    setLocationAddress(address);
    setSearchResults([]);
    setSearchQuery('');
  };

  const handleSave = () => {
    if (!title.trim()) {
      if (taskId) {
        const gone = useAppStore.getState().tasks[taskId];
        deleteTask(taskId);
        if (gone?.title) showUndoToast(`«${gone.title}» eliminado`, () => useAppStore.getState().restoreTask(taskId));
        onClose();
      }
      return;
    }

    const finalBlockedBy = blockedBy.length > 0 ? blockedBy : undefined;

    // «Llamar a Ana #trabajo» escrito aquí también se etiqueta.
    const allTags = Array.from(new Set([...tags, ...(parseNaturalLanguage(title).tags ?? [])]));

    const payload: any = {
      categoryId: category,
      type,
      title: withoutTags(title) || title,
      description: notes || undefined,
      cycle_id: cycleId,
      blockedBy: finalBlockedBy,
      dueDate: hasDate ? validDateOrNull(dueDate)?.toISOString() : undefined,
      alerts,
      sectionId,
      timeOfDay: timeOfDay || undefined,
      url: url || undefined,
      flagged: flagged || undefined,
      priority: priority !== 'none' ? priority : undefined,
      locationName: locationName || undefined,
      location: hasLocationAlert && locationLat !== null && locationLng !== null ? { lat: locationLat, lng: locationLng, radius: locationRadius, address: locationAddress } : undefined,
      image: image || undefined,
      isDetailed,
      price: price !== undefined && price !== null && !isNaN(Number(price)) && Number(price) > 0 ? Number(price) : undefined,
      quantity: quantity !== undefined ? Number(quantity) : 1,
      brand: brand.trim() || undefined,
      duration: disableDuration ? 0 : (duration !== '' && Number(duration) > 0 ? Number(duration) : undefined),
      disableDuration: undefined, // legado: «sin duración» se guarda solo como duration = 0
      isParallel: isParallel ? true : undefined,
      parallelDuration: isParallel && parallelDuration ? Number(parallelDuration) : undefined,
      targetCount: targetCount && targetCount > 1 ? Number(targetCount) : undefined,
      restDuration: targetCount && targetCount > 1 ? (restDuration ? Number(restDuration) : 90) : undefined,
      currentCount: targetCount && targetCount > 1 ? (currentCount || 0) : undefined,
      people: people.length > 0 ? people : undefined,
      tags: allTags.length > 0 ? allTags : undefined,
      expirationType: expirationType || (isCaducidadesList(category) ? (sectionId?.includes('suscrip') ? 'subscription' : 'card') : undefined),
      vibe: vibe || undefined,
      issuerMask: issuerMask.trim() || undefined,
      autoRollover: expirationType === 'subscription' ? autoRollover : undefined,
      subscriptionPeriod: expirationType === 'subscription' ? subscriptionPeriod : undefined,
      managementUrl: managementUrl.trim() || undefined,
      mediaType: mediaType || undefined,
      mediaStatus: mediaStatus || undefined,
      mediaRating: mediaRating || undefined,
      mediaPlatform: mediaPlatform.trim() || undefined,
      mediaSeasonEpisode: mediaSeasonEpisode.trim() || undefined,
      mediaNotes: mediaNotes.trim() || undefined,
      mediaRecommendedBy: mediaRecommendedBy.trim() || undefined
    };

    if (taskId) {
      updateTask(taskId, payload);
      if (!disableDuration && duration !== '' && duration !== task?.duration && Number(duration) > 0) {
        useAppStore.getState().setLearnedDuration(taskId, Number(duration));
      }
    } else {
      addTask(payload, { allowDuplicate: true });
    }

    // Reset y cerrar
    setTitle('');
    setNotes('');
    setCycleId(undefined);
    setSectionId(undefined);
    setDueDate(new Date());
    setAlerts([]);
    setBlockedBy([]);
    setShowAdvanced(false);
    setHasDate(false);
    setHasTime(false);
    setUrl('');
    setFlagged(false);
    setPriority('none');
    setLocationName('');
    setHasLocationAlert(false);
    setLocationLat(null);
    setLocationLng(null);
    setLocationRadius(100);
    setLocationAddress('');
    setImage('');
    setIsDetailed(false);
    setPrice(undefined);
    setQuantity(1);
    setBrand('');
    setDuration('');
    setDisableDuration(false);
    setTargetCount(undefined);
    setRestDuration(undefined);
    setCurrentCount(undefined);
    setPeople([]);
    setExpirationType(undefined);
    setVibe(undefined);
    setIssuerMask('');
    setAutoRollover(true);
    setSubscriptionPeriod('monthly');
    setManagementUrl('');
    setMediaType(undefined);
    setMediaStatus(undefined);
    setMediaRating(undefined);
    setMediaPlatform('');
    setMediaSeasonEpisode('');
    setMediaNotes('');
    setMediaRecommendedBy('');
    onClose();
  };

  const removeAlert = (idToRemove: string) => {
    setAlerts(alerts.filter(a => a.id !== idToRemove));
  };

  const addAnticipationAlert = (offsetMinutes: number, label: string) => {
    setHasDate(true);
    setAlerts(prev => [
      ...prev,
      {
        id: `alert_ant_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        type: 'before',
        offsetMinutes,
        label
      }
    ]);
  };

  const toggleListening = () => {
    if (!('webkitSpeechRecognition' in window) && !('SpeechRecognition' in window)) {
      showAlert('Tu navegador no soporta captura de voz nativa.');
      return;
    }

    if (isListening) return;

    const SpeechRecognition = (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;
    const recognition = new SpeechRecognition();

    recognition.lang = 'es-ES';
    recognition.continuous = false;
    recognition.interimResults = false;

    recognition.onstart = () => setIsListening(true);

    recognition.onresult = (event: any) => {
      const transcript = event.results[0][0].transcript;
      setTitle(prev => prev ? `${prev} ${transcript}` : transcript);
      setTitleEdited(true);
      applyTitleSuggestions(transcript, true);
      setIsListening(false);
    };

    recognition.onerror = () => setIsListening(false);
    recognition.onend = () => setIsListening(false);

    recognition.start();
  };

  const handleAddListSection = (name: string) => {
    const newId = crypto.randomUUID();
    addListSection({
      id: newId,
      listId: category,
      name
    });
    setSectionId(newId);
  };

  return createPortal(
    <>
    <AnimatePresence>
      {isOpen && (
        <div className="drawer-overlay" onClick={onClose}>
          <motion.div
            ref={drawerRef}
            role="dialog"
            aria-modal="true"
            aria-labelledby="drawer-title"
            key="drawer"
            layoutId={taskId ? "task-card-shell-" + taskId : undefined}
            initial={{ opacity: 0, scale: 0.95, y: '100%' }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.95, y: '100%' }}
            transition={{ duration: 0.24, ease: [0.16, 1, 0.3, 1] }}
            className="drawer"
            onClick={(e) => e.stopPropagation()}
            drag="y"
            dragConstraints={{ top: 0 }}
            dragElastic={{ top: 0, bottom: 0.4 }}
            onDragEnd={(_e, info) => {
              if (info.offset.y > 100 || info.velocity.y > 500) {
                onClose();
              }
            }}
          >
            {/* iOS Pull Grabber Handle (Mobile Sheet) */}
            <div
              className="drawer-mobile-grabber"
              aria-hidden="true"
              style={{
                width: 36,
                height: 5,
                borderRadius: 3,
                background: 'var(--border-strong, rgba(0, 0, 0, 0.22))',
                margin: '10px auto 2px auto',
                flexShrink: 0
              }}
            />

            <div className="drawer-header" role="banner">
              <button className="cancel-btn" onClick={onClose} aria-label={taskId ? 'Cancelar edición' : 'Cancelar creación de tarea'}>Cancelar</button>
              <h3 id="drawer-title">{taskId ? 'Detalles' : 'Nuevo recordatorio'}</h3>
              <button className="save-btn" onClick={handleSave} disabled={!title.trim()} aria-label={taskId ? 'Guardar cambios' : 'Guardar nueva tarea'}>
                {taskId ? 'Listo' : 'Añadir'}
              </button>
            </div>

            <div className="drawer-content" role="form" aria-labelledby="drawer-title" style={{ overflowY: 'auto', padding: '16px' }}>

              {/* Header: Title, Notes, Mic, NLP Chips, List & Type */}
              <DrawerHeaderSection
                taskId={taskId}
                task={task}
                title={title}
                setTitle={handleTitleInput}
                notes={notes}
                setNotes={setNotes}
                isListening={isListening}
                toggleListening={toggleListening}
                suggestedChips={suggestedChips}
                category={category}
                setCategory={(nextCat) => {
                  setCategory(nextCat);
                  if (sectionId) {
                    const sec = listSections.find(s => s.id === sectionId && !s.deleted_at);
                    if (!sec || sec.listId !== nextCat) {
                      setSectionId(undefined);
                    }
                  }
                }}
                type={type}
                setType={setType}
                lists={lists}
                smartSuggestion={smartSuggestion}
                onApplySmartSuggestion={handleApplySmartSuggestion}
                onDismissSmartSuggestion={handleDismissSmartSuggestion}
              />
              {/* Sugerencias de ejercicios alternativos si coincide con ejercicios de gimnasio */}
              {title && (() => {
                const gymInfo = getExerciseAlternatives(title);
                if (!gymInfo.found || gymInfo.alternatives.length === 0) return null;
                return (
                  <div
                    style={{
                      background: 'var(--bg-surface, rgba(0,0,0,0.03))',
                      borderRadius: 14,
                      padding: '12px 14px',
                      border: '1px solid var(--border-subtle, rgba(0,0,0,0.08))',
                      margin: '10px 0'
                    }}
                  >
                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 8 }}>
                      <span style={{ fontSize: '0.82rem', fontWeight: 600, color: 'var(--text-secondary)' }}>
                        ¿No te apetece «{title}» hoy? Alternativas:
                      </span>
                      <span style={{ fontSize: '0.72rem', color: 'var(--accent-primary, #0a84ff)', fontWeight: 700 }}>
                        {gymInfo.categoryLabel}
                      </span>
                    </div>
                    <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                      {gymInfo.alternatives.slice(0, 4).map(alt => (
                        <button
                          key={alt.name}
                          type="button"
                          onClick={() => {
                            SoundService.playPop();
                            HapticService.notification('success');
                            handleTitleInput(alt.name);
                            if (!notes || notes.trim() === '') {
                              setNotes(`${alt.equipment}: ${alt.note}`);
                            }
                            const catalogMatch = GYM_EXERCISE_CATALOG.find(
                              e => e.name.toLowerCase() === alt.name.toLowerCase() || e.synonyms.includes(alt.name.toLowerCase())
                            );
                            if (catalogMatch) {
                              if (!targetCount || targetCount === 1) {
                                setTargetCount(catalogMatch.defaultSets);
                              }
                              if (duration === '' || duration <= 1) {
                                setDuration(catalogMatch.defaultWorkMinutes);
                              }
                              if (!restDuration || restDuration === 0) {
                                setRestDuration(catalogMatch.defaultRestSeconds);
                              }
                            }
                            showAlert(`Cambiado a «${alt.name}»`);
                          }}
                          title={`${alt.equipment}: ${alt.note} · Toca para sustituir`}
                          style={{
                            padding: '5px 10px',
                            borderRadius: 999,
                            background: 'var(--bg-elevated, #ffffff)',
                            border: '1px solid var(--border-subtle, rgba(0,0,0,0.1))',
                            color: 'var(--text-primary)',
                            fontSize: '0.78rem',
                            fontWeight: 500,
                            cursor: 'pointer',
                            display: 'inline-flex',
                            alignItems: 'center',
                            gap: 4
                          }}
                        >
                          <span style={{ color: 'var(--accent-primary, #0a84ff)', fontWeight: 700 }}>+</span> {alt.name}
                        </button>
                      ))}
                    </div>
                  </div>
                );
              })()}

              {/* Card 1: Fecha y Horarios */}
              <DrawerDateTimeSection
                task={task}
                cardTimeOpen={cardTimeOpen}
                durationInitiallyOpen={initialFocus === 'duration'}
                setCardTimeOpen={setCardTimeOpen}
                hasDate={hasDate}
                setHasDate={setHasDate}
                dueDate={dueDate}
                setDueDate={setDueDate}
                hasTime={hasTime}
                setHasTime={setHasTime}
                alerts={alerts}
                setAlerts={setAlerts}
                timeOfDay={timeOfDay}
                setTimeOfDay={setTimeOfDay}
                category={category}
                expirationType={expirationType}
                duration={duration}
                setDuration={setDuration}
                disableDuration={disableDuration}
                setDisableDuration={setDisableDuration}
                isParallel={isParallel}
                setIsParallel={setIsParallel}
                parallelDuration={parallelDuration}
                setParallelDuration={setParallelDuration}
                removeAlert={removeAlert}
                addAnticipationAlert={addAnticipationAlert}
              />

              {/* Card 2: Repetición y ubicación */}
              <DrawerRecurrenceSection
                cardRepeatOpen={cardRepeatOpen}
                setCardRepeatOpen={setCardRepeatOpen}
                cycleId={cycleId}
                setCycleId={setCycleId}
                cycles={cycles}
                sectionId={sectionId}
                setSectionId={setSectionId}
                category={category}
                listSections={listSections}
                showInlineInput={showInlineInput}
                setShowInlineInput={setShowInlineInput}
                inlineInputValue={inlineInputValue}
                setInlineInputValue={setInlineInputValue}
                onAddListSection={handleAddListSection}
              >
                <DrawerLocationSection
                  locationName={locationName}
                  setLocationName={setLocationName}
                  hasLocationAlert={hasLocationAlert}
                  setHasLocationAlert={setHasLocationAlert}
                  locationLat={locationLat}
                  locationLng={locationLng}
                  locationRadius={locationRadius}
                  setLocationRadius={setLocationRadius}
                  locationAddress={locationAddress}
                  selectedPreset={selectedPreset}
                  setSelectedPreset={setSelectedPreset}
                  selectPresetLocation={selectPresetLocation}
                  searchQuery={searchQuery}
                  setSearchQuery={setSearchQuery}
                  handleAddressSearch={handleAddressSearch}
                  isSearching={isSearching}
                  searchResults={searchResults}
                  handleSelectSearchResult={handleSelectSearchResult}
                  saveHomeLocation={saveHomeLocation}
                  saveWorkLocation={saveWorkLocation}
                  showAlert={showAlert}
                />
              </DrawerRecurrenceSection>

              {/* Card 3: Requisitos y dependencias */}
              <DrawerRequirementsSection
                cardReqOpen={cardReqOpen}
                setCardReqOpen={setCardReqOpen}
                blockedBy={blockedBy}
                setBlockedBy={setBlockedBy}
                availableTasks={availableTasks}
              />

              {/* Card 4: Detalles adicionales */}
              <DrawerMetaSection
                cardDetailsOpen={cardDetailsOpen}
                setCardDetailsOpen={setCardDetailsOpen}
                priority={priority}
                setPriority={setPriority}
                flagged={flagged}
                setFlagged={setFlagged}
                url={url}
                setUrl={setUrl}
                image={image}
                setImage={setImage}
                targetCount={targetCount}
                setTargetCount={setTargetCount}
                restDuration={restDuration}
                setRestDuration={setRestDuration}
                weightLogs={task?.weightLogs}
                setWeightLogs={task ? (logs) => updateTask(task.id, { weightLogs: logs }) : undefined}
                duration={duration}
                setDuration={setDuration}
                tags={tags}
                setTags={setTags}
                isGymContext={isGymList(category, lists.find(l => l.id === category))}
              />

              {/* Card 5: Precio y costes (compras, checklists y caducidades; o si ya tiene precio) */}
              {(listType === 'simple' || listType === 'shopping' || listType === 'caducidades' || lists.find(l => l.id === category)?.isFinancial || price !== undefined || Boolean(brand)) && (
              <DrawerFinanceSection
                cardFinanceOpen={cardFinanceOpen}
                setCardFinanceOpen={setCardFinanceOpen}
                isDetailed={isDetailed}
                setIsDetailed={setIsDetailed}
                price={price}
                setPrice={setPrice}
                quantity={quantity}
                setQuantity={setQuantity}
                brand={brand}
                setBrand={setBrand}
              />
              )}

              {/* Card Especial: Personas (no en rutinas, compras ni caducidades, salvo que ya tenga personas) */}
              {((listType !== 'routines' && listType !== 'caducidades' && listType !== 'shopping' && listType !== 'gym' && !isShoppingList(category)) || people.length > 0) && (
              <DrawerPeopleSection
                cardPeopleOpen={cardPeopleOpen}
                setCardPeopleOpen={setCardPeopleOpen}
                people={people}
                setPeople={setPeople}
                personInput={personInput}
                setPersonInput={setPersonInput}
                vibe={vibe}
                setVibe={setVibe}
              />
              )}

              {/* Card Especial: Caducidades y Suscripciones (solo en su lista o si ya es una caducidad) */}
              {(listType === 'caducidades' || Boolean(expirationType)) && (
              <DrawerExpirationSection
                cardCaducidadOpen={cardCaducidadOpen}
                setCardCaducidadOpen={setCardCaducidadOpen}
                expirationType={expirationType}
                setExpirationType={setExpirationType}
                issuerMask={issuerMask}
                setIssuerMask={setIssuerMask}
                autoRollover={autoRollover}
                setAutoRollover={setAutoRollover}
                subscriptionPeriod={subscriptionPeriod}
                setSubscriptionPeriod={setSubscriptionPeriod}
                managementUrl={managementUrl}
                setManagementUrl={setManagementUrl}
              />
              )}

              {/* Card Especial: Biblioteca de Vida (Series, Películas, Música, Libros, etc.) */}
              {(listType === 'library' || isLifeLibraryList(category) || Boolean(mediaType || mediaStatus || task?.mediaType)) && (
                <DrawerLibrarySection
                  cardLibraryOpen={cardLibraryOpen}
                  setCardLibraryOpen={setCardLibraryOpen}
                  mediaType={mediaType}
                  setMediaType={setMediaType}
                  mediaStatus={mediaStatus}
                  setMediaStatus={setMediaStatus}
                  mediaRating={mediaRating}
                  setMediaRating={setMediaRating}
                  mediaPlatform={mediaPlatform}
                  setMediaPlatform={setMediaPlatform}
                  mediaSeasonEpisode={mediaSeasonEpisode}
                  setMediaSeasonEpisode={setMediaSeasonEpisode}
                  mediaRecommendedBy={mediaRecommendedBy}
                  setMediaRecommendedBy={setMediaRecommendedBy}
                  mediaNotes={mediaNotes}
                  setMediaNotes={setMediaNotes}
                />
              )}

            </div>
          </motion.div>
        </div>
      )}
    </AnimatePresence>
    <ConfirmModal
      isOpen={isConfirmOpen}
      title={confirmProps.title}
      message={confirmProps.message}
      onConfirm={() => { confirmProps.onConfirm(); setIsConfirmOpen(false); }}
      onCancel={() => setIsConfirmOpen(false)}
    />
    <AnimatePresence>
      {toast && (
        <motion.div
          initial={{ opacity: 0, y: 50, x: "-50%", scale: 0.9 }}
          animate={{ opacity: 1, y: 0, x: "-50%", scale: 1 }}
          exit={{ opacity: 0, y: 20, x: "-50%", scale: 0.9 }}
          drag="x"
          dragConstraints={{ left: -100, right: 100 }}
          onDragEnd={(_, info) => { if (Math.abs(info.offset.x) > 50) setToast(null); }}
          style={{
            position: 'fixed', bottom: 'env(safe-area-inset-bottom, 24px)', left: '50%',
            background: 'var(--bg-elevated)', color: 'var(--text-primary)', padding: '12px 16px',
            borderRadius: '999px', boxShadow: '0 4px 12px rgba(0,0,0,0.15)', zIndex: 99999,
            fontWeight: 500, fontSize: '0.9rem', border: '1px solid var(--border-subtle)',
            display: 'flex', alignItems: 'center', gap: 12, justifyContent: 'space-between', minWidth: 260, boxSizing: 'border-box'
          }}
        >
          <span>{toast}</span>
          <button
            onClick={() => setToast(null)}
            style={{ background: 'transparent', border: 'none', color: 'var(--text-tertiary)', cursor: 'pointer', display: 'flex', padding: 4 }}
            title="Cerrar"
          >
            <X size={16} />
          </button>
        </motion.div>
      )}
    </AnimatePresence>
    </>,
    document.body
  );
}
