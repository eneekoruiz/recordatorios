import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Bot, Cpu, MessageCircle, Send } from 'lucide-react';
import { apiUrl } from '../../sync/syncManager';
import { useAppStore } from '../../store/useAppStore';
import { FormGroup, RowLabel } from '../ui/FormRows';
import { ChannelLink } from './ChannelLink';
import { McpService } from './ExportServices';
import { plural } from '../../utils/format';
import { Action, Service, toast } from './Service';

const AUTOMATIONS = [
  { key: 'egela', name: 'Apuntes de eGela', sub: 'A Google Drive, en PDF', when: 'Lunes, 5:00', priority: 'medium' as const, title: 'Sincronizar eGela y volcar apuntes a Google Drive', description: 'Automatización periódica Antigravity (Lunes 05:00). Descarga moodle-dl y convierte enlaces a PDF.' },
  { key: 'icloud', name: 'Fotos de iCloud', sub: 'Las nuevas, clasificadas en álbumes', when: 'Domingos, 3:00', priority: 'low' as const, title: 'Revisar y clasificar fotos nuevas de iCloud', description: 'Automatización periódica Antigravity (Domingos 03:00). Smart Gallery triaje y reconciliación por IA.' },
  { key: 'temp', name: 'Limpieza de archivos', sub: 'Temporales y descargas viejas', when: 'Día 1, 4:00', priority: 'low' as const, title: 'Limpiar archivos temporales y descargas obsoletas', description: 'Automatización periódica Antigravity (Día 1 de mes 04:00). Clean temp safe y mantenimiento Downloads.' },
];

function Steps({ title, children }: { title: string; children: ReactNode }) {
  return <details className="service-steps"><summary>{title}</summary>{children}</details>;
}

