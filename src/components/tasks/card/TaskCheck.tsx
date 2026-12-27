import { useState } from 'react';

interface TaskCheckProps {
  state: 'todo' | 'partial' | 'done' | 'skipped';
  label: string;
  /** De 0 a 100, para lo que se hace por pasos (3 de 8 vasos). */
  progress?: number;
  count?: number;
  blocked?: boolean;
  onPress: () => void;
}

/** El círculo de una tarea. Se rellena con el color de su lista; el rebote solo sale al tocarlo, no al abrir la vista. */
export function TaskCheck({ state, label, progress = 0, count, blocked = false, onPress }: TaskCheckProps) {
  const [popping, setPopping] = useState(false);
  return (
    <button
      type="button"
      className="task-check hit-44"
      data-state={state}
      data-blocked={blocked || undefined}
      data-pop={popping || undefined}
      aria-label={label}
      onPointerDown={(e) => e.stopPropagation()}
      onClick={(e) => {
        e.stopPropagation();
        if (!blocked && (state === 'todo' || state === 'partial')) setPopping(true);
        onPress();
      }}
      onAnimationEnd={() => setPopping(false)}
    >
      <svg viewBox="0 0 24 24" aria-hidden="true">
        <circle className="task-check-ring" cx="12" cy="12" r="11" />
        {state === 'partial' && (
          <circle className="task-check-arc" cx="12" cy="12" r="11" pathLength={100} strokeDasharray={`${progress} 100`} />
        )}
        <circle className="task-check-fill" cx="12" cy="12" r="12" />
        {state === 'skipped'
          ? <path className="task-check-skip" d="M7.6 7.4v9.2l6.4-4.6zM16.4 7.6v8.8" />
          : <path className="task-check-tick" pathLength={1} d="M7.2 12.5l3.2 3.2 6.4-6.9" />}
      </svg>
      {state === 'partial' && count ? <span className="task-check-count">{count}</span> : null}
    </button>
  );
}
