import { useRef, type ComponentType, type CSSProperties, type DragEvent, type MouseEvent, type PointerEvent, type ReactNode } from 'react';
import { motion, type HTMLMotionProps } from 'framer-motion';
import { HapticService } from '../../../services/HapticService';
import { onTint } from '../../../utils/tint';
import { extractDraggedTaskId, handleSidebarTaskDrop, hasTaskDragPayload, type SidebarDropType } from '../../../utils/sidebarDrop';

export type IconType = ComponentType<{ size?: number; strokeWidth?: number; color?: string }>;

/** La marca de una lista: su color y su icono, siempre con el mismo dibujo. */
export function ListMark({ icon: Icon, color, small = false }: { icon: IconType; color: string; small?: boolean }) {
  const ink = onTint(color);
  return (
    <span className="list-mark" data-small={small || undefined} style={{ '--tint': color, color: ink } as CSSProperties} aria-hidden="true">
      <Icon size={small ? 14 : 18} strokeWidth={2.2} color={ink} />
    </span>
  );
}

/** Para soltar encima un recordatorio arrastrado. `data-task-drop-*` es lo que lee el arrastre con el dedo. */
export function taskDropTarget(type?: SidebarDropType, id?: string) {
  if (!type || !id) return null;
  const mark = (el: Element, on: boolean) => el.classList.toggle('sidebar-task-drop-over', on);
  return {
    'data-task-drop-type': type,
    'data-task-drop-id': id,
    onDragOver: (e: DragEvent<HTMLElement>) => {
      if (!hasTaskDragPayload(e)) return;
      e.preventDefault();
      e.stopPropagation();
      e.dataTransfer.dropEffect = 'move';
      mark(e.currentTarget, true);
    },
    onDragLeave: (e: DragEvent<HTMLElement>) => mark(e.currentTarget, false),
    onDrop: (e: DragEvent<HTMLElement>) => {
      mark(e.currentTarget, false);
      const taskId = extractDraggedTaskId(e);
      if (!taskId) return;
      e.preventDefault();
      e.stopPropagation();
      handleSidebarTaskDrop(taskId, type, id);
    },
  };
}

/** Mantener pulsado (o clic derecho) abre el menú; el toque que llega al soltar no entra en la lista. */
export function usePressMenu(onMenu: ((el: HTMLElement) => void) | undefined) {
  const timer = useRef<number | undefined>(undefined);
  const start = useRef({ x: 0, y: 0 });
  const opened = useRef(false);
  const cancel = () => { window.clearTimeout(timer.current); timer.current = undefined; };
  const open = (el: HTMLElement) => { HapticService.impact('medium'); onMenu?.(el); };
  return {
    cancel,
    pressedLong: () => { const was = opened.current; opened.current = false; return was; },
    handlers: {
      onPointerDown: (e: PointerEvent<HTMLElement>) => {
        opened.current = false;
        if (e.button || !onMenu) return;
        const el = e.currentTarget;
        start.current = { x: e.clientX, y: e.clientY };
        cancel();
        timer.current = window.setTimeout(() => { opened.current = true; open(el); }, 420);
      },
      onPointerMove: (e: PointerEvent<HTMLElement>) => {
        if (timer.current && Math.hypot(e.clientX - start.current.x, e.clientY - start.current.y) > 10) cancel();
      },
      onPointerUp: cancel,
      onPointerCancel: cancel,
      onContextMenu: (e: MouseEvent<HTMLElement>) => {
        if (!onMenu) return;
        e.preventDefault();
        e.stopPropagation();
        cancel();
        // En Android llega además del temporizador: solo cuenta uno.
        if (!opened.current) open(e.currentTarget);
      },
    },
  };
}

interface ListRowProps extends Omit<HTMLMotionProps<'div'>, 'children' | 'onSelect'> {
  mark: ReactNode;
  name: string;
  hint?: { text: string; tone?: 'warn' } | null;
  count?: number;
  active?: boolean;
  onSelect: () => void;
  onMenu?: (el: HTMLElement) => void;
  /** Lo que va a la derecha del número: la flecha de una carpeta, los controles de «Editar». */
  children?: ReactNode;
}

/** Una lista en la pantalla principal. La misma fila para las tuyas, las ancladas, la bandeja y la papelera. */
export function ListRow({ mark, name, hint, count, active = false, onSelect, onMenu, className = '', children, ...rest }: ListRowProps) {
  const press = usePressMenu(onMenu);
  return (
    <motion.div
      {...rest}
      {...press.handlers}
      className={`ios-list-item list-row${active ? ' active' : ''} ${className}`.trim()}
      onClick={() => { if (!press.pressedLong()) onSelect(); }}
      onDragStart={(...args) => { press.cancel(); rest.onDragStart?.(...args); }}
    >
      <button type="button" className="list-row-main" aria-current={active ? 'page' : undefined}>
        {mark}
        <span className="list-row-text">
          <span className="title">{name}</span>
          {hint && <small data-tone={hint.tone}>{hint.text}</small>}
        </span>
        {/* Un cero no reclama atención. */}
        {count ? <span className="count">{count}</span> : null}
      </button>
      {children}
    </motion.div>
  );
}
