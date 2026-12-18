import { useState, useEffect, useRef, useMemo } from 'react';
import { createPortal } from 'react-dom';
import {
  X,
  Clock,
  Mic,
  MicOff,
  Settings2,
  Calendar as CalendarIcon,
  Repeat,
  Link2,
  PlusCircle,
  MapPin,
  ChevronDown,
  Search,
  Upload,
  Check,
  Trash2,
  Plus,
} from 'lucide-react';
import { motion, AnimatePresence } from 'framer-motion';
import { useAppStore, isTaskCompleted } from '../../store/useAppStore';
import { parseNaturalLanguage } from '../../utils/nlp';
import type { AlertDef } from '../../models/Task';
import { CustomSelect } from '../ui/CustomSelect';
import { ConfirmModal } from '../ui/ConfirmModal';
import {
  formatLocalDateInput,
  getCurrencySymbol,
  isSystemPreferenceList,
  normalizePriority,
  parseLocalDateInput,
} from '../../utils/dateUtils';
import { uploadTaskImage } from '../../utils/imageUpload';
import './TaskDrawer.css';

const API_BASE = import.meta.env.VITE_API_URL || (import.meta.env.PROD ? '' : 'http://localhost:3001');

interface TaskDrawerProps {
  isOpen: boolean;
  onClose: () => void;
  defaultCategoryId?: string;
  defaultSectionId?: string;
  taskId?: string;
}

