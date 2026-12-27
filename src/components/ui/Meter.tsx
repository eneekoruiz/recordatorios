import type { CSSProperties } from 'react';

/** Una barra de progreso. El número va siempre escrito al lado: la barra solo lo hace visible. */
export function Meter({ share, color }: { share: number; color?: string }) {
  return <span className="progress-bar" style={{ '--share': Math.max(0, Math.min(1, share)), ...(color ? { '--tint': color } : null) } as CSSProperties} aria-hidden="true" />;
}
