import { Star } from 'lucide-react';
import { HapticService } from '../../../services/HapticService';
import { mediaStatusLabel, mediaWords } from '../../../utils/media';
import type { TaskForm } from '../../../utils/taskForm';
import { Chips, ChipsRow, FormGroup, TextRow } from '../../ui/FormRows';

const KINDS = [{ value: 'movie', label: 'Película' }, { value: 'series', label: 'Serie' }, { value: 'music', label: 'Música' }, { value: 'book', label: 'Libro' }, { value: 'podcast', label: 'Podcast' }, { value: 'other', label: 'Otra cosa' }] as const;

const STATES = ['want_to_watch', 'in_progress', 'completed', 'favorite', 'dropped'] as const;

/** Una película, una serie, un libro…: por dónde vas y qué te ha parecido. */
export function LibraryGroup({ form, set }: { form: TaskForm; set: (patch: Partial<TaskForm>) => void }) {
  const { mediaType, mediaRating = 0 } = form;
  const { where } = mediaWords(mediaType);
  const states = STATES.map((value) => ({ value, label: mediaStatusLabel(mediaType, value)! }));
  return (
    <FormGroup title="Biblioteca">
      <ChipsRow id="campo-library" title="Qué es" options={KINDS} value={mediaType} onChange={(v) => set({ mediaType: v })} />
      <ChipsRow title="Cómo va" options={states} value={form.mediaStatus} onChange={(v) => set({ mediaStatus: v })} />
      <div className="form-row" role="group" aria-label="Tu nota">
        <span className="form-row-text"><span className="form-row-title">Tu nota</span></span>
        <span className="form-stars">
          {[1, 2, 3, 4, 5].map((n) => (
            <button key={n} type="button" aria-label={n === 1 ? '1 estrella' : `${n} estrellas`} aria-pressed={n === mediaRating} data-on={n <= mediaRating || undefined} onClick={() => { HapticService.selection(); set({ mediaRating: n === mediaRating ? undefined : n }); }}>
              <Star size={23} strokeWidth={1.8} aria-hidden="true" />
            </button>
          ))}
        </span>
      </div>
      {(mediaType === 'series' || mediaType === 'book') && <TextRow title="Por dónde vas" value={form.mediaSeasonEpisode} placeholder={mediaType === 'book' ? 'Página 140' : 'T3 E7'} onChange={(v) => set({ mediaSeasonEpisode: v })} />}
      <TextRow title="Dónde" value={form.mediaPlatform} placeholder={where[0]} onChange={(v) => set({ mediaPlatform: v })} />
      <div className="form-row is-stack is-detail"><Chips label="Dónde" options={where.map((w) => ({ value: w, label: w }))} selected={[form.mediaPlatform]} onToggle={(w, on) => set({ mediaPlatform: on ? w : '' })} /></div>
      <TextRow title="Recomendado por" value={form.mediaRecommendedBy} placeholder="Nadie en especial" onChange={(v) => set({ mediaRecommendedBy: v })} />
      <textarea className="form-input" rows={2} value={form.mediaNotes} placeholder="Qué te ha parecido" aria-label="Qué te ha parecido" onChange={(e) => set({ mediaNotes: e.target.value })} />
    </FormGroup>
  );
}
