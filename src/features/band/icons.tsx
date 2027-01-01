// Small line drawings that tell tracks apart. Each follows from what plays the track until one is chosen by hand.
import type { ReactNode } from 'react';
import { INSTRUMENT_INFO, instrumentLabel } from '../../audio/presets';
import { isBand, type Project } from '../../state/project';

const DRAWN = {
  voice: { name: 'Voice', art: <><rect x="8.500" y="3" width="7" height="11" rx="3.500" /><path d="M5 11.500a7 7 0 0 0 14 0M12 18.500V21M9 21h6" /></> },
  guitar: { name: 'Guitar', art: <><path d="M13.500 10.500L20.500 3.500M18.500 3l2.500 2.500" /><path d="M13 11c1.600 1.600.300 2.700-.200 4C12 17.500 11 21 7.500 20.800 4.500 20.600 3 18.500 3.200 16 3.500 13 6.500 12 9 11.200c1.300-.500 2.400-1.800 4-.200z" /><circle cx="8.500" cy="15.500" r="1.500" /></> },
  bass: { name: 'Bass guitar', art: <><path d="M12.500 11.500L20.500 3.500M17 3.500l1.500 1.500M20.500 7L19 5.500" /><path d="M12.500 11.500c2 .500 2.500 2 1 3.500-1 1-.500 2-1.500 3.500-1.500 2.200-5 3.200-7.200 1-2.200-2.200-1.300-5.700 1-7.300 1.500-1 2.500-.500 3.500-1.500 1-1 2.500-1.500 3.200.800z" /><path d="M7 15.500l1.500 1.500M8.700 13.800l1.500 1.500" /></> },
  keys: { name: 'Keys', art: <><rect x="3" y="5" width="18" height="14" rx="1.500" /><path d="M7.500 5v8M12 5v8M16.500 5v8M7.500 13v6M12 13v6M16.500 13v6" /><path d="M6.300 5v7.500h2.400V5M10.800 5v7.500h2.400V5M15.300 5v7.500h2.400V5" /></> },
  organ: { name: 'Organ', art: <><path d="M4 20V11l2-2 2 2v9M8 20V7l2-2 2 2v13M12 20V7l2-2 2 2v13M16 20V11l2-2 2 2v9M3 20h18" /></> },
  synth: { name: 'Synthesiser', art: <><rect x="3" y="5" width="18" height="14" rx="1.500" /><path d="M3 13h18M8 13v6M12 13v6M16 13v6" /><circle cx="7" cy="9" r="1.300" /><circle cx="11" cy="9" r="1.300" /><path d="M15 9h3.500" /></> },
  strings: { name: 'Strings', art: <><path d="M12 2.500V8M10.500 3.500h3" /><path d="M12 8c-3 0-4 1.500-3.500 3.300.300 1-.200 1.400-1 2.400C5.500 16.500 7.500 21.500 12 21.500s6.500-5 4.500-7.800c-.800-1-1.300-1.400-1-2.400C16 9.500 15 8 12 8z" /><path d="M11 8v9M13 8v9M10 18.500h4" /></> },
  wind: { name: 'Brass or woodwind', art: <><path d="M3 10v3M3 11.500h11c3 0 4-3 7-4.500v9c-3-1.500-4-4.500-7-4.500" /><path d="M7 11.500V8M9.700 11.500V8M12.400 11.500V8" /><path d="M6 11.500v3a2 2 0 0 0 2 2h4a2 2 0 0 0 2-2v-3" /></> },
  mallet: { name: 'Mallets and bells', art: <><path d="M4 8v11M8 9v9M12 10v7M16 11v5M20 12v3" /><path d="M6 5l9 3" /><circle cx="17" cy="8.500" r="1.700" /></> },
  drums: { name: 'Drums', art: <><ellipse cx="12" cy="11" rx="8" ry="3.200" /><path d="M4 11v6c0 1.800 3.600 3.200 8 3.200s8-1.400 8-3.200v-6M5 3l6 6M19 3l-6 6" /></> },
  chords: { name: 'Chords', art: <><ellipse cx="8" cy="18" rx="2.800" ry="2" /><ellipse cx="8" cy="13.500" rx="2.800" ry="2" /><ellipse cx="8" cy="9" rx="2.800" ry="2" /><path d="M10.800 18V3.500c3.500.500 5.500 2.500 6 6" /></> },
  wave: { name: 'Sound wave', art: <path d="M3 10.500v3M6.600 7v10M10.200 4v16M13.800 8v8M17.400 5.500v13M21 10.500v3" /> },
  effect: { name: 'Effect', art: <><path d="M4 12h2.500l2-6 3.500 12 3-9 1.500 3H20" /></> },
  folder: { name: 'Folder', art: <path d="M3 6.500A1.500 1.500 0 0 1 4.500 5H9l2 2.500h8.500A1.500 1.500 0 0 1 21 9v8.500a1.500 1.500 0 0 1-1.500 1.500h-15A1.500 1.500 0 0 1 3 17.500z" /> },
} satisfies Record<string, { name: string; art: ReactNode }>;
export type IconId = keyof typeof DRAWN;
export const ICONS = (Object.keys(DRAWN) as IconId[]).filter((id) => id !== 'folder').map((id) => ({ id, name: DRAWN[id].name }));

