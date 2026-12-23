import React from 'react';
import { createPortal } from 'react-dom';
import { motion, AnimatePresence } from 'framer-motion';
import {
  RefreshCw,
  Download,
  Volume2,
  Smartphone,
  Moon,
  HelpCircle,
  Settings,
  BarChart,
  LogOut,
  Bell,
  UserPlus,
  Trash2,
  ShieldCheck,
  Share2,
  GraduationCap,
  Palmtree,
  Zap,
  Dumbbell
} from 'lucide-react';
import { useAppStore } from '../../../store/useAppStore';
import { SoundService } from '../../../services/SoundService';
import { HapticService } from '../../../services/HapticService';
import { syncManager } from '../../../sync/syncManager';
import { confirmDialog } from '../../ui/confirmDialog';
import { PushService, type PushStatus } from '../../../services/PushService';
import { usePromptStore } from '../../../store/usePromptStore';
import { useModalFocus } from '../../../hooks/useModalFocus';
import { insideHelen } from '../../../utils/embed';

interface UserProfileDropdownProps {
  isOpen: boolean;
  onClose: () => void;
  /** Rectángulo del botón de perfil, medido al abrir el menú. */
  anchorRect: DOMRect | null;
  user: { name: string; email: string };
  syncStatus: string;
  lastSyncedAt: number | null;
  soundEnabled: boolean;
  setSoundEnabled: (val: boolean) => void;
  hapticEnabled: boolean;
  setHapticEnabled: (val: boolean) => void;
  theme: string;
  toggleTheme: () => void;
  setIsListConfigOpen: (val: boolean) => void;
  setIsEditMode?: (val: boolean) => void;
  onOpenManageLists?: () => void;
  onSelectView: (view: string) => void;
}

