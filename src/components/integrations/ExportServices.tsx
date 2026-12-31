import { useEffect, useRef, useState } from 'react';
import { Calendar, GitBranch, Mail, Terminal } from 'lucide-react';
import { HapticService } from '../../services/HapticService';
import { IntegrationService } from '../../services/IntegrationService';
import { useAppStore } from '../../store/useAppStore';
import { apiUrl } from '../../sync/syncManager';
import { getAccountSettings, saveAccountSettings } from '../../utils/accountSettings';
import { downloadIcsFile } from '../../utils/icsExporter';
import { LinkRow, TextRow } from '../ui/FormRows';
import { fileName, NOT_SAVED, type Exported } from './exported';
import { Action, copy, openTab, Service, toast } from './Service';

/** El iPad se presenta como un Mac con pantalla táctil. */
const APPLE_TOUCH = /iPhone|iPad|iPod/.test(navigator.userAgent) || (/Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1);

/** En el iPhone y el iPad, el calendario del sistema se suscribe a los recordatorios que se elijan y avisa él. */
function CalendarSubscription() {
  const userId = useAppStore((s) => s.userId);
  const token = useAppStore((s) => s.token);
  const [url, setUrl] = useState('');
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    const controller = new AbortController();
    fetch(apiUrl('/api/calendar/feed-url'), { headers: { Authorization: `Bearer ${token}` }, signal: controller.signal })
      .then((response) => (response.ok ? response.json() : Promise.reject(new Error(String(response.status)))))
      .then(({ path }) => setUrl(new URL(apiUrl(path), window.location.origin).href.replace(/^https?/, 'webcal')))
      .catch(() => { if (!controller.signal.aborted) setFailed(true); });
    return () => controller.abort();
  }, [token]);
  if (failed) return <p className="service-note">No se pudo preparar la suscripción. Cierra «Calendario» y ábrelo otra vez.</p>;
  if (!url) return null;
  return (
    <>
      <p className="service-note">Suscríbete y, al poner fecha a un recordatorio, podrás mandarlo también a tu calendario. Avisará aunque la app esté cerrada. La dirección es privada: quien la tenga puede leerlo.</p>
      <a className="form-row is-action" href={url} onClick={() => { HapticService.selection(); saveAccountSettings(userId, 'calendar', { linked: true }); }}><span className="form-row-title">Suscribir el calendario</span></a>
    </>
  );
}

export function CalendarService({ tasks, listName }: Exported) {
  const account = useAppStore((s) => Boolean(s.token && s.userId && !s.userId.startsWith('local_guest')));
  return (
    <Service icon={<Calendar />} color="var(--red)" title="Calendario" sub="Google, Apple u Outlook">
      {APPLE_TOUCH && account && <CalendarSubscription />}
      <Action onClick={() => { HapticService.selection(); downloadIcsFile(tasks, `${fileName(listName)}.ics`, listName); toast('Descargado. Ábrelo para añadirlo a tu calendario.'); }}>Descargar el archivo .ics</Action>
      <Action onClick={() => openTab('https://calendar.google.com')}>Abrir Google Calendar</Action>
    </Service>
  );
}

export function GmailService() {
  return (
    <Service icon={<Mail />} color="var(--orange)" title="Gmail" sub="Correos de un recordatorio">
      <p className="service-note">En el menú de cada recordatorio, «Buscar en Gmail» te lleva a los correos que hablan de él.</p>
      <Action onClick={() => openTab('https://mail.google.com')}>Abrir Gmail</Action>
    </Service>
  );
}

const GITHUB_KEYS = { token: 'github_token', repo: 'github_repo', username: 'github_user' };
const GITHUB_API = 'https://api.github.com';
const githubHeaders = (token: string) => ({ Authorization: `Bearer ${token}`, Accept: 'application/vnd.github+json' });

