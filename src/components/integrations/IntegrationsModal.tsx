import { AnimatePresence } from 'framer-motion';
import type { TaskItem } from '../../models/Task';
import { useAppStore } from '../../store/useAppStore';
import { FormGroup } from '../ui/FormRows';
import { FormSheet } from '../ui/FormSheet';
import { AssistantIntegrations } from './AssistantIntegrations';
import { CalendarService, GitHubService, GmailService } from './ExportServices';
import type { Exported } from './exported';
import { NotionService } from './NotionService';
import './integrations.css';

/** Llevarse los recordatorios a otras aplicaciones y conectar asistentes con la cuenta. */
export function IntegrationsModal({ isOpen, onClose, tasks, listName }: { isOpen: boolean; onClose: () => void; tasks: TaskItem[]; /** Sin lista, van todos. */ listName?: string }) {
  // Las claves son de cada cuenta: al cambiar de una a otra, todo se vuelve a leer.
  const account = useAppStore((s) => `${s.userId ?? 'anonymous'}:${s.sessionGeneration}`);
  const exported: Exported = { tasks, listName: listName ?? 'Recordatorios', scope: listName ? `«${listName}»` : 'todos tus recordatorios' };
  return (
    <AnimatePresence>
      {isOpen && (
        <FormSheet key={account} title="Integraciones" cancelLabel="Cerrar" onClose={onClose} testId="integrations-modal">
          <FormGroup title={`Llévate ${exported.scope}`}>
            <CalendarService {...exported} />
            <NotionService {...exported} />
            <GitHubService {...exported} />
            <GmailService />
          </FormGroup>
          <AssistantIntegrations />
        </FormSheet>
      )}
    </AnimatePresence>
  );
}
