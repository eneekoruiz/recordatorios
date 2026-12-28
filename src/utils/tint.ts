/**
 * Blanco o tinta oscura sobre el color de una lista: el blanco se pierde sobre los amarillos y los claros.
 * Una marca gruesa aguanta más que unas letras (`text`).
 */
export function onTint(color?: string | null, text = false): string {
  const hex = /^#([0-9a-f]{6}|[0-9a-f]{3})$/i.exec((color ?? '').trim())?.[1];
  if (!hex) return '#ffffff';
  const full = hex.length === 3 ? hex.replace(/./g, (c) => c + c) : hex;
  const [r, g, b] = [0, 2, 4].map((i) => {
    const v = parseInt(full.slice(i, i + 2), 16) / 255;
    return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b > (text ? 0.3 : 0.52) ? '#1b1b1f' : '#ffffff';
}
