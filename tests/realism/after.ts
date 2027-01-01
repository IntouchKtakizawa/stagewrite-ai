// What version 6 plays the phrases with: the notes stay as they are, and recorded instruments play them in a style.
import { infoOf } from '../../src/audio/library/catalogue';
import { patchOf } from '../../src/audio/library/assign';
import { formatOf } from '../../src/state/format';
import { newPerformance } from '../../src/state/performance';
import type { Project } from '../../src/state/project';

/** The set and the style for a sound of before, by what the phrase calls it. */
const PLAYED: Record<string, [set: string, preset?: string]> = {
  'piano-upright': ['piano-upright'], 'piano-felt': ['piano-soft'], 'recorded-epiano': ['wurly-ep200'], glockenspiel: ['glockenspiel'], marimba: ['marimba'], xylophone: ['xylophone'],
  'tubular-bells': ['tubular-bells'], harp: ['harp'], violin: ['violin'], fiddle: ['violin'], cello: ['cello'], flute: ['flute'], clarinet: ['clarinet'], trumpet: ['trumpet'], horn: ['french-horn'],
  'strings-ensemble': ['string-section'], 'strings-pluck': ['string-section'], 'strings-low': ['string-section'], 'bass-finger': ['bass-finger'], 'gtr-steel': ['guitar-steel'], timpani: ['timpani'],
  'kit-recorded': ['kit-virtuosity'], 'kit-hands': ['percussion'],
};
/** `sounds` is what the phrase says about itself, in the order of its tracks. */
export function asInVersion6(p: Project, sounds: readonly string[], id: string): Project {
  const performance = newPerformance(7);
  const tracks = p.tracks.map((t, i) => {
    const set = PLAYED[sounds[i]]?.[0];
    return t.patch && set && infoOf(set) ? { ...t, kind: 'instrument' as const, patch: patchOf(set) } : t;
  });
  const sections = id === 'strings-pizzicato' ? p.sections.map((s) => ({ ...s, notes: Object.fromEntries(Object.entries(s.notes).map(([k, l]) => [k, l.map((n) => ({ ...n, art: 'pizzicato' as const }))])) })) : p.sections;
  const next = { ...p, tracks, sections, performance };
  return { ...next, schemaVersion: formatOf(next) };
}
