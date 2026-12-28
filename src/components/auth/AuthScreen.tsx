import { useId, useState } from 'react';
import { ChevronLeft, Eye, EyeOff } from 'lucide-react';
import { useAppStore } from '../../store/useAppStore';
import { apiUrl } from '../../sync/syncManager';
import { DEFAULT_SMART_LIST_VISIBILITY } from '../../constants/smartLists';
import { writeStoredDisplayName, writeStoredActiveMode } from '../../utils/userIdentity';
import { isValidWeekday, writeStoredWeeklyDay } from '../../utils/routineDay';
import { insideHelen } from '../../utils/embed';
import { addFirstReminders, keepFirstReminders } from '../../utils/firstReminders';
import { isBrandNewAccount } from '../../hooks/useDataHygiene';
import { QuickAddScene } from './QuickAddScene';
import './AuthScreen.css';

export const MIN_PASSWORD_LENGTH = 8;

type AuthMode = 'login' | 'register' | 'forgot' | 'reset';

const storedEmail = () => {
  try {
    return localStorage.getItem('userEmail') || '';
  } catch {
    return '';
  }
};

interface AuthScreenProps {
  onSuccess: () => void;
  /** Token recibido por email (?reset=...) para fijar una nueva contraseña. */
  resetToken?: string | null;
  onResetFinished?: () => void;
}

function applyServerPreferences(prefs: any) {
  if (!prefs || typeof prefs !== 'object') return;
  const update: Record<string, unknown> = {};
  if (prefs.smartListVisibility && typeof prefs.smartListVisibility === 'object') {
    update.smartListVisibility = { ...DEFAULT_SMART_LIST_VISIBILITY, ...prefs.smartListVisibility };
  }
  if (Array.isArray(prefs.pinnedSmartLists)) update.pinnedSmartLists = prefs.pinnedSmartLists;
  if (prefs.cycleVisibility && typeof prefs.cycleVisibility === 'object') {
    update.cycleVisibility = { ...prefs.cycleVisibility };
  }
  if (prefs.hideOnboarding) {
    try {
      localStorage.setItem('hide_onboarding_guide', 'true');
    } catch { /* sin almacenamiento */ }
  }
  if (typeof prefs.displayName === 'string') {
    update.displayName = prefs.displayName.trim().slice(0, 60);
    writeStoredDisplayName(update.displayName as string);
  }
  if (isValidWeekday(prefs.weeklyTasksDay)) {
    update.weeklyTasksDay = prefs.weeklyTasksDay;
    writeStoredWeeklyDay(prefs.weeklyTasksDay);
  }
  if (prefs.activeMode && typeof prefs.activeMode === 'object' && prefs.activeMode.mode) {
    update.activeMode = prefs.activeMode;
    writeStoredActiveMode(prefs.activeMode);
  }
  if (prefs.accountSetup === 'chosen') update.accountSetup = 'chosen';
  update._preferences_dirty = false;
  if (prefs.updated_at) update.preferences_updated_at = prefs.updated_at;
  if (Object.keys(update).length) useAppStore.setState(update);
}

const passwordStrength = (pass: string) => {
  if (!pass) return 0;
  let score = 0;
  if (pass.length >= MIN_PASSWORD_LENGTH) score += 1;
  if (pass.length >= 12) score += 1;
  if (/[0-9]/.test(pass) && /[a-zA-Z]/.test(pass) && /[^a-zA-Z0-9]/.test(pass)) score += 1;
  return score;
};
const STRENGTH_LABELS = ['Demasiado corta', 'Aceptable', 'Buena', 'Excelente'];

const COPY: Record<AuthMode, { title: string; note: string; submit: string }> = {
  login: { title: 'Hola de nuevo', note: 'Tus listas, como las dejaste.', submit: 'Entrar' },
  register: { title: 'Crea tu cuenta', note: 'Para tener lo mismo en el móvil y en el ordenador.', submit: 'Crear cuenta' },
  forgot: { title: 'Cambiar la contraseña', note: 'Te mandamos un enlace al correo para poner otra.', submit: 'Enviar enlace' },
  reset: { title: 'Contraseña nueva', note: 'Escríbela dos veces y ya estás dentro.', submit: 'Guardar y entrar' },
};

