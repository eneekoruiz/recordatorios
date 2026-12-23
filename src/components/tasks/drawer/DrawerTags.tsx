import { useMemo, useState } from 'react';
import { X } from 'lucide-react';
import { useAppStore } from '../../../store/useAppStore';
import { collectTags, parseTags } from '../../../utils/listOptions';

/** Etiquetas de un recordatorio: se escriben (con o sin #) o se eligen entre las que ya se usan. */
export function DrawerTags({ tags, setTags }: { tags: string[]; setTags: (tags: string[]) => void }) {
  const [draft, setDraft] = useState('');
  const tasks = useAppStore((state) => state.tasks);
  const known = useMemo(() => collectTags(tasks).map((t) => t.tag), [tasks]);
  const suggestions = known.filter((tag) => !tags.includes(tag) && tag.includes(parseTags(draft)[0] ?? '')).slice(0, 6);
  const add = (text: string) => {
    const fresh = parseTags(text).filter((tag) => !tags.includes(tag));
    if (fresh.length) setTags([...tags, ...fresh]);
    setDraft('');
  };
  return (
    <div className="drawer-tags" data-testid="drawer-tags">
      {tags.map((tag) => (
        <button key={tag} type="button" className="tag-chip" aria-pressed="true" aria-label={`Quitar etiqueta ${tag}`} onClick={() => setTags(tags.filter((t) => t !== tag))}>
          #{tag} <X size={12} strokeWidth={2.8} aria-hidden="true" />
        </button>
      ))}
      <input
        type="text" value={draft} placeholder={tags.length ? 'Otra' : 'casa, trabajo…'} aria-label="Añadir etiqueta" autoCapitalize="none" enterKeyHint="done"
        onChange={(e) => (/[\s,]$/.test(e.target.value) ? add(e.target.value) : setDraft(e.target.value))}
        onKeyDown={(e) => {
          if (e.key === 'Enter' && !e.nativeEvent.isComposing) { e.preventDefault(); add(draft); }
          if (e.key === 'Backspace' && !draft && tags.length) setTags(tags.slice(0, -1));
        }}
        onBlur={() => add(draft)}
      />
      {suggestions.map((tag) => (
        <button key={tag} type="button" className="tag-chip is-suggestion" onMouseDown={(e) => e.preventDefault()} onClick={() => add(tag)}>#{tag}</button>
      ))}
    </div>
  );
}
