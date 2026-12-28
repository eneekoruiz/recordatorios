import { useEffect, useRef, useState } from 'react';
import { FileText } from 'lucide-react';
import { HapticService } from '../../services/HapticService';
import { IntegrationService } from '../../services/IntegrationService';
import { connectNotion, notionRow, syncWithNotion } from '../../services/notion';
import { isTaskActuallyCompletedInCurrentPeriod } from '../../services/TaskService';
import { useAppStore } from '../../store/useAppStore';
import { getAccountSettings, saveAccountSettings } from '../../utils/accountSettings';
import { LinkRow, TextRow } from '../ui/FormRows';
import { fileName, NOT_SAVED, type Exported } from './exported';
import { Action, copy, openTab, Service, toast } from './Service';

const LEGACY_KEYS = { apiKey: 'notion_api_key', databaseId: 'notion_db_id' };
/** `databaseId` es el enlace que se pegó; lo demás lo contesta Notion al comprobarlo. */
const EMPTY = { apiKey: '', databaseId: '', source: '', name: '', url: '' };

export function NotionService({ tasks, listName, scope }: Exported) {
  const userId = useAppStore((s) => s.userId);
  const token = useAppStore((s) => s.token);
  const [saved, setSaved] = useState(() => ({ ...EMPTY, ...getAccountSettings<Partial<typeof EMPTY>>(userId, 'notion', {}, LEGACY_KEYS) }));
  const [draft, setDraft] = useState(saved);
  const [editing, setEditing] = useState(false);
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const request = useRef<AbortController | null>(null);
  // Al cerrar la hoja o cambiar de cuenta, lo que estuviera en marcha se corta.
  useEffect(() => () => request.current?.abort(), []);

  const work = async (label: string, task: (signal: AbortSignal) => Promise<void>) => {
    if (busy) return;
    HapticService.selection();
    const controller = new AbortController();
    request.current = controller;
    setError('');
    setBusy(label);
    try {
      await task(controller.signal);
    } catch (reason) {
      if (!controller.signal.aborted) setError((reason as Error).message);
    } finally {
      if (!controller.signal.aborted) setBusy('');
    }
  };

  const connect = () => work('Comprobando…', async (signal) => {
    const apiKey = draft.apiKey.trim();
    const databaseId = draft.databaseId.trim();
    if (!apiKey || !databaseId) throw new Error('Pega la clave y el enlace de tu página.');
    const next = { apiKey, databaseId, ...await connectNotion(apiKey, databaseId, token, signal) };
    if (!saveAccountSettings(userId, 'notion', next, LEGACY_KEYS)) throw new Error(NOT_SAVED);
    setSaved(next);
    setDraft(next);
    setEditing(false);
    toast(`Conectado con «${next.name}»`);
  });

  const send = () => work('Mirando la tabla…', async (signal) => {
    const ids = tasks.map((task) => task.id);
    const { sent, ticked } = await syncWithNotion({
      key: saved.apiKey, source: saved.source, token, signal,
      read: () => {
        const { tasks: now, lists, listSections, cycles } = useAppStore.getState();
        const names = new Map(lists.map((list) => [list.id, list.name]));
        return new Map(ids.flatMap((id) => {
          const task = now[id];
          if (!task || task.deleted_at || task.type === 'log') return [];
          return [[id, notionRow(task, names.get(task.categoryId ?? '') ?? '', isTaskActuallyCompletedInCurrentPeriod(task, cycles, listSections, lists))]];
        }));
      },
      deleted: () => Object.values(useAppStore.getState().tasks).flatMap((task) => (task.deleted_at ? task.id : [])),
      onTicked: (id, when) => useAppStore.getState().toggleTask(id, false, when),
      onProgress: (done, total) => setBusy(`Enviando ${Math.min(done + 1, total)} de ${total}…`),
    });
    const fromNotion = ticked ? ` ${ticked === 1 ? 'Uno estaba hecho' : `${ticked} estaban hechos`} allí y ya lo ${ticked === 1 ? 'está' : 'están'} aquí.` : '';
    toast(`${sent ? 'Notion está al día.' : 'Notion ya estaba al día.'}${fromNotion}`);
  });

  const account = Boolean(token && userId && !userId.startsWith('local_guest'));
  const connected = account && Boolean(saved.apiKey && saved.source);
  return (
    <Service icon={<FileText />} color="var(--ink-2)" title="Notion" sub="En una tabla, siempre al día" value={connected ? 'Conectado' : undefined}>
      {connected && <Action disabled={Boolean(busy)} onClick={() => { void send(); }}>{!editing && busy ? busy : `Enviar ${scope}`}</Action>}
      {connected && saved.url && <Action onClick={() => openTab(saved.url)}>Abrir «{saved.name}» en Notion</Action>}
      {connected && !editing && <p className="service-note">Cada envío actualiza lo que ya estaba, sin repetirlo. Lo que marques como hecho en Notion se marca también aquí.</p>}
      <Action onClick={() => copy(IntegrationService.exportToNotionMarkdown(tasks, listName), 'Tabla copiada: pégala en tu página de Notion.')}>Copiar como tabla</Action>
      <Action onClick={() => { HapticService.selection(); IntegrationService.downloadNotionCsv(tasks, `${fileName(listName)}_notion.csv`); }}>Descargar en CSV</Action>
      <LinkRow title="Cuenta de Notion" value={connected ? 'Conectada' : 'Sin conectar'} open={editing} onClick={() => { setError(''); setEditing(!editing); }} />
      {editing && !account && <p className="service-note">Entra en tu cuenta para conectarla.</p>}
      {editing && account && (
        <>
          <p className="service-note">1. Crea una integración en Notion y copia su clave.<br />2. En la página donde quieras la tabla, abre ··· → Conexiones y elige tu integración.<br />3. Copia el enlace de esa página. La tabla se crea sola.</p>
          <Action onClick={() => openTab('https://www.notion.so/profile/integrations')}>Crear la integración</Action>
          <TextRow type="password" title="Clave" placeholder="ntn_…" value={draft.apiKey} onChange={(apiKey) => { setError(''); setDraft({ ...draft, apiKey }); }} />
          <TextRow type="url" title="Página" placeholder="Pega su enlace" value={draft.databaseId} onChange={(databaseId) => { setError(''); setDraft({ ...draft, databaseId }); }} />
          <Action disabled={Boolean(busy)} onClick={() => { void connect(); }}>{busy || 'Comprobar y guardar'}</Action>
          <p className="service-note">La clave se guarda solo en este dispositivo.</p>
        </>
      )}
      {error && <p className="service-note is-error" role="alert">{error}</p>}
    </Service>
  );
}
