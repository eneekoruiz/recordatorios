/** «¿Cuánto es 12 por 8?», «el 20 % de 45», «suma 12, 8 y 5,50»: la cuenta, o null si no es una cuenta. */
export function readSum(text: string): { expression: string; result: number } | null {
  let t = ` ${text.toLowerCase().replace(/[¿?=]/g, ' ').replace(/(\d),(\d)/g, '$1.$2')} `;
  const adding = /^\s*(?:suma(?:me)?|cu[aá]nto\s+suman?)\s/.test(t);
  t = t.replace(/^\s*(?:(?:cu[aá]nto|qu[eé])\s+(?:es|son|hace|hacen|da|dan|suman?)|calcula(?:me)?|suma(?:me)?)\s/, ' ');
  if (adding) t = t.replace(/\s*,\s*|\s+y\s+/g, ' + ');
  t = t.replace(/(?:el\s+)?(\d+(?:\.\d+)?)\s*(?:%|por\s+ciento)\s*(?:de|a)\s+/g, ' $1 / 100 * ')
    .replace(/\s(?:multiplicado\s+por|por|x|×)\s/g, ' * ').replace(/\s(?:dividid[oa]\s+(?:entre|por)|entre|÷|:)\s/g, ' / ')
    .replace(/\sm[aá]s\s/g, ' + ').replace(/\smenos\s/g, ' - ').replace(/(\d)\s*([x*/+])\s*(\d)/g, (_, a, op, b) => `${a} ${op === 'x' ? '*' : op} ${b}`)
    .replace(/(\d)\s*[€$]|\s(?:euros?)\s/g, '$1 ');
  const parts = t.trim().split(/\s+/);
  if (parts.length < 3 || parts.length % 2 === 0 || !parts.every((p, i) => (i % 2 ? /^[-+*/]$/ : /^\d+(?:\.\d+)?$/).test(p))) return null;
  // Primero multiplicar y dividir; luego, sumar lo que queda.
  const terms = [Number(parts[0])];
  for (let i = 1; i < parts.length; i += 2) {
    const n = Number(parts[i + 1]);
    if (parts[i] === '*') terms[terms.length - 1] *= n;
    else if (parts[i] === '/') terms[terms.length - 1] /= n;
    else terms.push(parts[i] === '-' ? -n : n);
  }
  const result = Math.round(terms.reduce((sum, n) => sum + n, 0) * 100) / 100;
  if (!Number.isFinite(result)) return null;
  const expression = parts.join(' ').replace(/\/ 100 \*/g, '% de').replace(/\*/g, '×').replace(/\//g, '÷').replace(/\./g, ',');
  return { expression, result };
}
