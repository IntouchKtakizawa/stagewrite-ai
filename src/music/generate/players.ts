// Who plays a part, and in which manner. The writers decide which notes there are; the performance layer decides how a
// hand strikes them. This is where the two meet: each part is given the player that fits its instrument and the style.
import { infoOf } from '../../audio/library/catalogue';
import type { Family } from '../../audio/library/types';
import { newPerformance, type Performance, type PlayStyle } from '../../state/performance';
import type { Patch } from '../../state/schema';
import { sub } from './place';
import { STYLE } from './styles';
import type { GenSettings, Role, StyleId } from './types';

type Manner = 'soul' | 'jazz' | 'pop' | 'film' | 'still' | 'club';
const MANNER: Record<StyleId, Manner> = {
  rap: 'still', trap: 'still', drill: 'still', melodicrap: 'still', freestyle: 'jazz', boombap: 'jazz', hiphop: 'soul', lofi: 'still', edm: 'club', house: 'club', techno: 'club', electropop: 'pop', synthwave: 'club',
  rnb: 'soul', neosoul: 'soul', altrnb: 'still', indie: 'pop', pop: 'pop', cinematic: 'film', experimental: 'film',
};
/** Styles of playing from the performance layer, by instrument and manner. */
const PLAYS: Partial<Record<Family, Record<Manner, string>>> = {
  piano: { soul: 'neo-soul', jazz: 'jazz', pop: 'rnb', film: 'cinematic', still: 'rnb', club: 'tight' },
  keys: { soul: 'neo-soul', jazz: 'jazz', pop: 'rnb', film: 'ballad', still: 'ballad', club: 'tight' },
  guitar: { soul: 'neosoul', jazz: 'jazz', pop: 'indie', film: 'fingerstyle', still: 'fingerstyle', club: 'clean' },
  mallet: { soul: 'jazz', jazz: 'jazz', pop: 'soft', film: 'concert', still: 'soft', club: 'bright' },
  bell: { soul: 'celesta', jazz: 'celesta', pop: 'celesta', film: 'orchestral', still: 'celesta', club: 'celesta' },
  harp: { soul: 'folk', jazz: 'folk', pop: 'folk', film: 'orchestral', still: 'dreamy', club: 'plain' },
  organ: { soul: 'gospel', jazz: 'jazz', pop: 'gospel', film: 'church', still: 'jazz', club: 'jazz' },
  bass: { soul: 'neosoul', jazz: 'finger', pop: 'finger', film: 'finger', still: 'finger', club: 'bass-tight' },
  woodwind: { soul: 'woodwind-lyrical', jazz: 'woodwind-lyrical', pop: 'woodwind-lyrical', film: 'woodwind-lyrical', still: 'woodwind-lyrical', club: 'woodwind-section' },
  brass: { soul: 'brass-lyrical', jazz: 'brass-lyrical', pop: 'brass-section', film: 'brass-lyrical', still: 'brass-lyrical', club: 'brass-section' },
};

/** How a part is played with this sound. */
export function playerOf(role: Role, patch: Patch | null | undefined, set: GenSettings): PlayStyle {
  const info = patch?.type === 'samples' ? infoOf(patch.set) : undefined, manner = MANNER[set.style], loose = Math.round(200 * set.groove), feel = set.groove === 0.5 ? undefined : loose;
  // Machines stay machines in styles that are programmed, unless a looser groove was asked for.
  if (role === 'drums' || role === 'percussion' || (role === 'bass' && !info)) return STYLE[set.style].loose <= 0.05 ? { params: { human: Math.max(0, loose - 100) } } : feel === undefined ? {} : { params: { human: feel } };
  if (!info) return { params: { human: feel ?? (role === 'chords' || role === 'lead' ? 70 : 40) } };
  const own = { ...(feel === undefined ? {} : { human: feel }) };
  if (info.family === 'strings') return { preset: role === 'chords' ? (manner === 'film' ? 'strings-cinematic' : 'strings-short') : role === 'pad' ? (manner === 'film' ? 'strings-cinematic' : 'strings-legato') : 'strings-intimate', ...(feel === undefined ? {} : { params: own }) };
  const preset = PLAYS[info.family]?.[manner];
  // The writer has chosen the strings and the strokes already, so the player picks no pattern of its own.
  const params = info.family === 'guitar' || info.family === 'ukulele' ? { ...own, pattern: 0, ...(role === 'chords' ? { noise: 18 } : { strum: 12 }) } : own;
  return { ...(preset ? { preset } : {}), ...(Object.keys(params).length ? { params } : {}) };
}

/** The performance of a song that was just written. */
export function performanceOf(set: GenSettings, parts: readonly { role: Role; id: string; patch: Patch | null | undefined }[], seed: number): Performance {
  const out = newPerformance(1 + (sub(seed, 'performance') % 999_999));
  for (const { role, id, patch } of parts) { const style = playerOf(role, patch, set); if (Object.keys(style).length) out.channels[id] = style; }
  return out;
}
