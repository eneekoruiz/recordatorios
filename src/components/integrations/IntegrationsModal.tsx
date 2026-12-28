import { AnimatePresence } from 'framer-motion';
import { useAppStore } from '../../store/useAppStore';
import { FormGroup } from '../ui/FormRows';
import { FormSheet } from '../ui/FormSheet';
import { AssistantIntegrations } from './AssistantIntegrations';
import { CalendarService, GitHubService, GmailService, NotionService, type Exported } from './ExportServices';
import './integrations.css';

/** Llevarse los recordatorios a otras aplicaciones y conectar asistentes con la cuenta. */
export function IntegrationsModal({ isOpen, onClose, tasks, listName = 'Recordatorios' }: Exported & { isOpen: boolean; onClose: () => void }) {
  // Las claves son de cada cuenta: al cambiar de una a otra, todo se vuelve a leer.
  const account = useAppStore((s) => `${s.userId ?? 'anonymous'}:${s.sessionGeneration}`);
  const exported = { tasks, listName };
  return (
    <AnimatePresence>
      {isOpen && (
        <FormSheet key={account} title="Integraciones" cancelLabel="Cerrar" onClose={onClose} testId="integrations-modal">
          <FormGroup title="Llévate tus recordatorios">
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