export const TrackIcon = ({ id, size = 14 }: { id: IconId; size?: number }) => (
  <svg className="track-icon" width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.6} strokeLinecap="round" strokeLinejoin="round" aria-hidden>{DRAWN[id].art}</svg>
);

/** Words in the name of a sound, the first that fits wins. A bass drum is a drum, and a synth bass a bass. */
const WORDS: [RegExp, IconId][] = [
  [/\b(drums?|kit|snare|kick|hats?|cymbals?|toms?|percussion|beat|bongos?|congas?|taiko|clap|shaker|tambourine)\b/i, 'drums'],
  [/\b(vibraphone|marimba|xylophone|glockenspiel|celesta|bells?|chimes?|kalimba|mallets?|steel pan|music box|timpani)\b/i, 'mallet'],
  [/\b(voices?|vocals?|vox|choir|oohs?|aahs?|singer|sing|rap|speech|spoken|mic|microphone)\b/i, 'voice'],
  [/bass\b/i, 'bass'],
  [/\b(guitars?|gtr|ukulele|banjo|mandolin|harp|sitar|koto)\b/i, 'guitar'],
  [/\b(strings?|violins?|violas?|cellos?|contrabass|orchestra|fiddle)\b/i, 'strings'],
  [/\b(brass|trumpets?|trombones?|tuba|horns?|sax|saxophone|flutes?|clarinet|oboe|bassoon|recorder|whistle|wind|woodwinds?)\b/i, 'wind'],
  [/\b(organ|accordion|harmonica|harmonium)\b/i, 'organ'],
  [/\b(piano|keys|clav|clavinet|harpsichord|rhodes|wurli|wurlitzer)\b/i, 'keys'],
  [/\b(pad|lead|synth|arp|pluck|saw|square)\b/i, 'synth'],
  [/\b(riser|sweep|noise|fx|effects?|impact|atmosphere)\b/i, 'effect'],
];
export const iconFor = (words: string): IconId | null => WORDS.find(([r]) => r.test(words))?.[1] ?? null;

export const isIcon = (x: string | undefined): x is IconId => !!x && x in DRAWN;
/** The drawing of a track or a channel of the band: the chosen one, or else the one that fits its sound. */
export function iconOf(p: Project, id: string): IconId {
  const own = p.looks[id]?.icon;
  if (isIcon(own)) return own;
  if (isBand(id)) return id;
  const t = p.tracks.find((x) => x.id === id);
  if (!t || t.kind === 'audio') return (t && iconFor(t.name)) ?? 'wave';
  if (t.kind === 'drum') return 'drums';
  const words = t.patch?.name ?? `${instrumentLabel(t.instrument)} ${INSTRUMENT_INFO[t.instrument]?.category ?? ''}`;
  return iconFor(words) ?? (t.patch?.type === 'pads' ? 'drums' : t.patch?.type === 'sampler' ? 'wave' : 'synth');
}
