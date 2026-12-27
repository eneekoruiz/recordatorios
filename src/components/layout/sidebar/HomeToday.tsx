import { useRef, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { ChevronRight } from 'lucide-react';
import type { CustomList, TaskItem } from '../../../models/Task';
import { useAppStore } from '../../../store/useAppStore';
import { HapticService } from '../../../services/HapticService';
import { SoundService } from '../../../services/SoundService';
import { formatTime } from '../../../utils/format';
import { TodayIcon } from '../../../constants/smartLists';
import { TaskCheck } from '../../tasks/card/TaskCheck';
import { ListMark, taskDropTarget } from './ListRow';

const SHOWN = 3;
const rank = { high: 0, medium: 1, low: 2, none: 3 };

/** «Hoy» en la pantalla de listas: lo siguiente se ve y se marca sin entrar en ninguna. */
export function HomeToday({ tasks, lists, dailyLeft, onOpen }: { tasks: TaskItem[]; lists: CustomList[]; dailyLeft: number; onOpen: (view: string) => void }) {
  // Lo recién marcado se queda un momento, tachado, antes de irse.
  const [leaving, setLeaving] = useState<Record<string, TaskItem>>({});
  const timers = useRef(new Map<string, number>());

  const top = tasks.filter((t) => !t.parentId || !tasks.some((p) => p.id === t.parentId));
  const rows = [...top, ...Object.values(leaving).filter((t) => !top.some((x) => x.id === t.id))]
    .sort((a, b) => +new Date(a.dueDate!) - +new Date(b.dueDate!) || rank[a.priority ?? 'none'] - rank[b.priority ?? 'none'])
    .slice(0, SHOWN);
  const rest = tasks.length - rows.filter((t) => !leaving[t.id]).length;

  const check = (task: TaskItem) => {
    const undoing = Boolean(leaving[task.id]);
    window.clearTimeout(timers.current.get(task.id));
    HapticService.notification('success');
    if (undoing) SoundService.playUncomplete(); else SoundService.playComplete();
    useAppStore.getState().toggleTask(task.id, undoing);
    if (undoing) { setLeaving(({ [task.id]: _gone, ...others }) => others); return; }
    setLeaving((now) => ({ ...now, [task.id]: task }));
    timers.current.set(task.id, window.setTimeout(() => setLeaving(({ [task.id]: _gone, ...others }) => others), 1100));
  };

  return (
    <section className="home-card home-today" aria-label="Hoy" {...taskDropTarget('smart', 'smart_today')}>
      <button type="button" className="ios-smart-card home-today-head" data-view-id="smart_today" onClick={() => onOpen('smart_today')}>
        <ListMark icon={TodayIcon} color="#0068d6" />
        <h3>Hoy</h3>
        {tasks.length > 0 && <span className="count">{tasks.length}</span>}
        <ChevronRight size={17} aria-hidden="true" />
      </button>
      {rows.length > 0 && (
        <ul>
          <AnimatePresence initial={false}>
            {rows.map((task) => {
              const due = new Date(task.dueDate!);
              const timed = due.getHours() + due.getMinutes() > 0;
              const list = lists.find((l) => l.id === task.categoryId);
              return (
                <motion.li
                  key={task.id} layout="position" style={{ ['--tint' as string]: list?.color }}
                  initial={{ opacity: 0, height: 0 }} animate={{ opacity: 1, height: 'auto' }} exit={{ opacity: 0, height: 0 }} transition={{ duration: 0.24, ease: [0.2, 0.8, 0.2, 1] }}
                >
                  <TaskCheck state={leaving[task.id] ? 'done' : 'todo'} label={leaving[task.id] ? 'Marcar como pendiente' : `Completar «${task.title}»`} onPress={() => check(task)} />
                  <button type="button" className="home-today-task" data-done={leaving[task.id] ? '' : undefined} onClick={() => window.dispatchEvent(new CustomEvent('open-task-editor', { detail: task.id }))}>
                    <span>{task.title}</span>
                    {timed && <time dateTime={due.toISOString()}>{formatTime(due)}</time>}
                  </button>
                </motion.li>
              );
            })}
          </AnimatePresence>
        </ul>
      )}
      {rest > 0 && <button type="button" className="home-today-more" onClick={() => onOpen('smart_today')}>y {rest} más</button>}
      {rows.length === 0 && (
        dailyLeft > 0
          ? <button type="button" className="home-today-more" onClick={() => onOpen('cycle_day')}>Nada con fecha. {dailyLeft === 1 ? 'Queda 1 de tu día a día' : `Quedan ${dailyLeft} de tu día a día`}</button>
          : <p className="home-today-empty">Nada para hoy</p>
      )}
    </section>
  );
}
