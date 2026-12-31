import { isBand, type Project } from '../state/project';

/**
 * The track that Record means when none is armed: the audio track that was chosen, or else one that was prepared for
 * recording and is still empty. Null when a new one is needed. `chosen` is null right after a song was opened, and
 * then the workspace shows its first track without anybody having chosen it. A track that has sound, such as an
 * instrumental that was brought in, gets another take only when it was chosen or has effects, as a vocal does.
 */
export function trackToRecord(p: Pick<Project, 'tracks' | 'clips' | 'strips' | 'buses'>, chosen: string | null): string | null {
  const audio = p.tracks.filter((t) => t.kind === 'audio'), picked = audio.find((t) => t.id === chosen);
  if (picked) return picked.id;
  const empty = audio.filter((t) => !p.clips.some((c) => c.trackId === t.id)), prepared = empty.find((t) => p.strips[t.id]?.inserts.length);
  // Something else that is on show was chosen: a synth, the band or a bus.
  const other = chosen !== null && (isBand(chosen) || chosen === 'master' || [...p.tracks, ...p.buses].some((x) => x.id === chosen));
  const shown = other ? undefined : empty.find((t) => t.id === p.tracks[0]?.id);
  const used = audio.find((t) => p.strips[t.id]?.inserts.length);
  return (prepared ?? shown ?? empty[0] ?? used)?.id ?? null;
}
