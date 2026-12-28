import type { TaskItem } from '../models/Task';

const VIDEO = { words: ['Por ver', 'Viéndola', 'Vista'], where: ['Netflix', 'HBO Max', 'Prime Video', 'Disney+'] };
const AUDIO = { words: ['Por escuchar', 'Escuchando', 'Escuchado'], where: ['Spotify', 'Apple Music', 'YouTube'] };
const BOOK = { words: ['Por leer', 'Leyendo', 'Leído'], where: ['Kindle', 'Papel', 'Audible'] };

/** Cómo se dice cada estado y dónde suele estar, según sea para ver, escuchar o leer. */
export const mediaWords = (type: TaskItem['mediaType']) => (type === 'book' ? BOOK : type === 'music' || type === 'podcast' ? AUDIO : VIDEO);

export function mediaStatusLabel(type: TaskItem['mediaType'], status: TaskItem['mediaStatus']) {
  const { words } = mediaWords(type);
  switch (status) {
    case 'want_to_watch': return words[0];
    case 'in_progress': return words[1];
    case 'completed': return words[2];
    case 'favorite': return 'Favorito';
    case 'dropped': return 'Lo dejé';
    default: return null;
  }
}