export function AuthScreen({ onSuccess, resetToken, onResetFinished }: AuthScreenProps) {
  const sessionExpired = useAppStore((s) => s.sessionExpired);
  const isGuest = useAppStore((s) => Boolean(s.userId));
  const setToken = useAppStore((s) => s.setToken);

  const [mode, setMode] = useState<AuthMode>(resetToken ? 'reset' : 'login');
  const [email, setEmail] = useState(storedEmail);
  // Quien ya tiene cuenta, o viene a crearla desde la app, va directo al formulario.
  const [isOpen, setIsOpen] = useState(() => Boolean(resetToken || sessionExpired || isGuest || insideHelen || storedEmail()));
  const [lines, setLines] = useState<string[]>([]);
  const [name, setName] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState('');
  const [info, setInfo] = useState(sessionExpired ? 'Tu sesión ha caducado. Vuelve a entrar: tus cambios locales se conservan.' : '');
  const [devResetUrl, setDevResetUrl] = useState<string | null>(null);
  const [suggestReset, setSuggestReset] = useState(false);
  const [loading, setLoading] = useState(false);
  // Cuenta con verificación en dos pasos: tras la contraseña se pide el código de la app.
  const [needsCode, setNeedsCode] = useState(false);
  const [code, setCode] = useState('');

  const nameId = useId();
  const emailId = useId();
  const passwordId = useId();
  const confirmId = useId();
  const codeId = useId();

  // Si llega un enlace de recuperación con la pantalla ya abierta, se pasa a «reset».
  const [seenResetToken, setSeenResetToken] = useState(resetToken);
  if (resetToken !== seenResetToken) {
    setSeenResetToken(resetToken);
    if (resetToken) { setMode('reset'); setIsOpen(true); }
  }

  const switchMode = (next: AuthMode) => {
    setMode(next);
    setError('');
    setInfo('');
    setDevResetUrl(null);
    setSuggestReset(false);
    setPassword('');
    setConfirmPassword('');
    setNeedsCode(false);
    setCode('');
  };

  const needsPassword = mode !== 'forgot';
  const needsEmail = mode !== 'reset';
  const needsConfirm = mode === 'register' || mode === 'reset';
  const strength = passwordStrength(password);

  const completeSession = (data: any, cleanEmail?: string) => {
    setToken(data.token, data.user.id);
    try {
      localStorage.setItem('userEmail', data.user.email || cleanEmail || '');
    } catch { /* sin almacenamiento */ }
    applyServerPreferences(data.preferences);
    // El nombre de la cuenta nueva viaja como preferencia: llega a todos los dispositivos.
    if (mode === 'register' && name.trim()) useAppStore.getState().setDisplayName(name.trim());
    onSuccess();
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setInfo('');
    setSuggestReset(false);

    const cleanEmail = email.trim().toLowerCase();
    if (needsEmail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
      setError('Introduce un correo electrónico válido.');
      return;
    }
    if (needsPassword && !password) {
      setError('Introduce tu contraseña.');
      return;
    }
    if (needsPassword && mode !== 'login' && password.length < MIN_PASSWORD_LENGTH) {
      setError(`La contraseña debe tener al menos ${MIN_PASSWORD_LENGTH} caracteres.`);
      return;
    }
    if (needsConfirm && password !== confirmPassword) {
      setError('Las contraseñas no coinciden.');
      return;
    }

    const endpoint = {
      login: '/api/auth/login',
      register: '/api/auth/register',
      forgot: '/api/auth/forgot-password',
      reset: '/api/auth/reset-password',
    }[mode];
    const payload =
      mode === 'forgot'
        ? { email: cleanEmail }
        : mode === 'reset'
        ? { token: resetToken, newPassword: password }
        : needsCode && mode === 'login'
        ? { email: cleanEmail, password, code: code.trim() }
        : { email: cleanEmail, password };

    if (mode === 'login' && needsCode && !code.trim()) {
      setError('Escribe el código de 6 dígitos de tu app (o un código de recuperación).');
      return;
    }

    setLoading(true);
    try {
      const res = await fetch(apiUrl(endpoint), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const data = await res.json().catch(() => ({}));

      if (!res.ok) {
        if (data?.twoFactorRequired) {
          // Contraseña correcta: falta (o falló) el segundo factor.
          if (needsCode) setError(data.error);
          else setInfo(data.error);
          setNeedsCode(true);
          return;
        }
        if (res.status === 409 || (mode === 'login' && res.status === 401)) setSuggestReset(true);
        throw new Error(data.error || `No se pudo completar la operación (${res.status}).`);
      }

      if (mode === 'forgot') {
        setInfo(data.message || 'Revisa tu correo.');
        if (data.devResetUrl) setDevResetUrl(data.devResetUrl);
        return;
      }

      if (data.token && data.user) {
        if (mode === 'reset') onResetFinished?.();
        completeSession(data, cleanEmail);
      }
    } catch (err: any) {
      const offline = err instanceof TypeError;
      setError(offline ? 'No hay conexión con el servidor. Puedes usar la app sin cuenta y sincronizar más tarde.' : err.message);
    } finally {
      setLoading(false);
    }
  };

  const open = (next: AuthMode) => {
    switchMode(next);
    setIsOpen(true);
  };

  const handleGuestMode = () => {
    keepFirstReminders(lines);
    setToken('local_offline_token', 'local_guest_' + Date.now());
    // En una app sin estrenar se eligen antes las listas, y lo apuntado va después (WelcomeSetup).
    if (!isBrandNewAccount(useAppStore.getState())) addFirstReminders();
    onSuccess();
  };

  const { title, note, submit } = COPY[mode];

  return (
    <div className="door" data-open={isOpen || undefined}>
      <QuickAddScene onLines={(next) => { setLines(next); keepFirstReminders(next); }} />
      <main className="door-body">
        {isOpen ? (
          <div className="door-step" key={mode}>
            {mode === 'reset' ? null : (
              <button type="button" className="door-back" onClick={() => (mode === 'forgot' ? switchMode('login') : setIsOpen(false))}>
                <ChevronLeft size={20} strokeWidth={2.4} aria-hidden="true" />Volver
              </button>
            )}
            <h1 className="door-title is-short">{title}</h1>
            <p className="door-note">{note}</p>

            {(mode === 'login' || mode === 'register') && !needsCode && (
              <div className="auth-segmented" role="tablist" aria-label="Tipo de acceso">
                <button type="button" role="tab" aria-selected={mode === 'login'} className={mode === 'login' ? 'is-active' : ''} onClick={() => switchMode('login')}>
                  Iniciar sesión
                </button>
                <button type="button" role="tab" aria-selected={mode === 'register'} className={mode === 'register' ? 'is-active' : ''} onClick={() => switchMode('register')}>
                  Crear cuenta
                </button>
              </div>
            )}

            {error && (
              <div className="auth-alert auth-alert--error" role="alert">
                <span>{error}</span>
                {suggestReset && (
                  <button type="button" className="door-link" onClick={() => switchMode('forgot')}>
                    ¿Has olvidado tu contraseña?
                  </button>
                )}
              </div>
            )}
            {info && (
              <div className="auth-alert auth-alert--info" role="status">
                <span>{info}</span>
                {devResetUrl && <a className="door-link" href={devResetUrl}>Abrir enlace (modo desarrollo)</a>}
              </div>
            )}

            <form onSubmit={handleSubmit} className="auth-form" noValidate>
              <div className="door-fields">
                {mode === 'register' && (
                  <label htmlFor={nameId}>
                    <span>Tu nombre</span>
                    <input id={nameId} type="text" value={name} onChange={(e) => setName(e.target.value)} autoComplete="given-name" placeholder="Opcional" />
                  </label>
                )}
                {needsEmail && !needsCode && (
                  <label htmlFor={emailId}>
                    <span>Correo</span>
                    <input id={emailId} type="email" inputMode="email" value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="email" placeholder="tu@correo.com" />
                  </label>
                )}
                {needsCode && mode === 'login' && (
                  <label htmlFor={codeId}>
                    <span>Código de verificación</span>
                    <input id={codeId} type="text" inputMode="numeric" autoComplete="one-time-code" autoFocus value={code} onChange={(e) => setCode(e.target.value)} placeholder="123 456" maxLength={24} />
                  </label>
                )}
                {needsPassword && !needsCode && (
                  <div>
                    <label htmlFor={passwordId}>
                      <span>{mode === 'reset' ? 'Contraseña nueva' : 'Contraseña'}</span>
                      <input
                        id={passwordId}
                        type={showPassword ? 'text' : 'password'}
                        value={password}
                        onChange={(e) => setPassword(e.target.value)}
                        autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
                        placeholder={mode === 'login' ? '' : `Mínimo ${MIN_PASSWORD_LENGTH} caracteres`}
                      />
                    </label>
                    <button type="button" className="door-eye" onClick={() => setShowPassword((v) => !v)} aria-label={showPassword ? 'Ocultar contraseña' : 'Mostrar contraseña'}>
                      {showPassword ? <EyeOff size={19} aria-hidden="true" /> : <Eye size={19} aria-hidden="true" />}
                    </button>
                  </div>
                )}
                {needsConfirm && (
                  <label htmlFor={confirmId}>
                    <span>Otra vez</span>
                    <input
                      id={confirmId}
                      type={showPassword ? 'text' : 'password'}
                      value={confirmPassword}
                      onChange={(e) => setConfirmPassword(e.target.value)}
                      autoComplete="new-password"
                      placeholder="Para comprobarla"
                      aria-invalid={!!confirmPassword && password !== confirmPassword}
                    />
                  </label>
                )}
              </div>
              {needsConfirm && password.length > 0 && (
                <span className="auth-strength" data-level={strength}>
                  <i /><i /><i />
                  <em>{confirmPassword && password !== confirmPassword ? 'No coinciden' : STRENGTH_LABELS[strength]}</em>
                </span>
              )}
              <button type="submit" className="auth-submit door-main" disabled={loading}>
                {loading ? 'Un momento…' : submit}
              </button>
            </form>

            <p className="door-aside">
              {mode === 'login' && !needsCode && (
                <button type="button" className="door-link" onClick={() => switchMode('forgot')}>He olvidado la contraseña</button>
              )}
              {needsCode && (
                <button type="button" className="door-link" onClick={() => switchMode('login')}>Usar otra cuenta</button>
              )}
              {mode === 'reset' && (
                <button type="button" className="door-link" onClick={() => { switchMode('login'); onResetFinished?.(); }}>Volver a iniciar sesión</button>
              )}
              {(mode === 'login' || mode === 'register') && !needsCode && (
                <button type="button" className="door-link" onClick={handleGuestMode}>Seguir sin cuenta</button>
              )}
            </p>
          </div>
        ) : (
          <div className="door-step" key="start">
            <h1 className="door-title">Escríbelo como lo dirías.</h1>
            <p className="door-note">La fecha, la hora y la lista se ponen solas. Pruébalo: la barra funciona.</p>
            <div className="door-ways">
              <button type="button" className="door-main" onClick={handleGuestMode}>{lines.length ? 'Empezar con esto' : 'Probar sin cuenta'}</button>
              <button type="button" className="door-other" onClick={() => open('login')}>Iniciar sesión</button>
              <button type="button" className="door-other" onClick={() => open('register')}>Crear cuenta</button>
            </div>
            <p className="door-legal">Sin cuenta, todo se queda en este dispositivo. Si luego creas una, no pierdes nada.</p>
          </div>
        )}
      </main>
    </div>
  );
}
