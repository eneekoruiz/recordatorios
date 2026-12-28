import { useCallback, useEffect, useId, useState, type ComponentProps } from 'react';
import { KeyRound, ShieldCheck } from 'lucide-react';
import { FormGroup, RowLabel } from '../ui/FormRows';
import { FormSheet } from '../ui/FormSheet';
import { confirmDialog, notify } from '../ui/confirmDialog';
import { apiUrl } from '../../sync/syncManager';
import { useAppStore } from '../../store/useAppStore';
import { focusOnMount } from '../../utils/focusOnMount';
import { errorText, plural } from '../../utils/format';

type Status = { twoFactorEnabled: boolean; recoveryCodesLeft: number; emailAlerts: boolean };
type Step = 'idle' | 'setup' | 'codes' | 'disable' | 'password';

const groupKey = (secret: string) => secret.replace(/(.{4})/g, '$1 ').trim();

export function SecuritySheet({ onClose }: { onClose: () => void }) {
  const token = useAppStore((s) => s.token);
  const setToken = useAppStore((s) => s.setToken);
  const userId = useAppStore((s) => s.userId);

  const [status, setStatus] = useState<Status | null>(null);
  const [step, setStep] = useState<Step>('idle');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [setup, setSetup] = useState<{ secret: string; url: string; qr: string } | null>(null);
  const [code, setCode] = useState('');
  const [password, setPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [recoveryCodes, setRecoveryCodes] = useState<string[]>([]);
  const codeId = useId();
  const pwId = useId();
  const newPwId = useId();

  const call = useCallback(async (path: string, body?: unknown) => {
    const res = await fetch(apiUrl(path), {
      method: body === undefined ? 'GET' : 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || `No se pudo completar la operación (${res.status}).`);
    return data;
  }, [token]);

  const refresh = useCallback(() => call('/api/auth/security').then(setStatus).catch((e) => setError(errorText(e))), [call]);
  useEffect(() => { void refresh(); }, [refresh]);

  const run = async (fn: () => Promise<void>) => {
    setBusy(true);
    setError('');
    try { await fn(); } catch (e) { setError(errorText(e)); } finally { setBusy(false); }
  };

  const startSetup = () => run(async () => {
    const data = await call('/api/auth/2fa/setup', {});
    // El QR se genera en el navegador (el secreto no sale a ningún servicio) y la librería solo se descarga aquí.
    const { toDataURL } = await import('qrcode');
    const qr = await toDataURL(data.otpauthUrl, { margin: 1, width: 168 });
    setSetup({ secret: data.secret, url: data.otpauthUrl, qr });
    setCode('');
    setStep('setup');
  });

  const enable = () => run(async () => {
    const data = await call('/api/auth/2fa/enable', { code });
    setRecoveryCodes(data.recoveryCodes);
    setSetup(null);
    setCode('');
    setStep('codes');
    await refresh();
  });

  const disable = () => run(async () => {
    await call('/api/auth/2fa/disable', { password, code });
    setPassword(''); setCode(''); setStep('idle');
    notify('Verificación en dos pasos desactivada');
    await refresh();
  });

  const logoutAll = async () => {
    const ok = await confirmDialog({
      title: '¿Cerrar sesión en todos los dispositivos?',
      message: 'Tendrás que volver a entrar en el resto. Aquí seguirás conectado.',
      confirmText: 'Cerrar sesiones',
      tone: 'danger',
    });
    if (!ok) return;
    void run(async () => {
      const data = await call('/api/auth/logout-all', {});
      setToken(data.token, userId);
      notify('Sesión cerrada en el resto de dispositivos');
    });
  };

  const changePassword = () => run(async () => {
    const data = await call('/api/auth/change-password', { currentPassword: password, newPassword });
    setToken(data.token, userId);
    setPassword(''); setNewPassword(''); setStep('idle');
    notify('Contraseña actualizada');
  });

  const copyCodes = async () => {
    try {
      await navigator.clipboard.writeText(recoveryCodes.join('\n'));
      notify('Códigos copiados');
    } catch { notify('No se pudieron copiar: anótalos a mano'); }
  };

  const closed = step === 'idle' || step === 'password';
  const back = () => { setStep('idle'); setSetup(null); setPassword(''); setNewPassword(''); setCode(''); setError(''); };
  const codeInput = (props: ComponentProps<'input'>) => (
    <input id={codeId} className="form-input" inputMode="numeric" autoComplete="one-time-code" value={code} onChange={(e) => setCode(e.target.value)} {...props} />
  );

  return (
    <FormSheet title="Seguridad" onClose={onClose} onConfirm={onClose} confirmLabel="Listo" cancelLabel={null}>
      {error && <div className="form-group is-padded security-error" role="alert">{error}</div>}

      <FormGroup title="Verificación en dos pasos" note={closed && status?.twoFactorEnabled ? `Te quedan ${plural(status.recoveryCodesLeft, 'código')} de recuperación.` : undefined}>
        {closed && (status?.twoFactorEnabled ? (
          <>
            <div className="form-row"><RowLabel icon={<ShieldCheck />} iconColor="var(--green)" title="Activada" sub="Al entrar te pide un código" /></div>
            <button type="button" className="form-row is-danger" disabled={busy} onClick={() => { back(); setStep('disable'); }}><RowLabel title="Desactivar" /></button>
          </>
        ) : (
          <button type="button" className="form-row" disabled={busy || !status} onClick={startSetup}>
            <RowLabel icon={<ShieldCheck />} iconColor="var(--green)" title="Activar" sub="Además de la contraseña, un código de tu app de autenticación" />
          </button>
        ))}
        {step === 'setup' && setup && (
          <div className="security-step">
            <p>Escanea el código con tu app de autenticación (Google Authenticator, 1Password, Authy…).</p>
            <img src={setup.qr} alt="Código QR para tu app de autenticación" width={168} height={168} />
            <p>O escribe esta clave: <code className="security-key">{groupKey(setup.secret)}</code></p>
            <a href={setup.url}>Abrir la app en este dispositivo</a>
            <label htmlFor={codeId}>Escribe el código de 6 dígitos que te da</label>
            {codeInput({ maxLength: 7, placeholder: '123 456', ref: focusOnMount })}
            <div className="sheet-actions">
              <button type="button" className="btn-primary" disabled={busy || code.replace(/\s/g, '').length !== 6} onClick={enable}>Activar</button>
              <button type="button" className="btn-quiet" onClick={back}>Cancelar</button>
            </div>
          </div>
        )}
        {step === 'codes' && (
          <div className="security-step">
            <p><strong>Guarda estos códigos.</strong> Cada uno sirve una vez, por si pierdes el móvil. No se vuelven a enseñar.</p>
            <ul className="security-codes" aria-label="Códigos de recuperación">{recoveryCodes.map((c) => <li key={c}>{c}</li>)}</ul>
            <div className="sheet-actions">
              <button type="button" className="btn-primary" onClick={() => { setRecoveryCodes([]); setStep('idle'); }}>Ya los he guardado</button>
              <button type="button" className="btn-quiet" onClick={copyCodes}>Copiar los códigos</button>
            </div>
          </div>
        )}
        {step === 'disable' && (
          <div className="security-step">
            <label htmlFor={pwId}>Tu contraseña</label>
            <input id={pwId} className="form-input" type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} ref={focusOnMount} />
            <label htmlFor={codeId}>Un código de la app, o uno de recuperación</label>
            {codeInput({ inputMode: 'text' })}
            <div className="sheet-actions">
              <button type="button" className="btn-primary is-danger" disabled={busy || !password || !code.trim()} onClick={disable}>Desactivar</button>
              <button type="button" className="btn-quiet" onClick={back}>Cancelar</button>
            </div>
          </div>
        )}
      </FormGroup>

      <FormGroup title="Contraseña" note={status ? (status.emailAlerts ? 'Te avisamos por correo si cambia o si alguien entra desde un dispositivo nuevo.' : undefined) : undefined}>
        {step === 'password' ? (
          <div className="security-step">
            <label htmlFor={pwId}>La de ahora</label>
            <input id={pwId} className="form-input" type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} ref={focusOnMount} />
            <label htmlFor={newPwId}>La nueva, de 8 caracteres o más</label>
            <input id={newPwId} className="form-input" type="password" autoComplete="new-password" value={newPassword} onChange={(e) => setNewPassword(e.target.value)} />
            <div className="sheet-actions">
              <button type="button" className="btn-primary" disabled={busy || !password || newPassword.length < 8} onClick={changePassword}>Cambiar</button>
              <button type="button" className="btn-quiet" onClick={back}>Cancelar</button>
            </div>
          </div>
        ) : (
          <button type="button" className="form-row" disabled={busy} onClick={() => { back(); setStep('password'); }}><RowLabel icon={<KeyRound />} iconColor="var(--accent)" title="Cambiar contraseña" /></button>
        )}
      </FormGroup>

      <FormGroup note="Esta sesión se queda abierta.">
        <button type="button" className="form-row is-danger" disabled={busy} onClick={logoutAll}><RowLabel title="Cerrar sesión en todos los dispositivos" /></button>
      </FormGroup>
    </FormSheet>
  );
}
