import { useEffect, useRef, useState } from 'react';
import { Calendar, FileText, GitBranch, Mail, Terminal } from 'lucide-react';
import type { TaskItem } from '../../models/Task';
import { HapticService } from '../../services/HapticService';
import { IntegrationService } from '../../services/IntegrationService';
import { useAppStore } from '../../store/useAppStore';
import { apiUrl } from '../../sync/syncManager';
import { getAccountSettings, saveAccountSettings } from '../../utils/accountSettings';
import { downloadIcsFile } from '../../utils/icsExporter';
import { LinkRow, TextRow } from '../ui/FormRows';
import { Action, copy, openTab, Service, toast } from './Service';

export interface Exported { tasks: TaskItem[]; listName: string }

const fileName = (listName: string) => listName.toLowerCase().replace(/\s+/g, '_');
const NOT_SAVED = 'No se pudieron guardar. Revisa el espacio del dispositivo e inténtalo de nuevo.';

export function CalendarService({ tasks, listName }: Exported) {
  return (
    <Service icon={<Calendar />} color="var(--red)" title="Calendario" sub="Google, Apple u Outlook">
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

const NOTION_KEYS = { apiKey: 'notion_api_key', databaseId: 'notion_db_id' };

export function NotionService({ tasks, listName }: Exported) {
  const userId = useAppStore((s) => s.userId);
  const [saved, setSaved] = useState(() => ({ apiKey: '', databaseId: '', ...getAccountSettings<{ apiKey?: string; databaseId?: string }>(userId, 'notion', {}, NOTION_KEYS) }));
  const [draft, setDraft] = useState(saved);
  const [editing, setEditing] = useState(false);
  const [error, setError] = useState('');
  const change = (next: Partial<typeof draft>) => { setError(''); setDraft({ ...draft, ...next }); };
  const save = () => {
    HapticService.selection();
    const next = { apiKey: draft.apiKey.trim(), databaseId: draft.databaseId.trim() };
    if (!saveAccountSettings(userId, 'notion', next, NOTION_KEYS)) return setError(NOT_SAVED);
    setSaved(next);
    setDraft(next);
    toast('Clave de Notion guardada');
  };
  return (
    <Service icon={<FileText />} color="var(--ink-2)" title="Notion" sub="Como tabla o en CSV">
      <Action onClick={() => copy(IntegrationService.exportToNotionMarkdown(tasks, listName), 'Tabla copiada: pégala en tu página de Notion.')}>Copiar como tabla</Action>
      <Action onClick={() => { HapticService.selection(); IntegrationService.downloadNotionCsv(tasks, `${fileName(listName)}_notion.csv`); }}>Descargar en CSV</Action>
      <LinkRow title="Clave de Notion" value={saved.apiKey && saved.databaseId ? 'Guardada' : 'Sin poner'} open={editing} onClick={() => setEditing(!editing)} />
      {editing && (
        <>
          <TextRow type="password" title="Clave" placeholder="secret_…" value={draft.apiKey} onChange={(apiKey) => change({ apiKey })} />
          <TextRow title="Base de datos" placeholder="Su ID" value={draft.databaseId} onChange={(databaseId) => change({ databaseId })} />
          <Action onClick={save}>Guardar la clave</Action>
          <p className="service-note">Se guarda solo en este dispositivo. De momento la tabla se lleva a mano.</p>
          {error && <p className="service-note is-error" role="alert">{error}</p>}
        </>
      )}
    </Service>
  );
}

const GITHUB_KEYS = { token: 'github_token', repo: 'github_repo', username: 'github_user' };
const GITHUB_API = 'https://api.github.com';
const githubHeaders = (token: string) => ({ Authorization: `Bearer ${token}`, Accept: 'application/vnd.github+json' });

export function GitHubService({ tasks, listName }: Exported) {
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
      {saved.username && saved.repo && <Action disabled={busy} onClick={() => { void createIssue(); }}>Crear una incidencia en {saved.repo}</Action>}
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
