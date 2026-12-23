// Recordatorios dentro de un marco (Helen la abre así). Es lo primero que importa main.tsx: el pase se quita de la
// dirección antes de nada y el resto de la app puede contar con que hay almacenamiento.

const page = typeof window === 'undefined' ? undefined : window;

/** Abierta desde Helen (`?en=helen`): sin avisos de instalar ni tutoriales encima. */
export const insideHelen = new URLSearchParams(page?.location?.search).get('en') === 'helen';
/** Dentro de un marco el almacenamiento puede estar vacío o no existir. */
export const insideFrame = Boolean(page) && page!.self !== page!.top;

/** `#pase=<código>&ir=<destino>`, tal como lo manda Helen. */
export function readFragment(hash = ''): { code: string | null; target: string | null } {
  const params = new URLSearchParams(hash.replace(/^#/, ''));
  return { code: params.get('pase'), target: params.get('ir') };
}

export const fromHelen = readFragment(page?.location?.hash);
if (fromHelen.code || fromHelen.target) page!.history.replaceState(null, '', page!.location.pathname + page!.location.search);

/** Con el almacenamiento bloqueado, solo nombrar `localStorage` ya falla: se cambia por uno en memoria. */
export function ensureStorage(target: any, name: 'localStorage' | 'sessionStorage'): void {
  try {
    target[name].getItem('');
  } catch {
    const values = new Map<string, string>();
    const memory = {
      getItem: (key: string) => values.get(String(key)) ?? null,
      setItem: (key: string, value: string) => { values.set(String(key), String(value)); },
      removeItem: (key: string) => { values.delete(String(key)); },
      clear: () => values.clear(),
      key: (index: number) => [...values.keys()][index] ?? null,
      get length() { return values.size; },
    };
    Object.defineProperty(target, name, { configurable: true, value: memory });
  }
}
if (insideFrame) {
  ensureStorage(page, 'localStorage');
  ensureStorage(page, 'sessionStorage');
  // Sin origen propio también falla al nombrarlo; quitándolo, el resto de la app ve que no lo hay y sigue.
  try { void navigator.serviceWorker; } catch { delete (Navigator.prototype as any).serviceWorker; }
}