export function AssistantIntegrations() {
  const userId = useAppStore(state => state.userId);
  const generation = useAppStore(state => state.sessionGeneration);
  const identity = `${userId ?? 'anonymous'}:${generation}`;
  const [status, setStatus] = useState<{ identity: string; message: string; busy: boolean } | null>(null);
  const [automationsMessage, setAutomationsMessage] = useState<string | null>(null);
  const [loadingAutomations, setLoadingAutomations] = useState(false);
  const controller = useRef<AbortController | null>(null);
  useEffect(() => () => controller.current?.abort(), [identity]);
  const current = status?.identity === identity ? status : null;

  async function checkAccount() {
    controller.current?.abort();
    const request = new AbortController();
    controller.current = request;
    const timer = window.setTimeout(() => request.abort(), 8000);
    setStatus({ identity, message: 'Comprobando tu cuenta…', busy: true });
    const stillCurrent = () => {
      const state = useAppStore.getState();
      return identity === `${state.userId ?? 'anonymous'}:${state.sessionGeneration}` && controller.current === request;
    };
    try {
      const token = useAppStore.getState().token;
      if (!token || !userId) throw new Error('Inicia sesión para comprobar tu cuenta.');
      const response = await fetch(apiUrl('/api/helen/status'), { headers: { Authorization: `Bearer ${token}` }, signal: request.signal });
      if (!response.ok) throw new Error(response.status === 404
        ? 'Este servidor todavía no tiene la conexión con Helen.'
        : response.status === 401 ? 'La sesión ha caducado. Vuelve a iniciar sesión.' : 'No se pudo comprobar. Inténtalo de nuevo.');
      const result: unknown = await response.json();
      if (!result || typeof result !== 'object' || !('accountId' in result) || result.accountId !== userId
        || !('syncAvailable' in result) || result.syncAvailable !== true) throw new Error('No se pudo verificar que la conexión sea de tu cuenta.');
      if (stillCurrent()) setStatus({ identity, message: 'Tu cuenta está lista. Falta conectarla desde los ajustes de Helen.', busy: false });
    } catch (error) {
      if (stillCurrent()) setStatus({ identity, message: request.signal.aborted ? 'La comprobación tardó demasiado. Puedes volver a intentarlo.' : (error as Error).message, busy: false });
    } finally {
      window.clearTimeout(timer);
    }
  }

  async function checkAutomationsStatus() {
    const token = useAppStore.getState().token;
    if (!token || !userId) {
      setAutomationsMessage('Inicia sesión para consultar el catálogo.');
      return;
    }
    setLoadingAutomations(true);
    setAutomationsMessage('Consultando el catálogo…');
    try {
      const res = await fetch(apiUrl('/api/automations'), {
        headers: { Authorization: `Bearer ${token}` },
        signal: AbortSignal.timeout(8000)
      });
      if (!res.ok) throw new Error('No se pudo consultar el catálogo.');
      const data = await res.json();
      if (data.verification !== 'catalog-only' || !Array.isArray(data.automations)) {
        throw new Error('El servidor devolvió un catálogo no válido.');
      }
      setAutomationsMessage(`Hay ${plural(data.automations.length, 'automatización', 'automatizaciones')} en el catálogo. Desde aquí no se ve si se están ejecutando.`);
    } catch {
      setAutomationsMessage('No se pudo consultar el catálogo.');
    } finally {
      setLoadingAutomations(false);
    }
  }

  function syncAutomationsToTasks() {
    {
      const state = useAppStore.getState();
      const existing = Object.values(state.tasks || {});
      const now = new Date();
      const currentIso = now.toISOString();


      const toAdd = AUTOMATIONS.filter(a =>
        !existing.some(t => t && !t.deleted_at && t.title.toLowerCase().includes(a.key))
      ).map(a => ({
        title: a.title,
        description: a.description,
        canAiExecute: true,
        status: 'pending' as const,
        priority: a.priority,
        created_at: currentIso,
        updated_at: currentIso,
        type: 'task' as const,
        version: 1
      }));

      if (toAdd.length > 0) {
        state.addTasksBatch(toAdd);
        toast(`${plural(toAdd.length, 'recordatorio añadido', 'recordatorios añadidos')}`);
      } else {
        toast('Ya las tenías en tus recordatorios');
      }
    }
  }

  return (
    <FormGroup title="Asistentes">
      <McpService />
      <Service icon={<Bot />} color="var(--indigo)" title="Helen y Alexa" sub="Tus tareas, también en Helen">
        <Action disabled={current?.busy === true} onClick={() => { void checkAccount(); }}>{current?.busy ? 'Comprobando…' : 'Comprobar mi cuenta'}</Action>
        <p role="status" className="service-note">{current?.message ?? 'Sin comprobar todavía.'}</p>
        <Steps title="Cómo conectar o desconectar Helen">
          <ol>
            <li>En el chat privado de Helen, abre Ajustes → Recordatorios.</li>
            <li>Escribe la dirección de esta aplicación y entra allí con tu cuenta.</li>
            <li>Para dejarlo, pulsa Desconectar Recordatorios en Helen. Las tareas se quedan aquí.</li>
          </ol>
          <p>Alexa usa la conexión de Helen, así que su servidor tiene que estar encendido.</p>
        </Steps>
      </Service>
      <Service icon={<Send />} color="var(--accent)" title="Telegram" sub="Con el bot de Helen">
        <ChannelLink key={`${identity}:telegram`} channel="telegram" />
        <Steps title="Qué hace falta para usar Telegram">
          <ol>
            <li>Conecta antes Helen con esta cuenta.</li>
            <li>Pon en Helen el token de tu bot y quién puede usarlo.</li>
            <li>Prueba a crear, consultar y completar una tarea desde tu chat privado.</li>
          </ol>
          <p>No pegues tokens ni contraseñas en un chat.</p>
        </Steps>
      </Service>
      <Service icon={<MessageCircle />} color="var(--green)" title="WhatsApp" value="Sin configurar">
        <ChannelLink key={`${identity}:whatsapp`} channel="whatsapp" />
        <Steps title="Qué falta para usar WhatsApp">
          <p>Un número y una cuenta de WhatsApp Business, con sus permisos y su webhook. Antes de activarlo conviene mirar lo que cuesta y sus normas de mensajería.</p>
        </Steps>
      </Service>
      <Service icon={<Cpu />} color="var(--ink-2)" title="Automatizaciones" sub="Las que hace tu ordenador">
        {AUTOMATIONS.map((a) => <div key={a.key} className="form-row"><RowLabel title={a.name} sub={a.sub} /><span className="form-row-value">{a.when}</span></div>)}
        <Action onClick={syncAutomationsToTasks}>Añadirlas a mis recordatorios</Action>
        <Action disabled={loadingAutomations} onClick={() => { void checkAutomationsStatus(); }}>{loadingAutomations ? 'Consultando…' : 'Consultar el catálogo'}</Action>
        {automationsMessage && <p role="status" className="service-note">{automationsMessage}</p>}
      </Service>
    </FormGroup>
  );
}