export function GitHubService({ tasks, listName, scope }: Exported) {
  const userId = useAppStore((s) => s.userId);
  const [saved, setSaved] = useState(() => ({ token: '', repo: '', username: '', ...getAccountSettings<{ token?: string; repo?: string; username?: string }>(userId, 'github', {}, GITHUB_KEYS) }));
  const [draft, setDraft] = useState(saved);
  const [editing, setEditing] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const request = useRef<AbortController | null>(null);
  // Al cerrar la hoja o cambiar de cuenta, lo que estuviera en marcha se corta.
  useEffect(() => () => request.current?.abort(), []);

  const call = async (path: string, token: string, init?: RequestInit) => {
    request.current?.abort();
    const controller = new AbortController();
    request.current = controller;
    setBusy(true);
    setMessage('');
    try {
      const response = await fetch(`${GITHUB_API}${path}`, { ...init, headers: githubHeaders(token), signal: controller.signal });
      const data = response.ok ? await response.json() : null;
      return controller.signal.aborted ? undefined : data;
    } catch {
      if (!controller.signal.aborted) setMessage('No se pudo contactar con GitHub. Revisa tu conexión.');
      return undefined;
    } finally {
      if (request.current === controller) setBusy(false);
    }
  };
  const connect = async () => {
    const token = draft.token.trim();
    const repo = draft.repo.trim();
    if (!token) return setMessage('Pega un token para comprobarlo.');
    const user = await call('/user', token);
    if (user === undefined) return;
    if (!user) return setMessage('GitHub no acepta ese token.');
    const next = { token, repo, username: user.login || 'GitHub' };
    if (!saveAccountSettings(userId, 'github', next, GITHUB_KEYS)) return setMessage(NOT_SAVED);
    setSaved(next);
    setDraft(next);
    setEditing(false);
    toast(`Conectado como @${next.username}`);
  };
  const createIssue = async () => {
    const issue = await call(`/repos/${saved.repo}/issues`, saved.token, { method: 'POST', body: JSON.stringify({ title: listName, body: IntegrationService.exportToGitHubMarkdown(tasks, listName) }) });
    if (issue === undefined) return;
    if (!issue) return setMessage(`No se pudo crear en ${saved.repo}. Comprueba el nombre y que el token pueda escribir incidencias.`);
    toast(`Incidencia #${issue.number} creada en ${saved.repo}`);
  };

  return (
    <Service icon={<GitBranch />} color="var(--purple)" title="GitHub" sub="Como lista de tareas" value={saved.username ? `@${saved.username}` : undefined}>
      <Action onClick={() => copy(IntegrationService.exportToGitHubMarkdown(tasks, listName), 'Lista copiada: pégala en una incidencia.')}>Copiar como lista de tareas</Action>
      {saved.username && saved.repo && <Action disabled={busy} onClick={() => { void createIssue(); }}>Crear una incidencia con {scope}</Action>}
      <Action onClick={() => openTab(saved.repo ? `https://github.com/${saved.repo}/issues` : 'https://github.com')}>Abrir {saved.repo || 'GitHub'}</Action>
      <LinkRow title="Cuenta de GitHub" value={saved.username ? 'Conectada' : 'Sin conectar'} open={editing} onClick={() => setEditing(!editing)} />
      {editing && (
        <>
          <TextRow type="password" title="Token" placeholder="ghp_…" value={draft.token} onChange={(token) => setDraft({ ...draft, token })} />
          <TextRow title="Repositorio" placeholder="usuario/proyecto" value={draft.repo} onChange={(repo) => setDraft({ ...draft, repo })} />
          <Action disabled={busy} onClick={() => { void connect(); }}>{busy ? 'Comprobando…' : 'Comprobar y guardar'}</Action>
        </>
      )}
      {message && <p className="service-note is-error" role="alert">{message}</p>}
    </Service>
  );
}

/** Claude, Cursor y cualquier otra IA que hable MCP. */
export function McpService() {
  const token = useAppStore((s) => s.token);
  const url = new URL(apiUrl('/api/mcp/sse'), window.location.origin).href;
  const config = (server: object) => JSON.stringify({ mcpServers: { recordatorios: server } }, null, 2);
  const claude = () => config({ command: 'npx', args: ['-y', 'mcp-remote', url, '--header', `Authorization: Bearer ${token}`] });
  return (
    <Service icon={<Terminal />} color="var(--orange)" title="Claude y Cursor" sub="Tu IA lee y cambia tus recordatorios">
      {token ? (
        <>
          <Action onClick={() => copy(claude(), 'Copiado: pégalo en la configuración de Claude Desktop.')}>Copiar para Claude Desktop</Action>
          <Action onClick={() => copy(config({ url: `${url}?token=${token}` }), 'Copiado: pégalo en el mcp.json de Cursor.')}>Copiar para Cursor</Action>
          <Action onClick={() => copy(url, 'Dirección copiada')}>Copiar solo la dirección</Action>
          <p className="service-note">Lo que copias lleva tu acceso dentro: no lo compartas. Tu IA podrá consultar tus rutinas y estadísticas, y crear o completar recordatorios.</p>
        </>
      ) : <p className="service-note">Entra en tu cuenta para conectarla.</p>}
    </Service>
  );
}
