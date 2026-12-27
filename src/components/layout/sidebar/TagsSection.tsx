import { useMemo } from 'react';
import { useAppStore } from '../../../store/useAppStore';
import { collectTags } from '../../../utils/listOptions';

/** Etiquetas en uso. Al tocar una se ve todo lo que la lleva, esté en la lista que esté. */
export function TagsSection({ currentView, onSelectView }: { currentView: string; onSelectView: (view: string) => void }) {
  const tasks = useAppStore((state) => state.tasks);
  const tags = useMemo(() => collectTags(tasks), [tasks]);
  if (!tags.length) return null;
  return (
    <section className="home-section" aria-labelledby="home-tags">
      <div className="home-heading"><h2 id="home-tags">Etiquetas</h2></div>
      <div className="home-tags">
        {tags.map(({ tag }) => (
          <button key={tag} type="button" className="tag-chip" aria-pressed={currentView === `smart_tag_${tag}`} onClick={() => onSelectView(`smart_tag_${tag}`)}>#{tag}</button>
        ))}
      </div>
    </section>
  );
}
