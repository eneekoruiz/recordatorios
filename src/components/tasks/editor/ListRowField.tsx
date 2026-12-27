import { useRef, useState } from 'react';
import { ChevronRight } from 'lucide-react';
import { getAutoListIcon } from '../../../constants/icons';
import { useMediaQuery } from '../../../hooks/useMediaQuery';
import { useAppStore } from '../../../store/useAppStore';
import { formatSectionTitle, getSectionPeriodicity } from '../../../utils/sectionRoutine';
import type { TaskForm } from '../../../utils/taskForm';
import { ListMark } from '../../layout/sidebar/ListRow';
import { DestinationList } from '../../ui/DestinationList';
import { RowLabel } from '../../ui/FormRows';
import { MenuSurface } from '../../ui/MenuSurface';

/** En qué lista va y, si tiene, en qué sección: una sola fila y una sola lista para elegirlo. */
export function ListRowField({ form, set }: { form: TaskForm; set: (patch: Partial<TaskForm>) => void }) {
  const lists = useAppStore((state) => state.lists);
  const sections = useAppStore((state) => state.listSections);
  const [open, setOpen] = useState(false);
  const phone = useMediaQuery('(max-width: 768px)');
  const ref = useRef<HTMLButtonElement>(null);
  const list = lists.find((l) => l.id === form.categoryId);
  const name = form.categoryId === 'inbox' ? 'Bandeja de entrada' : list?.name ?? 'Bandeja de entrada';
  const section = sections.find((s) => s.id === form.sectionId && !s.deleted_at);

  const pick = (listId: string, sectionId?: string, cycleId?: string | null) => {
    // Una sección «Semanales» también dice cada cuánto se repite.
    const period = sectionId ? getSectionPeriodicity(sectionId, sections.find((s) => s.id === sectionId)?.name, sections, lists) : null;
    set({ categoryId: listId, sectionId, ...(cycleId ? { cycleId } : period ? { cycleId: `cycle_${period}` } : null) });
    setOpen(false);
  };
  const create = (listId: string, sectionName: string) => {
    const id = crypto.randomUUID();
    useAppStore.getState().addListSection({ id, listId, name: sectionName });
    pick(listId, id);
  };

  return (
    <>
      <button ref={ref} type="button" className="form-row" aria-haspopup="dialog" aria-expanded={open} onClick={() => setOpen(true)}>
        <ListMark icon={getAutoListIcon(form.categoryId === 'inbox' ? 'inbox' : list?.icon, name)} color={form.categoryId === 'inbox' ? '#0a84ff' : list?.color ?? '#0a84ff'} small />
        <RowLabel title="Lista" />
        <span className="form-row-value">{name}{section && <small>{formatSectionTitle(section.name)}</small>}</span>
        <ChevronRight size={17} className="form-row-chevron" aria-hidden="true" />
      </button>
      <MenuSurface open={open} onClose={() => setOpen(false)} asSheet={phone} anchorRef={ref} width={320} label="Elegir lista" title="¿En qué lista?">
        <DestinationList sections={sections} currentListId={form.categoryId} currentSectionId={form.sectionId} withSections onCreateSection={create} onPick={({ listId, sectionId, cycleId }) => pick(listId ?? form.categoryId, sectionId ?? undefined, cycleId)} />
      </MenuSurface>
    </>
  );
}