export function TaskDrawer({ isOpen, onClose, defaultCategoryId, defaultSectionId, taskId }: TaskDrawerProps) {
  const addTask = useAppStore((state) => state.addTask);
  const updateTask = useAppStore((state) => state.updateTask);
  const toggleTask = useAppStore((state) => state.toggleTask);
  const deleteTask = useAppStore((state) => state.deleteTask);
  const addSubtask = useAppStore((state) => state.addSubtask);
  const cycles = useAppStore((state) => state.cycles);
  const lists = useAppStore((state) => state.lists);
  const listSections = useAppStore((state) => state.listSections);
  const allTasks = useAppStore((state) => state.tasks);
  const token = useAppStore((state) => state.token);
  const currency = useAppStore((state) => state.currency);

  const visibleLists = useMemo(
    () => (lists || []).filter((l) => !l.deleted_at && !isSystemPreferenceList(l.id) && !l.isFolder),
    [lists]
  );
  const activeCycles = useMemo(() => (cycles || []).filter((c) => !c.deleted_at), [cycles]);

  const [title, setTitle] = useState('');
  const [notes, setNotes] = useState('');
  const [cycleId, setCycleId] = useState<string | undefined>(undefined);
  const [dueDate, setDueDate] = useState<Date>(new Date());
  const [category, setCategory] = useState(defaultCategoryId || 'inbox');
  const [type, setType] = useState<'task' | 'log'>('task');
  const [alerts, setAlerts] = useState<AlertDef[]>([]);
  const [isListening, setIsListening] = useState(false);
  const [blockedBy, setBlockedBy] = useState<string[]>([]);
  const [sectionId, setSectionId] = useState<string | undefined>(defaultSectionId);
  const [cardTimeOpen, setCardTimeOpen] = useState(true);
  const [cardRepeatOpen, setCardRepeatOpen] = useState(true);
  const [cardReqOpen, setCardReqOpen] = useState(true);
  const [cardDetailsOpen, setCardDetailsOpen] = useState(true);
  const [cardFinanceOpen, setCardFinanceOpen] = useState(true);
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

  const [showInlineInput, setShowInlineInput] = useState(false);
  const [inlineInputValue, setInlineInputValue] = useState('');
  const [newSubtaskTitle, setNewSubtaskTitle] = useState('');
  const [isConfirmOpen, setIsConfirmOpen] = useState(false);
  const [confirmProps, setConfirmProps] = useState({ title: '', message: '', onConfirm: () => {} });
  const [toast, setToast] = useState<string | null>(null);
  const [isUploadingImage, setIsUploadingImage] = useState(false);

  const showAlert = (msg: string) => {
    setToast(msg);
    setTimeout(() => setToast(null), 3000);
  };

  const [searchResults, setSearchResults] = useState<{ lat: string; lon: string; display_name: string }[]>([]);
  const [isSearching, setIsSearching] = useState(false);
  const [image, setImage] = useState('');

  // Finance Fields
  const [isDetailed, setIsDetailed] = useState(false);
  const [price, setPrice] = useState<number | undefined>(undefined);
  const [quantity, setQuantity] = useState<number>(1);
  const [brand, setBrand] = useState('');
  const [duration, setDuration] = useState<number | ''>('');

  const [suggestedChips, setSuggestedChips] = useState<
    { type: 'time' | 'date' | 'cycle' | 'priority' | 'category'; label: string }[]
  >([]);

  // Track user manual overrides so typing in title doesn't clobber explicit choices
  const manualOverridesRef = useRef({
    date: false,
    cycle: false,
    priority: false,
    category: false,
  });

  const task = taskId ? allTasks[taskId] : undefined;

  const subtasks = useMemo(
    () => (taskId ? Object.values(allTasks).filter((t) => t.parentId === taskId && !t.deleted_at) : []),
    [allTasks, taskId]
  );

  useEffect(() => {
    if (!isOpen) return;
    manualOverridesRef.current = { date: false, cycle: false, priority: false, category: false };
    setNewSubtaskTitle('');

    if (task) {
      setTitle(task.title || '');
      setNotes(task.description || '');
      setCycleId(task.cycle_id || undefined);
      setDueDate(task.dueDate ? new Date(task.dueDate) : new Date());
      setCategory(task.categoryId || 'inbox');
      setType(task.type || 'task');
      setAlerts(task.alerts || []);
      setBlockedBy(task.blockedBy || []);
      setSectionId(task.sectionId || undefined);
      setFlagged(Boolean(task.flagged));
      setPriority(normalizePriority(task.priority));
      setLocationName(task.locationName || '');
      setHasLocationAlert(Boolean(task.location));
      setLocationLat(task.location ? task.location.lat : null);
      setLocationLng(task.location ? task.location.lng : null);
      setLocationRadius(task.location ? task.location.radius : 100);
      setLocationAddress(task.location ? task.location.address : '');

      if (task.location) {
        const homeVal = localStorage.getItem('home_location');
        const workVal = localStorage.getItem('work_location');
        const home = homeVal ? JSON.parse(homeVal) : null;
        const work = workVal ? JSON.parse(workVal) : null;
        const isHome =
          home && Math.abs(task.location.lat - home.lat) < 0.0001 && Math.abs(task.location.lng - home.lng) < 0.0001;
        const isWork =
          work && Math.abs(task.location.lat - work.lat) < 0.0001 && Math.abs(task.location.lng - work.lng) < 0.0001;

        if (isHome) setSelectedPreset('home');
        else if (isWork) setSelectedPreset('work');
        else setSelectedPreset('custom');
      } else {
        setSelectedPreset('current');
      }

      setUrl(task.url || '');
      setImage(task.image || '');
      setIsDetailed(Boolean(task.isDetailed));
      setPrice(task.price !== undefined ? task.price : undefined);
      setQuantity(task.quantity !== undefined ? task.quantity : 1);
      setBrand(task.brand || '');
      setDuration(task.duration || '');
      setHasDate(Boolean(task.dueDate));
      setHasTime(Boolean(task.alerts?.some((a) => a.type === 'at_time')));

      setCardTimeOpen(Boolean(task.dueDate || task.alerts?.some((a) => a.type === 'at_time')));
      setCardRepeatOpen(Boolean(task.cycle_id || task.sectionId || task.locationName || task.location));
      setCardReqOpen(Boolean(task.blockedBy && task.blockedBy.length > 0));
      setCardDetailsOpen(normalizePriority(task.priority) !== 'none' || Boolean(task.flagged || task.url || task.image));
      setCardFinanceOpen(Boolean(task.isDetailed));
    } else {
      setTitle('');
      setNotes('');
      setCategory(defaultCategoryId || 'inbox');
      setSectionId(defaultSectionId);
      setCycleId(undefined);
      setDueDate(new Date());
      setType('task');
      setAlerts([]);
      setBlockedBy([]);
      setFlagged(false);
      setPriority('none');
      setLocationName('');
      setHasLocationAlert(false);
      setLocationLat(null);
      setLocationLng(null);
      setLocationRadius(100);
      setLocationAddress('');
      setUrl('');
      setImage('');
      setIsDetailed(false);
      setPrice(undefined);
      setQuantity(1);
      setBrand('');
      setDuration('');
      setHasDate(false);
      setHasTime(false);
      setCardTimeOpen(true);
      setCardRepeatOpen(true);
      setCardReqOpen(true);
      setCardDetailsOpen(true);
      setCardFinanceOpen(true);
    }
  }, [isOpen, taskId, task, defaultCategoryId, defaultSectionId]);

  const drawerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!isOpen) return;
    const handlePointerDown = (e: PointerEvent) => {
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
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
      if (previousActiveElement && typeof previousActiveElement.focus === 'function') {
        previousActiveElement.focus();
      }
    };
  }, [isOpen, onClose]);

  const availableTasks = useMemo(
    () =>
      Object.values(allTasks).filter(
        (t) => t.id !== taskId && t.status === 'pending' && !t.deleted_at
      ),
    [allTasks, taskId]
  );

  // Real-time NLP chips & auto-fill (only for new tasks, respecting manual overrides)
  useEffect(() => {
    if (!isOpen) return;
    if (!title) {
      setSuggestedChips([]);
      return;
    }

    const nlp = parseNaturalLanguage(title);
    const newChips: { type: 'time' | 'date' | 'cycle' | 'priority' | 'category'; label: string }[] = [];

    if (nlp.times.length > 0) {
      if (!taskId) {
        setAlerts((prev) => {
          const toAdd = nlp.times
            .filter((t) => !prev.some((a) => a.time === t))
            .map((t, idx) => ({ id: `alert_${Date.now()}_${idx}_${t}`, type: 'at_time' as const, time: t }));
          return toAdd.length > 0 ? [...prev, ...toAdd] : prev;
        });
        setHasTime(true);
      }
      nlp.times.forEach((t) => newChips.push({ type: 'time', label: `⏰ ${t}` }));
    }

    if (nlp.suggestedDueDate) {
      if (!taskId && !manualOverridesRef.current.date) {
        setDueDate(nlp.suggestedDueDate);
        setHasDate(true);
      }
      newChips.push({ type: 'date', label: `📅 ${nlp.suggestedDueDate.toLocaleDateString()}` });
    }

    if (nlp.suggestedCycleId) {
      if (!taskId && !manualOverridesRef.current.cycle) {
        setCycleId(nlp.suggestedCycleId);
      }
      const cName = activeCycles.find((c) => c.id === nlp.suggestedCycleId)?.name || 'Ciclo';
      newChips.push({ type: 'cycle', label: `🔄 ${cName}` });
    }

    if (nlp.suggestedPriority && nlp.suggestedPriority !== 'none') {
      if (!taskId && !manualOverridesRef.current.priority) {
        setPriority(nlp.suggestedPriority);
      }
      const prioLabel =
        nlp.suggestedPriority === 'high' ? '🚨 Alta' : nlp.suggestedPriority === 'medium' ? '⚡ Media' : '🔵 Baja';
      newChips.push({ type: 'priority', label: prioLabel });
    }

    if (nlp.suggestedCategory) {
      newChips.push({ type: 'category', label: `@${nlp.suggestedCategory}` });
      if (!taskId && !manualOverridesRef.current.category && !defaultCategoryId) {
        const matchedList = visibleLists.find(
          (l) =>
            l.name.toLowerCase() === nlp.suggestedCategory?.toLowerCase() ||
            l.id.toLowerCase() === nlp.suggestedCategory?.toLowerCase()
        );
        if (matchedList) setCategory(matchedList.id);
      }
    }

    setSuggestedChips(newChips);
  }, [title, isOpen, taskId, activeCycles, visibleLists, defaultCategoryId]);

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
          },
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
          },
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
      const res = await fetch(
        `https://nominatim.openstreetmap.org/search?format=json&q=${encodeURIComponent(searchQuery)}&limit=5`,
        { headers: { 'Accept-Language': 'es-ES,es;q=0.9' } }
      );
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
    setLocationLat(parseFloat(result.lat));
    setLocationLng(parseFloat(result.lon));
    setLocationAddress(result.display_name);
    setSearchResults([]);
    setSearchQuery('');
  };

  const handleImageFileSelect = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setIsUploadingImage(true);
    try {
      const uploadedUrl = await uploadTaskImage(file, token, API_BASE);
      setImage(uploadedUrl);
      showAlert('Imagen adjuntada');
    } catch (err: unknown) {
      showAlert(err instanceof Error ? err.message : 'Error al procesar la imagen');
    } finally {
      setIsUploadingImage(false);
      e.target.value = '';
    }
  };

  const handleSave = () => {
    if (!title.trim()) return;
    const finalBlockedBy = blockedBy.length > 0 ? blockedBy : undefined;

    const payload: any = {
      categoryId: category,
      type,
      title: title.trim(),
      description: notes || undefined,
      cycle_id: cycleId,
      blockedBy: finalBlockedBy,
      dueDate: hasDate ? dueDate.toISOString() : undefined,
      alerts,
      sectionId,
      url: url || undefined,
      flagged: flagged || undefined,
      priority: priority !== 'none' ? priority : undefined,
      locationName: locationName || undefined,
      location:
        hasLocationAlert && locationLat !== null && locationLng !== null
          ? { lat: locationLat, lng: locationLng, radius: locationRadius, address: locationAddress }
          : undefined,
      image: image || undefined,
      isDetailed,
      price: isDetailed && price !== undefined ? Number(price) : undefined,
      quantity: isDetailed && quantity !== undefined ? Number(quantity) : undefined,
      brand: isDetailed && brand ? brand : undefined,
      duration: duration !== '' ? Number(duration) : undefined,
    };

    if (taskId) {
      updateTask(taskId, payload);
    } else {
      addTask(payload);
    }

    onClose();
  };

  const removeAlert = (idToRemove: string) => {
    setAlerts((prev) => prev.filter((a) => a.id !== idToRemove));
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
      setTitle((prev) => (prev ? `${prev} ${transcript}` : transcript));
      setIsListening(false);
    };
    recognition.onerror = () => setIsListening(false);
    recognition.onend = () => setIsListening(false);
    recognition.start();
  };

  const selectedListObj = visibleLists.find((l) => l.id === category);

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
              layoutId={taskId ? 'task-card-shell-' + taskId : undefined}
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
              <div className="drawer-header" role="banner">
                <button
                  type="button"
                  className="cancel-btn"
                  onClick={onClose}
                  aria-label={taskId ? 'Cancelar edición' : 'Cancelar creación de tarea'}
                >
                  Cancelar
                </button>
                <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                  {taskId && (
                    <motion.div
                      layoutId={taskId ? 'task-status-' + taskId : undefined}
                      style={{
                        width: 14,
                        height: 14,
                        borderRadius: '50%',
                        background: task?.status === 'completed' ? 'var(--accent-primary)' : 'transparent',
                        border: '2px solid ' + (task?.status === 'completed' ? 'var(--accent-primary)' : 'var(--border-color)'),
                      }}
                    />
                  )}
                  <h3 id="drawer-title">{taskId ? 'Detalles de Tarea' : 'Nueva Tarea'}</h3>
                </div>
                <button
                  type="button"
                  className="save-btn"
                  onClick={handleSave}
                  disabled={!title.trim()}
                  aria-label={taskId ? 'Guardar cambios' : 'Guardar nueva tarea'}
                >
                  {taskId ? 'Aceptar' : 'Añadir'}
                </button>
              </div>

              <div className="drawer-content" role="form" aria-labelledby="drawer-title" style={{ overflowY: 'auto', padding: '16px' }}>
                <div className="input-group" style={{ marginBottom: '16px' }}>
                  <div style={{ display: 'flex', alignItems: 'center' }}>
                    <motion.input
                      layoutId={taskId ? 'task-title-' + taskId : undefined}
                      type="text"
                      className="title-input"
                      placeholder="Ej: Tomar pastillas mañana a las 5 y a las 8..."
                      value={title}
                      onChange={(e) => setTitle(e.target.value)}
                      autoFocus
                      aria-label="Título de la tarea con reconocimiento de horas"
                      style={{ flex: 1 }}
                    />
                    <button
                      type="button"
                      onClick={toggleListening}
                      aria-label="Dictar por voz"
                      style={{
                        background: 'none',
                        border: 'none',
                        color: isListening ? '#ff3b30' : 'var(--accent-primary)',
                        cursor: 'pointer',
                        padding: '0 16px',
                      }}
                    >
                      {isListening ? <MicOff size={20} className="pulse-anim" /> : <Mic size={20} />}
                    </button>
                  </div>
                  <textarea
                    className="notes-input"
                    placeholder="Notas adicionales..."
                    value={notes}
                    onChange={(e) => setNotes(e.target.value)}
                    rows={3}
                    aria-label="Notas de la tarea"
                  />
                </div>

                {suggestedChips.length > 0 && (
                  <div style={{ display: 'flex', gap: 'var(--space-8)', flexWrap: 'wrap', marginBottom: '16px' }}>
                    {suggestedChips.map((chip, idx) => (
                      <div
                        key={idx}
                        style={{
                          fontSize: '0.75rem',
                          background: 'var(--accent-glow)',
                          color: 'var(--accent-primary)',
                          padding: '4px 10px',
                          borderRadius: '12px',
                          display: 'flex',
                          alignItems: 'center',
                          gap: '4px',
                        }}
                      >
                        {chip.type === 'time' && <Clock size={12} />}
                        {chip.type === 'date' && <CalendarIcon size={12} />}
                        {chip.type === 'cycle' && <Repeat size={12} />}
                        {chip.label}
                      </div>
                    ))}
                  </div>
                )}

                {/* List and Type pickers */}
                <div className="details-group" style={{ marginBottom: '20px' }}>
                  <div className="detail-row" style={{ padding: '12px 0' }}>
                    <span className="detail-label">Mover a Lista</span>
                    <CustomSelect
                      className="detail-select"
                      value={category}
                      onChange={(val) => {
                        manualOverridesRef.current.category = true;
                        setCategory(val);
                      }}
                      options={[
                        ...visibleLists.map((list) => ({ value: list.id, label: list.name })),
                        { value: 'inbox', label: 'Bandeja de Entrada' },
                      ]}
                    />
                  </div>

                  <div className="divider"></div>

                  <div className="detail-row" style={{ padding: '12px 0' }}>
                    <span className="detail-label">Tipo de Recordatorio</span>
                    <CustomSelect
                      className="detail-select"
                      value={type}
                      onChange={(val) => setType(val as 'task' | 'log')}
                      options={[
                        { value: 'task', label: 'Acción (Checklist)' },
                        { value: 'log', label: 'Registro (Historial)' },
                      ]}
                    />
                  </div>
                </div>

                {/* Interactive Subtasks Card (when editing existing task) */}
                {taskId && (
                  <div className="section-card">
                    <div className="section-card-header" style={{ cursor: 'default' }}>
                      <span style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                        <PlusCircle size={16} color="var(--accent-primary)" />
                        Subtareas ({subtasks.filter((s) => isTaskCompleted(s)).length}/{subtasks.length})
                      </span>
                    </div>
                    <div className="section-card-content" style={{ gap: 8 }}>
                      {subtasks.map((sub) => {
                        const done = isTaskCompleted(sub);
                        return (
                          <div
                            key={sub.id}
                            style={{
                              display: 'flex',
                              alignItems: 'center',
                              gap: 10,
                              padding: '6px 8px',
                              borderRadius: 10,
                              background: 'var(--bg-surface)',
                              border: '1px solid var(--border-subtle)',
                            }}
                          >
                            <button
                              type="button"
                              onClick={() => toggleTask(sub.id)}
                              aria-label={done ? 'Marcar subtarea pendiente' : 'Completar subtarea'}
                              style={{
                                width: 20,
                                height: 20,
                                borderRadius: '50%',
                                border: done ? 'none' : '1.5px solid var(--border-color)',
                                background: done ? 'var(--accent-primary)' : 'transparent',
                                color: 'white',
                                display: 'flex',
                                alignItems: 'center',
                                justifyContent: 'center',
                                cursor: 'pointer',
                                flexShrink: 0,
                              }}
                            >
                              {done && <Check size={12} strokeWidth={3} />}
                            </button>
                            <span
                              style={{
                                flex: 1,
                                fontSize: '0.9rem',
                                color: done ? 'var(--text-tertiary)' : 'var(--text-primary)',
                                textDecoration: done ? 'line-through' : 'none',
                              }}
                            >
                              {sub.title}
                            </span>
                            <button
                              type="button"
                              onClick={() => deleteTask(sub.id)}
                              title="Eliminar subtarea"
                              style={{
                                background: 'transparent',
                                border: 'none',
                                color: 'var(--text-tertiary)',
                                cursor: 'pointer',
                                padding: 4,
                                display: 'flex',
                              }}
                            >
                              <Trash2 size={14} />
                            </button>
                          </div>
                        );
                      })}

                      <div style={{ display: 'flex', gap: 8, marginTop: 4 }} onPointerDown={(e) => e.stopPropagation()}>
                        <input
                          type="text"
                          value={newSubtaskTitle}
                          onChange={(e) => setNewSubtaskTitle(e.target.value)}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter' && newSubtaskTitle.trim()) {
                              e.preventDefault();
                              addSubtask(taskId, newSubtaskTitle.trim());
                              setNewSubtaskTitle('');
                            }
                          }}
                          placeholder="Añadir subtarea..."
                          style={{
                            flex: 1,
                            padding: '8px 12px',
                            borderRadius: 10,
                            border: '1px solid var(--border-subtle)',
                            background: 'var(--bg-surface)',
                            color: 'var(--text-primary)',
                            fontSize: '0.88rem',
                            outline: 'none',
                          }}
                        />
                        <button
                          type="button"
                          onClick={() => {
                            if (newSubtaskTitle.trim()) {
                              addSubtask(taskId, newSubtaskTitle.trim());
                              setNewSubtaskTitle('');
                            }
                          }}
                          disabled={!newSubtaskTitle.trim()}
                          style={{
                            padding: '8px 12px',
                            borderRadius: 10,
                            border: 'none',
                            background: newSubtaskTitle.trim() ? 'var(--accent-primary)' : 'var(--border-subtle)',
                            color: 'white',
                            cursor: newSubtaskTitle.trim() ? 'pointer' : 'not-allowed',
                            display: 'flex',
                            alignItems: 'center',
                            gap: 4,
                            fontWeight: 600,
                            fontSize: '0.84rem',
                          }}
                        >
                          <Plus size={15} /> Añadir
                        </button>
                      </div>
                    </div>
                  </div>
                )}

                {/* Card 1: Fecha y Horarios */}
                <div className="section-card">
                  <button type="button" className="section-card-header" onClick={() => setCardTimeOpen(!cardTimeOpen)}>
                    <span style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                      <CalendarIcon size={16} color="var(--accent-red)" />
                      Fecha y Horarios
                    </span>
                    <ChevronDown
                      size={18}
                      style={{ transform: cardTimeOpen ? 'rotate(180deg)' : 'none', transition: 'transform 0.2s' }}
                    />
                  </button>
                  <AnimatePresence>
                    {cardTimeOpen && (
                      <motion.div
                        initial={{ height: 0, opacity: 0 }}
                        animate={{ height: 'auto', opacity: 1 }}
                        exit={{ height: 0, opacity: 0 }}
                        transition={{ height: { duration: 0.3, ease: [0.22, 1, 0.36, 1] }, opacity: { duration: 0.2 } }}
                        style={{ overflow: 'hidden' }}
                      >
                        <div className="section-card-content">
                          <div className="detail-row" style={{ padding: '8px 0' }}>
                            <span className="detail-label">Fecha</span>
                            <label className="switch">
                              <input
                                type="checkbox"
                                checked={hasDate}
                                onChange={(e) => {
                                  manualOverridesRef.current.date = true;
                                  setHasDate(e.target.checked);
                                }}
                              />
                              <span className="slider round"></span>
                            </label>
                          </div>
                          {hasDate && (
                            <div className="detail-row" style={{ padding: '4px 0', marginTop: -8 }}>
                              <input
                                type="date"
                                className="detail-select"
                                value={formatLocalDateInput(dueDate)}
                                onChange={(e) => {
                                  if (!e.target.value) {
                                    manualOverridesRef.current.date = true;
                                    setHasDate(false);
                                    return;
                                  }
                                  const parsed = parseLocalDateInput(e.target.value);
                                  if (parsed) {
                                    manualOverridesRef.current.date = true;
                                    setDueDate(parsed);
                                  }
                                }}
                                style={{ width: '100%', textAlign: 'right' }}
                              />
                            </div>
                          )}

                          <div className="divider"></div>

                          <div className="detail-row" style={{ padding: '8px 0' }}>
                            <span className="detail-label">Hora</span>
                            <label className="switch">
                              <input
                                type="checkbox"
                                checked={hasTime}
                                onChange={(e) => {
                                  setHasTime(e.target.checked);
                                  if (e.target.checked && alerts.length === 0) {
                                    setAlerts([{ id: `alert_${Date.now()}`, type: 'at_time', time: '09:00' }]);
                                  }
                                }}
                              />
                              <span className="slider round"></span>
                            </label>
                          </div>
                          {hasTime && (
                            <div style={{ display: 'flex', flexDirection: 'column', gap: 8, paddingBottom: 8 }}>
                              {alerts.map((alert, idx) => (
                                <div key={alert.id || idx} style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
                                  <input
                                    type="time"
                                    className="detail-select"
                                    value={alert.time || '09:00'}
                                    onChange={(e) => {
                                      const newAlerts = [...alerts];
                                      newAlerts[idx] = { ...newAlerts[idx], time: e.target.value };
                                      setAlerts(newAlerts);
                                    }}
                                    style={{ flex: 1 }}
                                  />
                                  <button
                                    type="button"
                                    className="icon-btn"
                                    onClick={() => removeAlert(alert.id)}
                                    style={{ background: 'var(--bg-surface)' }}
                                  >
                                    <X size={16} color="var(--text-tertiary)" />
                                  </button>
                                </div>
                              ))}
                              <button
                                type="button"
                                className="add-alert-btn"
                                onClick={() =>
                                  setAlerts([...alerts, { id: `alert_${Date.now()}`, type: 'at_time', time: '12:00' }])
                                }
                                style={{
                                  display: 'flex',
                                  alignItems: 'center',
                                  gap: 8,
                                  color: 'var(--accent-primary)',
                                  background: 'transparent',
                                  border: 'none',
                                  cursor: 'pointer',
                                  padding: '8px 0',
                                  fontSize: '0.9rem',
                                }}
                              >
                                <PlusCircle size={16} /> Añadir hora
                              </button>
                            </div>
                          )}

                          {alerts.length > 0 && (
                            <>
                              <div className="divider"></div>
                              <div style={{ padding: '8px 0' }}>
                                <span className="detail-label" style={{ fontSize: '0.8rem', color: 'var(--text-secondary)' }}>
                                  Alertas configuradas
                                </span>
                                <div className="chips-container" style={{ marginTop: 8 }}>
                                  <AnimatePresence>
                                    {alerts.map((alert) => (
                                      <motion.div
                                        key={alert.id}
                                        initial={{ opacity: 0, scale: 0.8 }}
                                        animate={{ opacity: 1, scale: 1 }}
                                        exit={{ opacity: 0, scale: 0.5 }}
                                        className="alert-chip"
                                      >
                                        <Clock size={14} />
                                        <span>{alert.time || `-${alert.offsetMinutes}m`}</span>
                                        <button type="button" className="chip-remove" onClick={() => removeAlert(alert.id)}>
                                          <X size={14} />
                                        </button>
                                      </motion.div>
                                    ))}
                                  </AnimatePresence>
                                </div>
                              </div>
                            </>
                          )}
                        </div>
                      </motion.div>
                    )}
                  </AnimatePresence>
                </div>

                {/* Card 2: Repetición y Ubicación */}
                <div className="section-card">
                  <button type="button" className="section-card-header" onClick={() => setCardRepeatOpen(!cardRepeatOpen)}>
                    <span style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                      <Repeat size={16} color="var(--accent-green)" />
                      Repetición y Ubicación
                    </span>
                    <ChevronDown
                      size={18}
                      style={{ transform: cardRepeatOpen ? 'rotate(180deg)' : 'none', transition: 'transform 0.2s' }}
                    />
                  </button>
                  <AnimatePresence>
                    {cardRepeatOpen && (
                      <motion.div
                        initial={{ height: 0, opacity: 0 }}
                        animate={{ height: 'auto', opacity: 1 }}
                        exit={{ height: 0, opacity: 0 }}
                        transition={{ height: { duration: 0.3, ease: [0.22, 1, 0.36, 1] }, opacity: { duration: 0.2 } }}
                        style={{ overflow: 'hidden' }}
                      >
                        <div className="section-card-content">
                          <div className="detail-row" style={{ padding: '8px 0' }}>
                            <span className="detail-label">Repetir (Ciclo)</span>
                            <CustomSelect
                              className="detail-select"
                              value={cycleId || ''}
                              onChange={(val) => {
                                manualOverridesRef.current.cycle = true;
                                setCycleId(val || undefined);
                              }}
                              options={[
                                { value: '', label: 'Nunca' },
                                ...activeCycles.map((c) => ({ value: c.id, label: c.name })),
                              ]}
                            />
                          </div>

                          <div className="divider"></div>

                          <div className="detail-row" style={{ padding: '8px 0' }}>
                            <span className="detail-label">Sección de Lista</span>
                            <CustomSelect
                              className="detail-select"
                              value={sectionId || ''}
                              onChange={(val) => {
                                if (val === 'new') {
                                  setShowInlineInput(true);
                                  setInlineInputValue('');
                                } else {
                                  setSectionId(val || undefined);
                                }
                              }}
                              options={[
                                { value: '', label: 'Sin sección' },
                                { value: 'new', label: '+ Crear nueva sección...' },
                                ...(listSections || [])
                                  .filter((s) => s.listId === category && !s.deleted_at)
                                  .map((s) => ({ value: s.id, label: s.name })),
                              ]}
                            />
                          </div>

                          {showInlineInput && (
                            <div
                              style={{
                                marginTop: '4px',
                                padding: '12px',
                                background: 'var(--bg-elevated)',
                                borderRadius: '8px',
                                border: '1px solid var(--border-subtle)',
                                display: 'flex',
                                gap: '8px',
                                flexDirection: 'column',
                              }}
                            >
                              <span style={{ fontSize: '0.8rem', fontWeight: 500 }}>Nueva Sección</span>
                              <div style={{ display: 'flex', gap: '8px' }}>
                                <input
                                  autoFocus
                                  value={inlineInputValue}
                                  onChange={(e) => setInlineInputValue(e.target.value)}
                                  placeholder="Nombre de sección"
                                  style={{
                                    flex: 1,
                                    padding: '6px 12px',
                                    borderRadius: '6px',
                                    border: '1px solid var(--border-subtle)',
                                    fontSize: '0.9rem',
                                  }}
                                />
                                <button
                                  type="button"
                                  onClick={() => {
                                    if (inlineInputValue.trim()) {
                                      const newId = crypto.randomUUID();
                                      useAppStore.getState().addListSection({
                                        id: newId,
                                        listId: category,
                                        name: inlineInputValue.trim(),
                                      });
                                      setSectionId(newId);
                                      setShowInlineInput(false);
                                    }
                                  }}
                                  style={{
                                    background: 'var(--accent-primary)',
                                    color: 'white',
                                    border: 'none',
                                    borderRadius: '6px',
                                    padding: '6px 12px',
                                    fontWeight: 600,
                                    cursor: 'pointer',
                                  }}
                                >
                                  Guardar
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setShowInlineInput(false)}
                                  style={{
                                    background: 'transparent',
                                    color: 'var(--text-secondary)',
                                    border: 'none',
                                    padding: '6px 8px',
                                    cursor: 'pointer',
                                  }}
                                >
                                  Cancelar
                                </button>
                              </div>
                            </div>
                          )}

                          <div className="divider"></div>

                          <div className="detail-row" style={{ padding: '8px 0' }}>
                            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                              <MapPin size={18} color="var(--accent-blue)" />
                              <span className="detail-label" style={{ marginBottom: 0 }}>
                                Información de Ubicación
                              </span>
                            </div>
                            <label className="switch">
                              <input
                                type="checkbox"
                                checked={Boolean(locationName)}
                                onChange={(e) => setLocationName(e.target.checked ? 'Dirección actual' : '')}
                              />
                              <span className="slider round"></span>
                            </label>
                          </div>
                          {Boolean(locationName) && (
                            <div className="detail-row" style={{ padding: '4px 0', marginTop: -8 }}>
                              <input
                                type="text"
                                className="detail-select"
                                placeholder="Escribe la dirección, URL de Google Maps, etc..."
                                value={locationName === 'Dirección actual' ? '' : locationName}
                                onChange={(e) => setLocationName(e.target.value)}
                                style={{ width: '100%', textAlign: 'right', borderBottom: '1px solid var(--border-subtle)' }}
                              />
                            </div>
                          )}

                          <div className="divider"></div>

                          <div className="detail-row" style={{ padding: '8px 0' }}>
                            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                              <Clock size={18} color="var(--accent-red)" />
                              <span className="detail-label" style={{ marginBottom: 0 }}>
                                Aviso al Llegar (Geocerca)
                              </span>
                            </div>
                            <label className="switch">
                              <input
                                type="checkbox"
                                checked={hasLocationAlert}
                                onChange={(e) => {
                                  setHasLocationAlert(e.target.checked);
                                  if (e.target.checked && locationLat === null) {
                                    selectPresetLocation('current');
                                  }
                                }}
                              />
                              <span className="slider round"></span>
                            </label>
                          </div>
                          {hasLocationAlert && (
                            <div
                              style={{
                                display: 'flex',
                                flexDirection: 'column',
                                gap: 12,
                                padding: '12px',
                                background: 'var(--bg-surface)',
                                borderRadius: 8,
                                marginTop: -4,
                                border: '1px solid var(--border-subtle)',
                                flexShrink: 0,
                              }}
                            >
                              <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                                {(
                                  [
                                    { id: 'current', label: '📍 Actual' },
                                    { id: 'home', label: '🏠 Casa' },
                                    { id: 'work', label: '💼 Trabajo' },
                                  ] as const
                                ).map((p) => (
                                  <button
                                    key={p.id}
                                    type="button"
                                    onClick={() => selectPresetLocation(p.id)}
                                    style={{
                                      flex: 1,
                                      minWidth: '70px',
                                      padding: '6px 4px',
                                      fontSize: '0.75rem',
                                      borderRadius: 6,
                                      cursor: 'pointer',
                                      border: '1px solid var(--border-subtle)',
                                      background: selectedPreset === p.id ? 'var(--accent-glow)' : 'transparent',
                                      color: selectedPreset === p.id ? 'var(--accent-primary)' : 'var(--text-secondary)',
                                      fontWeight: selectedPreset === p.id ? 600 : 400,
                                    }}
                                  >
                                    {p.label}
                                  </button>
                                ))}
                                <button
                                  type="button"
                                  onClick={() => setSelectedPreset('custom')}
                                  style={{
                                    flex: 1,
                                    minWidth: '70px',
                                    padding: '6px 4px',
                                    fontSize: '0.75rem',
                                    borderRadius: 6,
                                    cursor: 'pointer',
                                    border: '1px solid var(--border-subtle)',
                                    background: selectedPreset === 'custom' ? 'var(--accent-glow)' : 'transparent',
                                    color: selectedPreset === 'custom' ? 'var(--accent-primary)' : 'var(--text-secondary)',
                                    fontWeight: selectedPreset === 'custom' ? 600 : 400,
                                  }}
                                >
                                  🔍 Buscar
                                </button>
                              </div>

                              {selectedPreset === 'custom' && (
                                <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                                  <div style={{ display: 'flex', gap: 6 }}>
                                    <input
                                      type="text"
                                      className="detail-select"
                                      placeholder="Buscar dirección (ej: Mercadona, Sol, etc.)"
                                      value={searchQuery}
                                      onChange={(e) => setSearchQuery(e.target.value)}
                                      onKeyDown={(e) => {
                                        if (e.key === 'Enter') {
                                          e.preventDefault();
                                          handleAddressSearch();
                                        }
                                      }}
                                      style={{ flex: 1, padding: 6, borderRadius: 6, border: '1px solid var(--border-subtle)', background: 'transparent' }}
                                    />
                                    <button
                                      type="button"
                                      onClick={handleAddressSearch}
                                      disabled={isSearching}
                                      style={{
                                        padding: '6px 12px',
                                        borderRadius: 6,
                                        background: 'var(--accent-glow)',
                                        color: 'var(--accent-primary)',
                                        border: 'none',
                                        cursor: 'pointer',
                                        display: 'flex',
                                        alignItems: 'center',
                                        justifyContent: 'center',
                                      }}
                                    >
                                      {isSearching ? '...' : <Search size={14} />}
                                    </button>
                                  </div>

                                  {searchResults.length > 0 && (
                                    <div
                                      style={{
                                        background: 'var(--bg-base)',
                                        border: '1px solid var(--border-subtle)',
                                        borderRadius: 6,
                                        overflow: 'hidden',
                                        display: 'flex',
                                        flexDirection: 'column',
                                        maxHeight: '150px',
                                        overflowY: 'auto',
                                      }}
                                    >
                                      {searchResults.map((res, idx) => (
                                        <button
                                          key={idx}
                                          type="button"
                                          onClick={() => handleSelectSearchResult(res)}
                                          style={{
                                            width: '100%',
                                            textAlign: 'left',
                                            padding: '8px 12px',
                                            background: 'transparent',
                                            border: 'none',
                                            borderBottom: idx < searchResults.length - 1 ? '1px solid var(--border-subtle)' : 'none',
                                            color: 'var(--text-primary)',
                                            fontSize: '0.8rem',
                                            cursor: 'pointer',
                                            overflow: 'hidden',
                                            textOverflow: 'ellipsis',
                                            whiteSpace: 'nowrap',
                                          }}
                                        >
                                          {res.display_name}
                                        </button>
                                      ))}
                                    </div>
                                  )}
                                </div>
                              )}

                              {locationLat !== null && locationLng !== null && (
                                <div style={{ display: 'flex', flexDirection: 'column', gap: 6, fontSize: '0.8rem', borderTop: '1px solid var(--border-subtle)', paddingTop: 8 }}>
                                  <div style={{ color: 'var(--text-primary)', fontWeight: 500, display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 8 }}>
                                    <span style={{ fontSize: '0.8rem', overflow: 'hidden', textOverflow: 'ellipsis', display: '-webkit-box', WebkitLineClamp: 2, WebkitBoxOrient: 'vertical', lineHeight: 1.2 }}>
                                      {locationAddress || 'Ubicación seleccionada'}
                                    </span>

                                    {(selectedPreset === 'current' || selectedPreset === 'custom') && (
                                      <div style={{ display: 'flex', gap: 4 }}>
                                        <button
                                          type="button"
                                          onClick={() => {
                                            saveHomeLocation({ lat: locationLat, lng: locationLng, address: locationAddress || 'Casa' });
                                            showAlert('Ubicación guardada como Casa');
                                          }}
                                          style={{ fontSize: '0.7rem', padding: '2px 6px', borderRadius: 4, background: 'var(--bg-base)', border: '1px solid var(--border-subtle)', color: 'var(--text-secondary)', cursor: 'pointer' }}
                                        >
                                          Guardar Casa
                                        </button>
                                        <button
                                          type="button"
                                          onClick={() => {
                                            saveWorkLocation({ lat: locationLat, lng: locationLng, address: locationAddress || 'Trabajo' });
                                            showAlert('Ubicación guardada como Trabajo');
                                          }}
                                          style={{ fontSize: '0.7rem', padding: '2px 6px', borderRadius: 4, background: 'var(--bg-base)', border: '1px solid var(--border-subtle)', color: 'var(--text-secondary)', cursor: 'pointer' }}
                                        >
                                          Guardar Trab.
                                        </button>
                                      </div>
                                    )}
                                  </div>

                                  <div style={{ display: 'flex', gap: 12, color: 'var(--text-tertiary)', fontSize: '0.75rem' }}>
                                    <span>Lat: {locationLat.toFixed(5)}</span>
                                    <span>Lng: {locationLng.toFixed(5)}</span>
                                  </div>

                                  <div className="detail-row" style={{ padding: '4px 0', justifyContent: 'space-between', marginTop: 4 }}>
                                    <span style={{ fontSize: '0.8rem', color: 'var(--text-secondary)' }}>Radio de aviso</span>
                                    <select
                                      className="detail-select"
                                      value={locationRadius}
                                      onChange={(e) => setLocationRadius(Number(e.target.value))}
                                      style={{ width: 'auto', border: 'none', background: 'transparent', paddingRight: 4 }}
                                    >
                                      <option value={100}>100 metros</option>
                                      <option value={250}>250 metros</option>
                                      <option value={500}>500 metros</option>
                                      <option value={1000}>1 kilómetro</option>
                                    </select>
                                  </div>
                                </div>
                              )}
                            </div>
                          )}
                        </div>
                      </motion.div>
                    )}
                  </AnimatePresence>
                </div>

                {/* Card 3: Requisitos */}
                <div className="section-card">
                  <button type="button" className="section-card-header" onClick={() => setCardReqOpen(!cardReqOpen)}>
                    <span style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                      <Link2 size={16} color="var(--accent-orange)" />
                      Requisitos / Dependencias
                    </span>
                    <ChevronDown
                      size={18}
                      style={{ transform: cardReqOpen ? 'rotate(180deg)' : 'none', transition: 'transform 0.2s' }}
                    />
                  </button>
                  <AnimatePresence>
                    {cardReqOpen && (
                      <motion.div
                        initial={{ height: 0, opacity: 0 }}
                        animate={{ height: 'auto', opacity: 1 }}
                        exit={{ height: 0, opacity: 0 }}
                        transition={{ height: { duration: 0.3, ease: [0.22, 1, 0.36, 1] }, opacity: { duration: 0.2 } }}
                        style={{ overflow: 'hidden' }}
                      >
                        <div className="section-card-content">
                          <p style={{ fontSize: '0.8rem', color: 'var(--text-secondary)', margin: '4px 0 8px 0', lineHeight: 1.3 }}>
                            Esta tarea estará bloqueada y no se podrá marcar como completada hasta que se finalicen primero los requisitos seleccionados abajo:
                          </p>

                          {blockedBy.length > 0 && (
                            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, marginBottom: 8 }}>
                              {blockedBy.map((tId) => {
                                const bTask = availableTasks.find((t) => t.id === tId);
                                if (!bTask) return null;
                                return (
                                  <div
                                    key={tId}
                                    style={{
                                      display: 'flex',
                                      alignItems: 'center',
                                      gap: 4,
                                      background: 'var(--bg-surface)',
                                      padding: '4px 10px',
                                      borderRadius: 16,
                                      fontSize: '0.85rem',
                                      border: '1px solid var(--border-subtle)',
                                    }}
                                  >
                                    <span>{bTask.title}</span>
                                    <button
                                      type="button"
                                      className="chip-remove"
                                      onClick={() => setBlockedBy(blockedBy.filter((id) => id !== tId))}
                                      style={{ background: 'none', border: 'none', color: 'var(--text-tertiary)', cursor: 'pointer', padding: 2 }}
                                    >
                                      <X size={14} />
                                    </button>
                                  </div>
                                );
                              })}
                            </div>
                          )}

                          <CustomSelect
                            className="detail-select"
                            value=""
                            onChange={(val) => {
                              if (val && !blockedBy.includes(val)) {
                                setBlockedBy([...blockedBy, val]);
                              }
                            }}
                            placeholder="+ Añadir tarea bloqueadora (requisito)..."
                            options={[
                              { value: '', label: '+ Añadir tarea bloqueadora (requisito)...' },
                              ...availableTasks.filter((t) => !blockedBy.includes(t.id)).map((t) => ({ value: t.id, label: t.title })),
                            ]}
                          />
                        </div>
                      </motion.div>
                    )}
                  </AnimatePresence>
                </div>

                {/* Card 4: Detalles Adicionales */}
                <div className="section-card">
                  <button type="button" className="section-card-header" onClick={() => setCardDetailsOpen(!cardDetailsOpen)}>
                    <span style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                      <Settings2 size={16} color="var(--text-secondary)" />
                      Detalles Adicionales
                    </span>
                    <ChevronDown
                      size={18}
                      style={{ transform: cardDetailsOpen ? 'rotate(180deg)' : 'none', transition: 'transform 0.2s' }}
                    />
                  </button>
                  <AnimatePresence>
                    {cardDetailsOpen && (
                      <motion.div
                        initial={{ height: 0, opacity: 0 }}
                        animate={{ height: 'auto', opacity: 1 }}
                        exit={{ height: 0, opacity: 0 }}
                        transition={{ height: { duration: 0.3, ease: [0.22, 1, 0.36, 1] }, opacity: { duration: 0.2 } }}
                        style={{ overflow: 'hidden' }}
                      >
                        <div className="section-card-content">
                          <div className="detail-row" style={{ padding: '8px 0' }}>
                            <span className="detail-label">Prioridad</span>
                            <CustomSelect
                              className="detail-select"
                              value={priority}
                              onChange={(val) => {
                                manualOverridesRef.current.priority = true;
                                setPriority(val as 'none' | 'low' | 'medium' | 'high');
                              }}
                              options={[
                                { value: 'none', label: 'Ninguna' },
                                { value: 'low', label: 'Baja' },
                                { value: 'medium', label: 'Media' },
                                { value: 'high', label: 'Alta' },
                              ]}
                            />
                          </div>

                          <div className="divider"></div>

                          <div className="detail-row" style={{ padding: '8px 0' }}>
                            <span className="detail-label">Destacado</span>
                            <label className="switch">
                              <input type="checkbox" checked={flagged} onChange={(e) => setFlagged(e.target.checked)} />
                              <span className="slider round"></span>
                            </label>
                          </div>

                          <div className="divider"></div>

                          <div className="detail-row" style={{ padding: '8px 0' }}>
                            <span className="detail-label">URL del enlace</span>
                            <input
                              type="url"
                              placeholder="https://example.com"
                              value={url}
                              onChange={(e) => setUrl(e.target.value)}
                              style={{ width: '60%', textAlign: 'right', border: 'none', background: 'transparent', outline: 'none', color: 'var(--text-secondary)' }}
                            />
                          </div>

                          <div className="divider"></div>

                          {/* Real Image Upload / URL */}
                          <div style={{ padding: '8px 0', display: 'flex', flexDirection: 'column', gap: 10 }}>
                            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
                              <span className="detail-label">Imagen adjunta</span>
                              <label
                                style={{
                                  display: 'inline-flex',
                                  alignItems: 'center',
                                  gap: 6,
                                  padding: '6px 12px',
                                  borderRadius: 10,
                                  background: 'var(--accent-glow)',
                                  color: 'var(--accent-primary)',
                                  fontSize: '0.82rem',
                                  fontWeight: 600,
                                  cursor: isUploadingImage ? 'wait' : 'pointer',
                                }}
                              >
                                <Upload size={14} />
                                {isUploadingImage ? 'Procesando...' : 'Subir archivo'}
                                <input
                                  type="file"
                                  accept="image/*"
                                  disabled={isUploadingImage}
                                  style={{ display: 'none' }}
                                  onChange={handleImageFileSelect}
                                />
                              </label>
                            </div>

                            <input
                              type="text"
                              className="detail-select"
                              placeholder="O pega URL de imagen..."
                              value={image.startsWith('data:') ? '' : image}
                              onChange={(e) => setImage(e.target.value)}
                              style={{ width: '100%', maxWidth: '100%', textAlign: 'left', border: '1px solid var(--border-subtle)' }}
                            />

                            {image && (
                              <div style={{ display: 'flex', alignItems: 'center', gap: 12, padding: 8, borderRadius: 10, background: 'var(--bg-surface)', border: '1px solid var(--border-subtle)' }}>
                                <img
                                  src={image}
                                  alt="Vista previa adjunta"
                                  style={{ width: 56, height: 56, objectFit: 'cover', borderRadius: 8, flexShrink: 0 }}
                                />
                                <span style={{ flex: 1, fontSize: '0.8rem', color: 'var(--text-secondary)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                                  {image.startsWith('data:') ? 'Imagen comprimida lista' : image}
                                </span>
                                <button
                                  type="button"
                                  onClick={() => setImage('')}
                                  style={{
                                    background: 'rgba(255, 59, 48, 0.12)',
                                    color: 'var(--accent-red)',
                                    border: 'none',
                                    borderRadius: 8,
                                    padding: '6px 10px',
                                    fontSize: '0.78rem',
                                    fontWeight: 600,
                                    cursor: 'pointer',
                                  }}
                                >
                                  Quitar
                                </button>
                              </div>
                            )}
                          </div>
                        </div>
                      </motion.div>
                    )}
                  </AnimatePresence>
                </div>

                {/* Card 5: Modo Financiero (Costes) */}
                {(category === 'inbox' || selectedListObj?.isFinancial) && (
                  <div className="section-card" style={{ marginBottom: '0' }}>
                    <button type="button" className="section-card-header" onClick={() => setCardFinanceOpen(!cardFinanceOpen)}>
                      <span style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                        <span style={{ fontSize: 14 }}>💰</span>
                        Modo Financiero (Costes)
                      </span>
                      <ChevronDown
                        size={18}
                        style={{ transform: cardFinanceOpen ? 'rotate(180deg)' : 'none', transition: 'transform 0.2s' }}
                      />
                    </button>
                    <AnimatePresence>
                      {cardFinanceOpen && (
                        <motion.div
                          initial={{ height: 0, opacity: 0 }}
                          animate={{ height: 'auto', opacity: 1 }}
                          exit={{ height: 0, opacity: 0 }}
                          transition={{ height: { duration: 0.3, ease: [0.22, 1, 0.36, 1] }, opacity: { duration: 0.2 } }}
                          style={{ overflow: 'hidden' }}
                        >
                          <div className="section-card-content">
                            <div className="detail-row" style={{ padding: '8px 0' }}>
                              <span className="detail-label">Habilitar Detalles</span>
                              <label className="switch">
                                <input type="checkbox" checked={isDetailed} onChange={(e) => setIsDetailed(e.target.checked)} />
                                <span className="slider round"></span>
                              </label>
                            </div>

                            {isDetailed && (
                              <>
                                <div className="divider"></div>
                                <div className="detail-row" style={{ padding: '8px 0' }}>
                                  <span className="detail-label">Precio/Unidad ({getCurrencySymbol(currency)})</span>
                                  <input
                                    type="number"
                                    step="0.01"
                                    min="0"
                                    placeholder="0.00"
                                    value={price ?? ''}
                                    onChange={(e) => setPrice(e.target.value === '' ? undefined : parseFloat(e.target.value))}
                                    style={{
                                      width: 90,
                                      textAlign: 'right',
                                      background: 'var(--bg-surface)',
                                      border: '1px solid var(--border-subtle)',
                                      borderRadius: 6,
                                      padding: '4px 8px',
                                      color: 'var(--text-primary)',
                                    }}
                                  />
                                </div>

                                <div className="divider"></div>
                                <div className="detail-row" style={{ padding: '8px 0' }}>
                                  <span className="detail-label">Cantidad</span>
                                  <input
                                    type="number"
                                    step="1"
                                    min="1"
                                    value={quantity}
                                    onChange={(e) => setQuantity(parseInt(e.target.value, 10) || 1)}
                                    style={{
                                      width: 90,
                                      textAlign: 'right',
                                      background: 'var(--bg-surface)',
                                      border: '1px solid var(--border-subtle)',
                                      borderRadius: 6,
                                      padding: '4px 8px',
                                      color: 'var(--text-primary)',
                                    }}
                                  />
                                </div>

                                <div className="divider"></div>
                                <div className="detail-row" style={{ padding: '8px 0' }}>
                                  <span className="detail-label">Marca sugerida</span>
                                  <input
                                    type="text"
                                    placeholder="Ej: Nestlé"
                                    value={brand}
                                    onChange={(e) => setBrand(e.target.value)}
                                    style={{
                                      width: 120,
                                      textAlign: 'right',
                                      background: 'var(--bg-surface)',
                                      border: '1px solid var(--border-subtle)',
                                      borderRadius: 6,
                                      padding: '4px 8px',
                                      color: 'var(--text-primary)',
                                    }}
                                  />
                                </div>
                              </>
                            )}
                          </div>
                        </motion.div>
                      )}
                    </AnimatePresence>
                  </div>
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
        onConfirm={() => {
          confirmProps.onConfirm();
          setIsConfirmOpen(false);
        }}
        onCancel={() => setIsConfirmOpen(false)}
      />
      <AnimatePresence>
        {toast && (
          <motion.div
            initial={{ opacity: 0, y: 50, x: '-50%', scale: 0.9 }}
            animate={{ opacity: 1, y: 0, x: '-50%', scale: 1 }}
            exit={{ opacity: 0, y: 20, x: '-50%', scale: 0.9 }}
            drag="x"
            dragConstraints={{ left: -100, right: 100 }}
            onDragEnd={(_, info) => {
              if (Math.abs(info.offset.x) > 50) setToast(null);
            }}
            style={{
              position: 'fixed',
              bottom: 'env(safe-area-inset-bottom, 24px)',
              left: '50%',
              background: 'var(--bg-elevated)',
              color: 'var(--text-primary)',
              padding: '12px 16px',
              borderRadius: '999px',
              boxShadow: '0 4px 12px rgba(0,0,0,0.15)',
              zIndex: 99999,
              fontWeight: 500,
              fontSize: '0.9rem',
              border: '1px solid var(--border-subtle)',
              display: 'flex',
              alignItems: 'center',
              gap: 12,
              justifyContent: 'space-between',
              minWidth: 260,
              boxSizing: 'border-box',
            }}
          >
            <span>{toast}</span>
            <button
              type="button"
              onClick={() => setToast(null)}
              style={{
                background: 'transparent',
                border: 'none',
                color: 'var(--text-tertiary)',
                cursor: 'pointer',
                display: 'flex',
                padding: 4,
              }}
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
