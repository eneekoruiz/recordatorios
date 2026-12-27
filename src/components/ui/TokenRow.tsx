import { useMemo, useState, type ReactNode } from 'react';
import { X } from 'lucide-react';
import { RowLabel } from './FormRows';

interface TokenRowProps {
  title: string;
  icon?: ReactNode;
  iconColor?: string;
  id?: string;
  tokens: string[];
  onChange: (tokens: string[]) => void;
  /** Lo que ya se ha usado, para no volver a escribirlo. */
  known: string[];
  /** Una palabra o varias a partir de lo escrito. */
  parse: (text: string) => string[];
  prefix?: string;
  label: string;
  placeholder: string;
  /** Con espacio también se añade (etiquetas); los nombres pueden llevar espacios. */
  splitOnSpace?: boolean;
  testId?: string;
}

/** Varios valores en una fila (etiquetas, personas): se escriben o se eligen entre los que ya se usan. */
export function TokenRow({ title, icon, iconColor, id, tokens, onChange, known, parse, prefix = '', label, placeholder, splitOnSpace, testId }: TokenRowProps) {
  const [draft, setDraft] = useState('');
  const suggestions = useMemo(() => {
    const wanted = (parse(draft)[0] ?? '').toLowerCase();
    return known.filter((token) => !tokens.includes(token) && token.toLowerCase().includes(wanted)).slice(0, 5);
  }, [draft, known, parse, tokens]);
  const add = (text: string) => {
    const fresh = parse(text).filter((token) => !tokens.includes(token));
    if (fresh.length) onChange([...tokens, ...fresh]);
    setDraft('');
  };
  const closes = splitOnSpace ? /[\s,]$/ : /,$/;
  return (
    <div className="form-row is-stack" id={id} data-testid={testId}>
      <label className="form-row-line">
        <RowLabel title={title} icon={icon} iconColor={iconColor} />
        <input
          className="form-row-input" type="text" value={draft} placeholder={placeholder} aria-label={label} autoComplete="off" autoCapitalize={splitOnSpace ? 'none' : 'words'} enterKeyHint="done"
          onChange={(e) => (closes.test(e.target.value) ? add(e.target.value) : setDraft(e.target.value))}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.nativeEvent.isComposing) { e.preventDefault(); add(draft); }
            if (e.key === 'Backspace' && !draft && tokens.length) onChange(tokens.slice(0, -1));
          }}
          onBlur={() => add(draft)}
        />
      </label>
      {(tokens.length > 0 || suggestions.length > 0) && (
        <div className="form-chips">
          {tokens.map((token) => (
            <button key={token} type="button" className="form-chip is-token" aria-label={`Quitar ${prefix}${token}`} onClick={() => onChange(tokens.filter((t) => t !== token))}>
              {prefix}{token}<X size={13} strokeWidth={2.6} aria-hidden="true" />
            </button>
          ))}
          {suggestions.map((token) => <button key={token} type="button" className="form-chip is-suggestion" onMouseDown={(e) => e.preventDefault()} onClick={() => add(token)}>{prefix}{token}</button>)}
        </div>
      )}
    </div>
  );
}
