import { useEffect, useState, type RefObject } from 'react';
import {
  BarChart3, Bell, ChevronDown, Download, Dumbbell, HardDriveDownload, Keyboard, ListChecks, LogOut, Moon, RefreshCw,
  Share2, ShieldCheck, Smartphone, Trash2, User, UserPlus, Volume2,
} from 'lucide-react';
import { useAppStore } from '../../../store/useAppStore';
import { usePromptStore } from '../../../store/usePromptStore';
import { HapticService } from '../../../services/HapticService';
import { PushService, type PushStatus } from '../../../services/PushService';
import { SoundService } from '../../../services/SoundService';
import { syncManager } from '../../../sync/syncManager';
import { insideHelen } from '../../../utils/embed';
import { getUserEmail } from '../../../utils/userIdentity';
import { AppleSegmentedControl } from '../../ui/AppleSegmentedControl';
import { confirmDialog } from '../../ui/confirmDialog';
import { MenuDivider, MenuItem, MenuSurface } from '../../ui/MenuSurface';

interface AccountMenuProps {
  isOpen: boolean;
  onClose: () => void;
  anchorRef: RefObject<HTMLElement | null>;
  isMobile: boolean;
  onOpenManageLists: () => void;
  onSelectView: (view: string) => void;
}

const PACES = [
  { value: 'normal', label: 'Normal' },
  { value: 'examenes', label: 'Exámenes' },
  { value: 'vacaciones', label: 'Vacaciones' },
] as const;
const PACE_SAYS = {
  normal: 'Todos los avisos y todas tus rutinas.',
  examenes: 'Primero las entregas; lo de casa no avisa si no es urgente.',
  vacaciones: 'Sin avisos de estudio ni de trabajo. Los hábitos siguen.',
};

const say = (detail: string) => window.dispatchEvent(new CustomEvent('show-toast', { detail }));
const emit = (name: string) => window.dispatchEvent(new Event(name));