export const UserProfileDropdown: React.FC<UserProfileDropdownProps> = ({
  isOpen,
  onClose,
  anchorRect,
  user,
  syncStatus,
  lastSyncedAt,
  soundEnabled,
  setSoundEnabled,
  hapticEnabled,
  setHapticEnabled,
  theme,
  toggleTheme,
  setIsListConfigOpen,
  setIsEditMode,
  onOpenManageLists,
  onSelectView
}) => {
  void setIsListConfigOpen;
  const isSystemTheme = useAppStore((state) => state.useSystemTheme);
  // Modo sin cuenta: no hay nada que sincronizar y «cerrar sesión» significa borrar los datos del dispositivo.
  const isGuest = useAppStore((state) => !state.token || state.token.startsWith('local_offline'));
  const displayName = useAppStore((state) => state.displayName);
  const setDisplayName = useAppStore((state) => state.setDisplayName);
  const activeMode = useAppStore((state) => state.activeMode || { mode: 'normal' });
  const setActiveMode = useAppStore((state) => state.setActiveMode);
  const editName = async () => {
    onClose(); // el menú se cierra: el diálogo no queda debajo de él
    const next = await usePromptStore.getState().openPrompt('¿Cómo quieres que te llamemos?', 'Tu nombre');
    if (next !== null) setDisplayName(next);
  };

  const [pushStatus, setPushStatus] = React.useState<PushStatus>('off');
  const [pushBusy, setPushBusy] = React.useState(false);
  const panelRef = React.useRef<HTMLDivElement>(null);
  useModalFocus(panelRef, isOpen, onClose);
  React.useEffect(() => {
    if (isOpen) PushService.status().then(setPushStatus);
  }, [isOpen]);
  if (!isOpen || typeof document === 'undefined') return null;

  const togglePush = async () => {
    if (pushBusy) return;
    if (pushStatus === 'unsupported' || pushStatus === 'denied') {
      window.dispatchEvent(new CustomEvent('show-toast', {
        detail: pushStatus === 'denied'
          ? 'Las notificaciones están bloqueadas: actívalas en los ajustes del navegador.'
          : 'En iPhone, añade la app a la pantalla de inicio y ábrela desde ahí para recibir avisos.',
      }));
      return;
    }
    setPushBusy(true);
    HapticService.selection();
    if (pushStatus === 'on') {
      await PushService.disable();
      window.dispatchEvent(new CustomEvent('show-toast', { detail: 'Avisos desactivados en este dispositivo' }));
    } else {
      const result = await PushService.enable();
      window.dispatchEvent(new CustomEvent('show-toast', {
        detail: result.ok ? 'Listo: un resumen al día y tus alertas con hora, aunque cierres la app' : result.reason,
      }));
    }
    setPushStatus(await PushService.status());
    setPushBusy(false);
  };

  const rect = anchorRect;
  const top = (rect?.bottom || 50) + 8;
  const left = Math.max(12, Math.min((typeof window !== 'undefined' ? window.innerWidth : 360) - 302, (rect?.right || 290) - 290));

  return createPortal(
    <AnimatePresence>
      <motion.div
        key="sidebar-backdrop"
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        exit={{ opacity: 0 }}
        style={{ position: 'fixed', inset: 0, zIndex: 99998, background: 'rgba(0, 0, 0, 0.28)', backdropFilter: 'blur(4px)' }}
        onClick={(e) => { e.stopPropagation(); onClose(); }}
      />
      <motion.div
        key="sidebar-dropdown"
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-label="Cuenta y ajustes"
        initial={{ opacity: 0, scale: 0.95, y: -10 }}
        animate={{ opacity: 1, scale: 1, y: 0 }}
        exit={{ opacity: 0, scale: 0.95, y: -10 }}
        transition={{ duration: 0.15 }}
        className="ios-dropdown-menu account-options"
        style={{
          position: 'fixed',
          top,
          left,
          width: 290,
          maxHeight: `calc(100dvh - ${top + 16}px)`,
          overflowY: 'auto',
          overscrollBehavior: 'contain',
          WebkitOverflowScrolling: 'touch',
          scrollbarWidth: 'none',
          zIndex: 99999,
          borderRadius: 14,
          padding: 6,
          background: 'var(--bg-elevated, #ffffff)',
          border: '1px solid var(--border-subtle, rgba(0,0,0,0.12))',
          boxShadow: '0 16px 40px rgba(0, 0, 0, 0.18), 0 2px 8px rgba(0, 0, 0, 0.06)'
        }}
        onClick={(e) => e.stopPropagation()}
        onWheel={(e) => e.stopPropagation()}
      >
        {/* Cuenta: el nombre se cambia tocándolo (se sincroniza entre dispositivos) */}
        <button
          type="button"
          onClick={editName}
          title="Cambiar el nombre con el que te saluda la app"
          style={{ display: 'block', width: '100%', textAlign: 'left', background: 'transparent', border: 'none', borderBottom: '1px solid var(--border-subtle)', padding: '10px 14px 8px', cursor: 'pointer', font: 'inherit', color: 'inherit' }}
        >
          <div style={{ display: 'flex', alignItems: 'baseline', gap: 8 }}>
            <span style={{ fontWeight: 600, fontSize: '0.92rem', color: 'var(--text-primary)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{user.name}</span>
            <span style={{ fontSize: '0.76rem', color: 'var(--accent-primary)', flexShrink: 0 }}>{displayName ? 'Cambiar' : 'Poner nombre'}</span>
          </div>
          <div style={{ fontSize: '0.76rem', color: 'var(--text-secondary)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{user.email}</div>
        </button>

        {/* Selector de Modo Estacional (Normal / Exámenes / Vacaciones) */}
        <div style={{ padding: '8px 10px', borderBottom: '1px solid var(--border-subtle)' }}>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 6 }}>
            <span style={{ fontSize: '0.70rem', fontWeight: 600, color: 'var(--text-tertiary)', textTransform: 'uppercase', letterSpacing: '0.04em' }}>
              Modo de ritmo
            </span>
            <span style={{ fontSize: '0.68rem', fontWeight: 500, color: activeMode.mode === 'examenes' ? '#ff9500' : activeMode.mode === 'vacaciones' ? '#34c759' : 'var(--text-secondary)' }}>
              {activeMode.mode === 'examenes' ? 'Foco académico' : activeMode.mode === 'vacaciones' ? 'Descanso activo' : 'Equilibrado'}
            </span>
          </div>
          <div style={{
            display: 'flex',
            background: 'var(--bg-base, rgba(0,0,0,0.06))',
            borderRadius: 8,
            padding: 2,
            gap: 2,
            border: '1px solid var(--border-subtle)'
          }}>
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                HapticService.selection();
                setActiveMode('normal');
              }}
              title="Modo Normal: Todas las rutinas y recordatorios activos"
              style={{
                flex: 1,
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                gap: 4,
                padding: '5px 4px',
                borderRadius: 6,
                border: 'none',
                background: activeMode.mode === 'normal' ? 'var(--bg-elevated, #ffffff)' : 'transparent',
                color: activeMode.mode === 'normal' ? 'var(--text-primary)' : 'var(--text-secondary)',
                boxShadow: activeMode.mode === 'normal' ? '0 1px 3px rgba(0,0,0,0.1)' : 'none',
                fontWeight: activeMode.mode === 'normal' ? 600 : 400,
                fontSize: '0.72rem',
                cursor: 'pointer',
                transition: 'all 0.15s ease'
              }}
            >
              <Zap size={12} color={activeMode.mode === 'normal' ? 'var(--accent-primary)' : 'currentColor'} />
              Normal
            </button>
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                HapticService.selection();
                setActiveMode('examenes', { reason: 'Convocatoria de exámenes y entregas' });
              }}
              title="Modo Exámenes: Prioriza entregas y TFG; silencia avisos domésticos no urgentes"
              style={{
                flex: 1,
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                gap: 4,
                padding: '5px 4px',
                borderRadius: 6,
                border: 'none',
                background: activeMode.mode === 'examenes' ? 'var(--bg-elevated, #ffffff)' : 'transparent',
                color: activeMode.mode === 'examenes' ? '#ff9500' : 'var(--text-secondary)',
                boxShadow: activeMode.mode === 'examenes' ? '0 1px 3px rgba(0,0,0,0.1)' : 'none',
                fontWeight: activeMode.mode === 'examenes' ? 600 : 400,
                fontSize: '0.72rem',
                cursor: 'pointer',
                transition: 'all 0.15s ease'
              }}
            >
              <GraduationCap size={12} color={activeMode.mode === 'examenes' ? '#ff9500' : 'currentColor'} />
              Exámenes
            </button>
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                HapticService.selection();
                setActiveMode('vacaciones', { reason: 'Vacaciones de descanso' });
              }}
              title="Modo Vacaciones: Pausa alertas académicas y mantiene hábitos personales ligeros"
              style={{
                flex: 1,
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                gap: 4,
                padding: '5px 4px',
                borderRadius: 6,
                border: 'none',
                background: activeMode.mode === 'vacaciones' ? 'var(--bg-elevated, #ffffff)' : 'transparent',
                color: activeMode.mode === 'vacaciones' ? '#34c759' : 'var(--text-secondary)',
                boxShadow: activeMode.mode === 'vacaciones' ? '0 1px 3px rgba(0,0,0,0.1)' : 'none',
                fontWeight: activeMode.mode === 'vacaciones' ? 600 : 400,
                fontSize: '0.72rem',
                cursor: 'pointer',
                transition: 'all 0.15s ease'
              }}
            >
              <Palmtree size={12} color={activeMode.mode === 'vacaciones' ? '#34c759' : 'currentColor'} />
              Vacaciones
            </button>
          </div>
        </div>

        {isGuest ? (
          <button
            className="ios-dropdown-item"
            onClick={(e) => {
              e.stopPropagation();
              HapticService.selection();
              onClose();
              // Se abre la pantalla de acceso sin tocar los datos: al crear la cuenta (o entrar en una),
              // lo que ya hay en este dispositivo se sube a ella (setToken no vacía el estado de un invitado).
              useAppStore.setState({ token: null });
            }}
            style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', width: '100%', cursor: 'pointer' }} type="button"
          >
            <span style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
              <UserPlus size={16} />
              Crear cuenta o iniciar sesión
            </span>
            <span style={{ fontSize: '0.72rem', color: 'var(--text-tertiary)' }}>Conserva tus datos</span>
          </button>
        ) : (
        <button
            className="ios-dropdown-item"
            onClick={(e) => {
              e.stopPropagation();
              HapticService.selection();
              syncManager.syncNow(true);
            }}
            style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', width: '100%', cursor: 'pointer' }} type="button"
          >
            <span style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
              <RefreshCw size={16} style={{ animation: syncStatus === 'syncing' ? 'spin-anim 1s linear infinite' : 'none' }} />
              Sincronizar ahora
            </span>
            <span style={{ fontSize: '0.72rem', color: 'var(--text-tertiary)' }}>
              {lastSyncedAt ? new Date(lastSyncedAt).toLocaleTimeString('es-ES', { hour: '2-digit', minute: '2-digit' }) : 'Pendiente'}
            </span>
          </button>
        )}
        {!isGuest && (
          <button
            className="ios-dropdown-item"
            onClick={(e) => { e.stopPropagation(); HapticService.selection(); window.dispatchEvent(new Event('open-security-sheet')); onClose(); }}
            style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', width: '100%', cursor: 'pointer' }} type="button"
          >
            <span style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
              <ShieldCheck size={16} /> Seguridad
            </span>
          </button>
        )}
        {!insideHelen && (
          <button
            className="ios-dropdown-item"
            onClick={(e) => {
              e.stopPropagation();
              localStorage.removeItem('pwa_prompt_dismissed');
              window.dispatchEvent(new Event('open-install-modal'));
              onClose();
            }}
            style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', width: '100%', cursor: 'pointer' }} type="button"
          >
            <span style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
              <Download size={16} /> Instalar como app
            </span>
          </button>
        )}
        <details className="context-details account-preferences"><summary>Preferencias de este dispositivo <span aria-hidden="true">›</span></summary><button
                        className="ios-dropdown-item"
                        onClick={(e) => { e.stopPropagation(); HapticService.selection(); const next = SoundService.toggleSound(); setSoundEnabled(next); }}
                        style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', width: '100%', cursor: 'pointer' }} role="switch" aria-checked={soundEnabled} type="button"
                      >
                        <span style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
                          <Volume2 size={16} /> Sonidos de la interfaz
                        </span>
                        <div style={{
                          width: '36px', height: '22px', borderRadius: '11px',
                          background: soundEnabled ? 'var(--accent-primary)' : 'rgba(120,120,128,0.3)',
                          position: 'relative', transition: 'background-color 0.2s ease', flexShrink: 0
                        }}>
                          <div style={{
                            width: '18px', height: '18px', borderRadius: '50%', background: '#ffffff',
                            position: 'absolute', top: '2px', left: '2px', transform: soundEnabled ? 'translateX(14px)' : 'translateX(0)',
                            transition: 'transform 0.2s cubic-bezier(0.16, 1, 0.3, 1)', boxShadow: '0 2px 4px rgba(0,0,0,0.2)'
                          }} />
                        </div>
                      </button>
              <button
                        className="ios-dropdown-item"
                        onClick={(e) => {
                          e.stopPropagation();
                          const next = HapticService.toggle();
                          setHapticEnabled(next);
                        }}
                        style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', width: '100%', cursor: 'pointer' }} role="switch" aria-checked={hapticEnabled} type="button"
                      >
                        <span style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
                          <Smartphone size={16} /> Vibración
                        </span>
                        <div style={{
                          width: '36px', height: '22px', borderRadius: '11px',
                          background: hapticEnabled ? 'var(--accent-primary)' : 'rgba(120,120,128,0.3)',
                          position: 'relative', transition: 'background-color 0.2s ease', flexShrink: 0
                        }}>
                          <div style={{
                            width: '18px', height: '18px', borderRadius: '50%', background: '#ffffff',
                            position: 'absolute', top: '2px', left: '2px', transform: hapticEnabled ? 'translateX(14px)' : 'translateX(0)',
                            transition: 'transform 0.2s cubic-bezier(0.16, 1, 0.3, 1)', boxShadow: '0 2px 4px rgba(0,0,0,0.2)'
                          }} />
                        </div>
                      </button>
              <button
                        className="ios-dropdown-item"
                        onClick={(e) => { e.stopPropagation(); HapticService.selection(); toggleTheme(); }}
                        style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', width: '100%', cursor: 'pointer' }} role="switch" aria-checked={theme === "dark"} type="button"
                      >
                        <span style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
                          <Moon size={16} /> Modo oscuro {isSystemTheme && <span className="theme-auto-badge" style={{ marginLeft: 4 }}>(auto)</span>}
                        </span>
                        <div style={{
                          width: '36px', height: '22px', borderRadius: '11px',
                          background: theme === 'dark' ? 'var(--accent-primary)' : 'rgba(120,120,128,0.3)',
                          position: 'relative', transition: 'background-color 0.2s ease', flexShrink: 0
                        }}>
                          <div style={{
                            width: '18px', height: '18px', borderRadius: '50%', background: '#ffffff',
                            position: 'absolute', top: '2px', left: '2px', transform: theme === 'dark' ? 'translateX(14px)' : 'translateX(0)',
                            transition: 'transform 0.2s cubic-bezier(0.16, 1, 0.3, 1)', boxShadow: '0 2px 4px rgba(0,0,0,0.2)'
                          }} />
                        </div>
                      </button>
              <button
                        className="ios-dropdown-item"
                        role="switch"
                        aria-checked={pushStatus === 'on'}
                        onClick={(e) => { e.stopPropagation(); togglePush(); }}
                        style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', width: '100%', cursor: 'pointer', opacity: pushBusy ? 0.6 : 1 }}
                        title={pushStatus === 'unsupported' ? 'En iPhone, añade la app a la pantalla de inicio para recibir avisos' : 'Un resumen al día y las alertas con hora, aunque cierres la app'} type="button"
                      >
                        <span style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
                          <Bell size={16} /> Avisos con la app cerrada
                        </span>
                        <div aria-hidden="true" style={{
                          width: '36px', height: '22px', borderRadius: '11px',
                          background: pushStatus === 'on' ? 'var(--accent-primary)' : 'rgba(120,120,128,0.3)',
                          position: 'relative', transition: 'background-color 0.2s ease', flexShrink: 0,
                          opacity: pushStatus === 'unsupported' || pushStatus === 'denied' ? 0.45 : 1
                        }}>
                          <div style={{
                            width: '18px', height: '18px', borderRadius: '50%', background: '#ffffff',
                            position: 'absolute', top: '2px', left: '2px', transform: pushStatus === 'on' ? 'translateX(14px)' : 'translateX(0)',
                            transition: 'transform 0.2s cubic-bezier(0.16, 1, 0.3, 1)', boxShadow: '0 2px 4px rgba(0,0,0,0.2)'
                          }} />
                        </div>
                      </button>
                      {pushStatus === 'on' && (
                        <button
                          className="ios-dropdown-item"
                          onClick={async (e) => {
                            e.stopPropagation();
                            window.dispatchEvent(new CustomEvent('show-toast', { detail: 'Enviando aviso de prueba...' }));
                            const res = await PushService.test();
                            window.dispatchEvent(new CustomEvent('show-toast', {
                              detail: res.ok ? '🔔 Aviso de prueba enviado con éxito' : (res.reason || 'Error al enviar prueba')
                            }));
                          }}
                          style={{ display: 'flex', alignItems: 'center', gap: '12px', fontSize: '0.85rem', color: 'var(--accent-primary)', paddingLeft: '40px', cursor: 'pointer' }}
                          type="button"
                        >
                          <span>🔔 Enviar aviso de prueba ahora</span>
                        </button>
                      )}
                    </details>
        {/* Included in device preferences disclosure above. */}
        {/* Included in device preferences disclosure above. */}
        <button
          className="ios-dropdown-item"
          data-testid="profile-item-shortcuts"
          onClick={(e) => { e.stopPropagation(); window.dispatchEvent(new Event('open-shortcuts-modal')); onClose(); }}
          style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', width: '100%', cursor: 'pointer' }} type="button"
        >
          <span style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
            <HelpCircle size={16} /> Atajos de teclado
          </span>
          <kbd style={{ background: 'var(--bg-elevated)', border: '1px solid var(--border-color)', borderRadius: 4, padding: '2px 6px', fontSize: '0.75rem', fontWeight: 600 }}>?</kbd>
        </button>
        <button
          className="ios-dropdown-item"
          onClick={(e) => {
            e.stopPropagation();
            HapticService.selection();
            const data = useAppStore.getState().exportData();
            const blob = new Blob([data], { type: 'application/json' });
            const url = URL.createObjectURL(blob);
            const a = document.createElement('a');
            a.href = url;
            a.download = `recordatorios_backup_${new Date().toISOString().split('T')[0]}.json`;
            a.click();
            URL.revokeObjectURL(url);
            onClose();
          }}
          style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', width: '100%', cursor: 'pointer' }}
          title="Descargar copia de seguridad en JSON" type="button"
        >
          <span style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
            <Download size={16} /> Copia de seguridad rápida
          </span>
          <span style={{ fontSize: '0.72rem', color: 'var(--text-tertiary)' }}>JSON</span>
        </button>
        {/* Included in device preferences disclosure above. */}
        <div className="ios-dropdown-divider" />
        <button
          className="ios-dropdown-item"
          data-testid="profile-item-manage-lists"
          onClick={(e) => {
            e.stopPropagation();
            HapticService.selection();
            onClose();
            if (setIsEditMode) setIsEditMode(true);
            if (onOpenManageLists) onOpenManageLists();
            else window.dispatchEvent(new CustomEvent('open-manage-lists-modal'));
          }}
          style={{ display: 'flex', alignItems: 'center', gap: '12px', width: '100%', cursor: 'pointer' }} type="button"
        >
          <Settings size={16} /> Gestionar listas
        </button>
        <button
          className="ios-dropdown-item"
          data-testid="profile-item-analytics"
          onPointerEnter={() => { void import('../../analytics/AnalyticsView'); }}
          onClick={(e) => { e.stopPropagation(); onSelectView('ANALYTICS'); onClose(); }}
          style={{ display: 'flex', alignItems: 'center', gap: '12px', width: '100%', cursor: 'pointer' }} type="button"
        >
          <BarChart size={16} /> Estadísticas y productividad
        </button>
        <button
          className="ios-dropdown-item"
          data-testid="profile-item-training"
          onClick={(e) => { e.stopPropagation(); onSelectView('TRAINING'); onClose(); }}
          style={{ display: 'flex', alignItems: 'center', gap: '12px', width: '100%', cursor: 'pointer' }} type="button"
        >
          <Dumbbell size={16} /> Entrenamiento
        </button>
        <button
          className="ios-dropdown-item"
          data-testid="profile-item-integrations"
          onPointerEnter={() => { void import('../../integrations/IntegrationsModal'); }}
          onClick={(e) => {
            e.stopPropagation();
            HapticService.selection();
            onClose();
            window.dispatchEvent(new CustomEvent('open-integrations-modal'));
          }}
          style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', width: '100%', cursor: 'pointer' }}
          title="Vincular con Notion, GitHub, Gmail y Google Calendar" type="button"
        >
          <span style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
            <Share2 size={16} color="var(--accent-purple, #af52de)" /> Conexiones e Integraciones
          </span>
          <span style={{ fontSize: '0.72rem', color: 'var(--text-tertiary)' }}>Notion, GitHub...</span>
        </button>
        <div className="ios-dropdown-divider" />
        <button
          className="ios-dropdown-item delete"
          onClick={async (e) => {
            e.stopPropagation();
            onClose();
            if (isGuest) {
              // Sin cuenta no hay nube: salir borra definitivamente lo de este dispositivo.
              const ok = await confirmDialog({
                title: '¿Borrar los datos de este dispositivo?',
                message: 'Sin cuenta, tus recordatorios solo están aquí. Si sales, se borrarán y no se podrán recuperar. Para conservarlos, crea una cuenta.',
                confirmText: 'Borrar y salir',
                tone: 'danger',
              });
              if (!ok) return;
              await PushService.disable().catch(() => undefined);
              syncManager.stop();
              useAppStore.getState().logout();
              return;
            }
            // Desactivar avisos push en este navegador antes de cerrar sesión para que no sigan llegando recordatorios privados
            await PushService.disable().catch(() => undefined);
            // Subir lo pendiente antes de cerrar sesión (cerrar sesión borra los datos de este dispositivo).
            await syncManager.syncNow();
            if (syncManager.hasPendingChanges()) {
              const ok = await confirmDialog({
                title: 'Hay cambios sin sincronizar',
                message: 'Algunos cambios de este dispositivo aún no se han subido a la nube. Si cierras sesión ahora se perderán.',
                confirmText: 'Cerrar sesión igualmente',
              });
              if (!ok) return;
            }
            syncManager.stop();
            useAppStore.getState().logout();
          }}
          style={{ display: 'flex', alignItems: 'center', gap: '12px', width: '100%', cursor: 'pointer' }} type="button"
        >
          {isGuest ? <><Trash2 size={16} /> Borrar datos y salir</> : <><LogOut size={16} /> Cerrar sesión</>}
        </button>
        <div data-testid="app-version" style={{ padding: '8px 12px 2px', fontSize: '0.72rem', color: 'var(--text-tertiary)', fontVariantNumeric: 'tabular-nums' }}>
          Versión {__BUILD_ID__} · {__BUILD_DATE__}
        </div>
      </motion.div>
    </AnimatePresence>,
    document.body
  );
};
