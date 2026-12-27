import { useEffect, useEffectEvent, useRef, useState, type MouseEvent, type RefObject } from 'react';
import { motion, useIsPresent, useReducedMotion } from 'framer-motion';

interface Rect { top: number; left: number; width: number; height: number }

interface SpotlightBackdropProps {
  /** Lo que se queda nítido: el hueco lo sigue aunque la lista se desplace. */
  getTarget: () => HTMLElement | null;
  /** Hoja del móvil: si tapa el elemento, la lista sube para dejarlo a la vista. */
  sheetRef?: RefObject<HTMLElement | null>;
  onClose: () => void;
}

const PADDING = 4, RADIUS = 14;
const LIFT_MS = 420, LIFT_EASE = 'cubic-bezier(0.32, 0.72, 0, 1)';

const near = (a: Rect, b: Rect) => (['top', 'left', 'width', 'height'] as const).every((side) => Math.abs(a[side] - b[side]) < 0.5);
const read = (el: HTMLElement | null): Rect | null => {
  if (!el) return null;
  const { top, left, width, height } = el.getBoundingClientRect();
  return { top, left, width, height };
};

/** El contenedor con desplazamiento, aunque ahora quepa todo. */
function scrollParent(el: HTMLElement): HTMLElement | null {
  let node = el.parentElement;
  while (node && node !== document.body) {
    if (/auto|scroll/.test(getComputedStyle(node).overflowY)) return node;
    node = node.parentElement;
  }
  return null;
}

/** Listas levantadas para dejar el elemento sobre la hoja, con los estilos que tenían. */
const lifted = new WeakMap<HTMLElement, { transform: string; transition: string; token: number }>();

/** Rectángulo redondeado como trazado SVG, para recortar el hueco. */
const roundedRect = (x: number, y: number, w: number, h: number, r: number) =>
  `M${x + r} ${y}H${x + w - r}A${r} ${r} 0 0 1 ${x + w} ${y + r}V${y + h - r}A${r} ${r} 0 0 1 ${x + w - r} ${y + h}` +
  `H${x + r}A${r} ${r} 0 0 1 ${x} ${y + h - r}V${y + r}A${r} ${r} 0 0 1 ${x + r} ${y}Z`;

/** Fondo del menú de una fila: todo se desenfoca menos ella, para que se vea sobre qué se actúa. */
export function SpotlightBackdrop({ getTarget, sheetRef, onClose }: SpotlightBackdropProps) {
  const still = useReducedMotion();
  const target = useEffectEvent(getTarget);
  const sheet = useEffectEvent(() => sheetRef?.current ?? null);
  const [rect, setRect] = useState<Rect | null>(() => read(getTarget()));
  const [viewport, setViewport] = useState(() => ({ w: window.innerWidth, h: window.innerHeight }));

  // El hueco sigue al elemento: con cada desplazamiento y, mientras la lista sube o baja, en cada fotograma.
  const trackRef = useRef<(ms: number) => void>(() => {});
  useEffect(() => {
    let frame = 0, until = 0;
    const loop = () => {
      const next = read(target());
      if (next) setRect((prev) => (prev && near(prev, next) ? prev : next));
      frame = performance.now() < until ? requestAnimationFrame(loop) : 0;
    };
    const measure = () => { if (!frame) frame = requestAnimationFrame(loop); };
    trackRef.current = (ms) => { until = Math.max(until, performance.now() + ms); measure(); };
    const onResize = () => { setViewport({ w: window.innerWidth, h: window.innerHeight }); measure(); };
    window.addEventListener('scroll', measure, { capture: true, passive: true });
    window.addEventListener('resize', onResize);
    return () => {
      cancelAnimationFrame(frame);
      trackRef.current = () => {};
      window.removeEventListener('scroll', measure, true);
      window.removeEventListener('resize', onResize);
    };
  }, []);

  // Móvil: si la hoja tapa el elemento, la lista sube lo justo y vuelve a su sitio al cerrar.
  const lowerRef = useRef<(() => void) | null>(null);
  useEffect(() => {
    const panel = sheet();
    const el = target();
    const parent = el && scrollParent(el);
    // Se mueve el contenido de la lista (no la lista): así queda recortado bajo la cabecera.
    const content = (parent?.firstElementChild as HTMLElement | null) ?? parent;
    if (!panel || !el || !content) return;
    const box = el.getBoundingClientRect();
    const shift = Math.round(Math.min(box.bottom - (window.innerHeight - panel.offsetHeight - 12), box.top - 64));
    if (shift <= 0) return;
    const saved = lifted.get(content) ?? { transform: content.style.transform, transition: content.style.transition, token: 0 };
    const token = saved.token + 1;
    lifted.set(content, { ...saved, token });
    content.style.transition = still ? 'none' : `transform ${LIFT_MS}ms ${LIFT_EASE}`;
    content.style.transform = `translateY(${-shift}px)`;
    trackRef.current(LIFT_MS + 40);
    let lowered = false;
    const lower = () => {
      if (lowered) return;
      lowered = true;
      content.style.transform = saved.transform;
      trackRef.current(LIFT_MS + 40);
      window.setTimeout(() => {
        if (lifted.get(content)?.token !== token) return;
        content.style.transition = saved.transition;
        lifted.delete(content);
      }, still ? 0 : LIFT_MS + 40);
    };
    lowerRef.current = lower;
    return () => {
      lower();
      content.style.transition = saved.transition;
    };
  }, [still]);

  // Al empezar a cerrarse, la lista vuelve ya, a la vez que se va el fondo.
  const present = useIsPresent();
  useEffect(() => { if (!present) lowerRef.current?.(); }, [present]);

  // En el móvil las filas van de lado a lado: el hueco deja un margen con el borde.
  const edge = sheetRef ? 8 : 0;
  let hole: { x: number; y: number; w: number; h: number; r: number } | null = null;
  if (rect) {
    const x = Math.max(edge, rect.left - PADDING), y = Math.max(0, rect.top - PADDING);
    const w = Math.min(viewport.w - edge, rect.left + rect.width + PADDING) - x;
    const h = Math.min(viewport.h - y, rect.height + PADDING * 2);
    if (w > 0 && h > 0) hole = { x, y, w, h, r: Math.min(RADIUS, w / 2, h / 2) };
  }
  const clipPath = hole ? `path(evenodd, 'M0 0H${viewport.w}V${viewport.h}H0Z${roundedRect(hole.x, hole.y, hole.w, hole.h, hole.r)}')` : undefined;
  const place = hole && { top: hole.y, left: hole.x, width: hole.w, height: hole.h, borderRadius: hole.r };
  const fade = { initial: { opacity: 0 }, animate: { opacity: 1 }, exit: { opacity: 0 }, transition: { duration: still ? 0 : 0.2 } };
  const close = { onClick: onClose, onWheel: onClose, onContextMenu: (e: MouseEvent) => { e.preventDefault(); onClose(); } };

  return (
    <>
      <motion.div {...fade} aria-hidden="true" data-spotlight-backdrop="" className="menu-blur" style={{ clipPath, WebkitClipPath: clipPath }} {...close} />
      {place && (
        <>
          <motion.div {...fade} aria-hidden="true" className="menu-lift" style={place} />
          {/* Tocar la propia fila también cierra el menú. */}
          <div aria-hidden="true" className="menu-lift-hit" style={place} {...close} />
        </>
      )}
    </>
  );
}
