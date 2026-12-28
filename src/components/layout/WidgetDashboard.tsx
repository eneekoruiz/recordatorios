import { useMemo } from 'react';
import { useAppStore } from '../../store/useAppStore';
import { smartSortTasks } from '../../utils/smartSort';
import { TaskCheck } from '../tasks/card/TaskCheck';

/** Lo siguiente, en pequeño: para un iframe o el widget del sistema (?widget=true). */
export function WidgetDashboard() {
  const tasks = useAppStore((s) => s.tasks);
  const cycles = useAppStore((s) => s.cycles);
  const toggleTask = useAppStore((s) => s.toggleTask);
  const next = useMemo(() => smartSortTasks(tasks, cycles).slice(0, 3), [tasks, cycles]);
  return (
    <main className="widget">
      <h1 className="form-group-label">A continuación</h1>
      {next.length ? (
        <div className="form-group">
          {next.map((task) => (
            <div key={task.id} className="form-row">
              <TaskCheck state="todo" label={`Completar ${task.title}`} onPress={() => toggleTask(task.id)} />
              <span className="form-row-text">
                <span className="form-row-title">{task.title}</span>
                {task.alerts?.length ? <span className="form-row-sub">{task.alerts.join(', ')}</span> : null}
              </span>
            </div>
          ))}
        </div>
      ) : <p>No te queda nada pendiente.</p>}
    </main>
  );
}
