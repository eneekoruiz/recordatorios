import { useMemo } from 'react';
import { useAppStore } from '../../../store/useAppStore';
import { collectTags } from '../../../utils/listOptions';

/** Etiquetas en uso. Al tocar una se ve todo lo que la lleva, esté en la lista que esté. */
export function TagsSection({ currentView, onSelectView }: { currentView: string; onSelectView: (view: string) => void }) {
  const tasks = useAppStore((state) => state.tasks);
  const tags = useMemo(() => collectTags(tasks), [tasks]);
  if (!tags.length) return null;
  return (
    <section className="sidebar-tags" aria-labelledby="sidebar-tags-title">
      <h2 id="sidebar-tags-title">Etiquetas</h2>
      <div className="chip-wrap">
        {tags.map(({ tag }) => (
          <button key={tag} type="button" className="tag-chip" aria-pressed={currentView === `smart_tag_${tag}`} onClick={() => onSelectView(`smart_tag_${tag}`)}>#{tag}</button>
        ))}
      </div>
    </section>
  );
}
