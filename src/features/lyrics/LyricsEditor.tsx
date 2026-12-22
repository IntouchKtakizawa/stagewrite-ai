import { useStudio } from '../../app/studio';

export function LyricsEditor() {
  const { api, project: p } = useStudio();
  return <textarea className="lyrics" aria-label="Lyrics and notes" placeholder="Write lyrics, ideas or a hook. They are saved with the song." value={p.notes} onChange={(e) => api.update((prev) => ({ ...prev, notes: e.target.value }), { key: 'lyrics' })} />;
}