/** Cuenta y ajustes. Arriba lo que se usa; lo de este dispositivo y los datos, plegado. */
export function AccountMenu({ isOpen, onClose, anchorRef, isMobile, onOpenManageLists, onSelectView }: AccountMenuProps) {
  const syncStatus = useAppStore((state) => state.syncStatus);
  const lastSyncedAt = useAppStore((state) => state.lastSyncedAt);
  const theme = useAppStore((state) => state.theme) || 'light';
  const followsSystem = useAppStore((state) => state.useSystemTheme);
  // Sin cuenta no hay nada que sincronizar, y «cerrar sesión» es borrar lo de este dispositivo.
  const isGuest = useAppStore((state) => !state.token || state.token.startsWith('local_offline'));
  const displayName = useAppStore((state) => state.displayName);
  const pace = useAppStore((state) => state.activeMode?.mode) || 'normal';
  const [sound, setSound] = useState(SoundService.enabled);
  const [haptic, setHaptic] = useState(HapticService.enabled);
  const [push, setPush] = useState<PushStatus>('off');
  const [pushBusy, setPushBusy] = useState(false);
  useEffect(() => { if (isOpen) void PushService.status().then(setPush); }, [isOpen]);

  const go = (action: () => void) => () => { HapticService.selection(); onClose(); action(); };
  const email = isGuest ? 'Solo en este dispositivo' : getUserEmail();

  const editName = async () => {
    onClose();
    const next = await usePromptStore.getState().openPrompt('¿Cómo quieres que te llamemos?', 'Tu nombre');
    if (next !== null) useAppStore.getState().setDisplayName(next);
  };
  const togglePush = async () => {
    if (pushBusy) return;
    if (push === 'unsupported' || push === 'denied') {
      say(push === 'denied'
        ? 'Las notificaciones están bloqueadas: actívalas en los ajustes del navegador.'
        : 'En iPhone, añade la app a la pantalla de inicio y ábrela desde ahí para recibir avisos.');
      return;
    }
    setPushBusy(true);
    HapticService.selection();
    if (push === 'on') {
      await PushService.disable();
      say('Este dispositivo ya no recibirá avisos');
    } else {
      const result = await PushService.enable();
      say(result.ok ? 'Listo: un resumen al día y tus alertas con hora, aunque cierres la app' : result.reason);
    }
    setPush(await PushService.status());
    setPushBusy(false);
  };
  const testPush = async () => {
    const result = await PushService.test();
    say(result.ok ? 'Aviso enviado: te llega en unos segundos' : (result.reason || 'No se ha podido enviar el aviso'));
  };
  const downloadBackup = () => {
    const url = URL.createObjectURL(new Blob([useAppStore.getState().exportData()], { type: 'application/json' }));
    const link = document.createElement('a');
    link.href = url;
    link.download = `recordatorios_backup_${new Date().toISOString().split('T')[0]}.json`;
    link.click();
    URL.revokeObjectURL(url);
  };
  const leave = async () => {
    if (isGuest) {
      const ok = await confirmDialog({
        title: '¿Borrar los datos de este dispositivo?',
        message: 'Sin cuenta, tus recordatorios solo están aquí. Si sales, se borrarán y no se podrán recuperar. Para conservarlos, crea una cuenta.',
        confirmText: 'Borrar y salir',
        tone: 'danger',
      });
      if (!ok) return;
    }
    // Los avisos se apagan antes: que no sigan llegando recordatorios de quien ya ha salido.
    await PushService.disable().catch(() => undefined);
    if (!isGuest) {
      await syncManager.syncNow();
      if (syncManager.hasPendingChanges()) {
        const ok = await confirmDialog({
          title: 'Hay cambios sin subir',
          message: 'Algunos cambios de este dispositivo aún no están en tu cuenta. Si cierras sesión ahora se perderán.',
          confirmText: 'Cerrar sesión igualmente',
        });
        if (!ok) return;
      }
    }
    syncManager.stop();
    useAppStore.getState().logout();
  };
  const synced = syncStatus === 'syncing' ? 'Subiendo…'
    : syncStatus === 'error' ? 'Ha fallado'
    : syncStatus === 'offline' ? 'Sin conexión'
    : syncStatus === 'paused' ? 'Nube en pausa'
    : lastSyncedAt ? new Date(lastSyncedAt).toLocaleTimeString('es-ES', { hour: '2-digit', minute: '2-digit' }) : 'Pendiente';

  return (
    <MenuSurface open={isOpen} onClose={onClose} label="Cuenta y ajustes" asSheet={isMobile} anchorRef={anchorRef} width={332} className="account-menu">
      <button type="button" className="account-head" onClick={() => { void editName(); }}>
        <span className="account-avatar" aria-hidden="true">{(displayName || getUserEmail()).trim().charAt(0).toUpperCase() || <User size={21} />}</span>
        <span className="account-name">
          <strong>{displayName || (isGuest ? 'Sin cuenta' : 'Tu cuenta')}</strong>
          <small>{email}</small>
        </span>
        <span className="account-edit">{displayName ? 'Cambiar' : 'Poner nombre'}</span>
      </button>
      {isGuest && <MenuItem icon={UserPlus} className="account-join" onClick={go(() => useAppStore.setState({ token: null }))}>Crear cuenta o iniciar sesión</MenuItem>}

      <div className="account-pace">
        <AppleSegmentedControl
          options={PACES.map((p) => ({ ...p }))} value={pace} fullWidth ariaLabel="Ritmo"
          onChange={(mode) => useAppStore.getState().setActiveMode(mode as typeof pace, mode === 'normal' ? undefined : { reason: mode === 'examenes' ? 'Convocatoria de exámenes y entregas' : 'Vacaciones de descanso' })}
        />
        <p>{PACE_SAYS[pace]}</p>
      </div>

      <MenuItem icon={ListChecks} data-testid="profile-item-manage-lists" onClick={go(onOpenManageLists)}>Gestionar listas</MenuItem>
      <MenuItem icon={BarChart3} data-testid="profile-item-analytics" onPointerEnter={() => { void import('../../analytics/AnalyticsView'); }} onClick={go(() => onSelectView('ANALYTICS'))}>Estadísticas</MenuItem>
      <MenuItem icon={Dumbbell} data-testid="profile-item-training" onClick={go(() => onSelectView('TRAINING'))}>Entrenamiento</MenuItem>
      <MenuItem icon={Share2} data-testid="profile-item-integrations" onPointerEnter={() => { void import('../../integrations/IntegrationsModal'); }} onClick={go(() => { window.dispatchEvent(new CustomEvent('open-integrations-modal')); })}>Conexiones</MenuItem>
      {!isMobile && <MenuItem icon={Keyboard} data-testid="profile-item-shortcuts" detail={<kbd>?</kbd>} onClick={go(() => emit('open-shortcuts-modal'))}>Atajos de teclado</MenuItem>}
      <MenuDivider />

      <details className="account-more">
        <summary className="ios-dropdown-item"><Moon size={19} /><span className="menu-item-label">Aspecto y avisos</span><ChevronDown size={17} aria-hidden="true" /></summary>
        <MenuItem icon={Moon} checked={theme === 'dark'} onClick={() => { HapticService.selection(); useAppStore.getState().toggleTheme(); }}>Modo oscuro{followsSystem && <small> automático</small>}</MenuItem>
        <MenuItem icon={Volume2} checked={sound} onClick={() => setSound(SoundService.toggleSound())}>Sonidos</MenuItem>
        <MenuItem icon={Smartphone} checked={haptic} onClick={() => setHaptic(HapticService.toggle())}>Vibración</MenuItem>
        <MenuItem icon={Bell} checked={push === 'on'} disabled={pushBusy} onClick={() => { void togglePush(); }}>Avisos con la app cerrada</MenuItem>
        {push === 'on' && <MenuItem className="is-accent" onClick={() => { void testPush(); }}>Enviar un aviso de prueba</MenuItem>}
      </details>
      <details className="account-more">
        <summary className="ios-dropdown-item"><ShieldCheck size={19} /><span className="menu-item-label">{isGuest ? 'Datos' : 'Cuenta y datos'}</span><ChevronDown size={17} aria-hidden="true" /></summary>
        {!isGuest && <MenuItem icon={RefreshCw} detail={synced} onClick={() => { HapticService.selection(); void syncManager.syncNow(true); }}>Sincronizar ahora</MenuItem>}
        {!isGuest && <MenuItem icon={ShieldCheck} onClick={go(() => emit('open-security-sheet'))}>Seguridad</MenuItem>}
        <MenuItem icon={HardDriveDownload} onClick={go(downloadBackup)}>Descargar una copia</MenuItem>
        {!insideHelen && <MenuItem icon={Download} onClick={go(() => { localStorage.removeItem('pwa_prompt_dismissed'); emit('open-install-modal'); })}>Instalar como app</MenuItem>}
      </details>
      <MenuDivider />
      <MenuItem icon={isGuest ? Trash2 : LogOut} danger onClick={go(() => { void leave(); })}>{isGuest ? 'Borrar datos y salir' : 'Cerrar sesión'}</MenuItem>
      <p className="account-version" data-testid="app-version">Versión {__BUILD_ID__}, {__BUILD_DATE__}</p>
    </MenuSurface>
  );
}
