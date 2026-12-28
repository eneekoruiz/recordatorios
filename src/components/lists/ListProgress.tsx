import type { TaskItem } from '../../models/Task';
import { Meter } from '../ui/Meter';
import { formatEuro } from '../../utils/format';
import { spentThisMonth, trainedDays } from '../../utils/listOptions';

/** Compra: lo gastado este mes frente al presupuesto de la lista. */
export function ShoppingBudget({ tasks, budget }: { tasks: TaskItem[]; budget: number }) {
  const spent = spentThisMonth(tasks);
  const left = budget - spent;
  const month = new Date().toLocaleDateString('es-ES', { month: 'long' });
  return (
    <div className="list-progress" data-testid="shopping-budget" data-over={left < 0 || undefined}>
      <p><strong>{formatEuro(spent)}</strong> de {formatEuro(budget)} en {month}<span>{left >= 0 ? `Quedan ${formatEuro(left)}` : `Te has pasado ${formatEuro(-left)}`}</span></p>
      <Meter share={budget > 0 ? spent / budget : 0} color={left < 0 ? 'var(--red)' : undefined} />
    </div>
  );
}

const DAYS = ['L', 'M', 'X', 'J', 'V', 'S', 'D'];
const DAY_NAMES = ['lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado', 'domingo'];

/** Gimnasio: cómo va el objetivo de días de esta semana. */
export function GymWeek({ tasks, goal }: { tasks: TaskItem[]; goal: number }) {
  const days = trainedDays(tasks);
  const count = days.filter(Boolean).length;
  const today = (new Date().getDay() + 6) % 7;
  return (
    <div className="list-progress gym-week" data-testid="gym-week">
      <p>
        <strong>{count} de {goal}</strong> {goal === 1 ? 'día' : 'días'} esta semana
        {count >= goal && <span>Objetivo cumplido</span>}
      </p>
      <ol>
        {days.map((trained, i) => (
          <li key={DAY_NAMES[i]} data-done={trained || undefined} data-today={i === today || undefined}>
            <span aria-hidden="true">{DAYS[i]}</span><span className="sr-only">{DAY_NAMES[i]}: {trained ? 'entrenado' : 'sin entrenar'}</span>
          </li>
        ))}
      </ol>
    </div>
  );
}
