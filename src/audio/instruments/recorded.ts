// Instruments recorded note by note that come with the app. A song names one by its id, so what is
// improved here is heard in every song, and a song that is sent to someone else needs nothing with it.
import type { SamplesPatch } from '../../state/daw';
import { SAMPLE_BASE } from '../samples';
import { GUITAR_ZONES, PIANO_ZONES, RECORDED_FILES } from './recorded-files';
import { registerSet, setBytes, type SampleSet, type SetZone } from './sets';

const set = (id: string, name: string, category: string, credit: string, zones: readonly SetZone[], params: Record<string, number>): SampleSet => ({
  id, name, category, credit, zones, bundled: true, base: SAMPLE_BASE,
  files: [...new Set(zones.map((z) => z.file))].map((f) => ({ name: f, bytes: RECORDED_FILES[f] })),
  // The loops were blended when the files were made.
  params: { xfade: 0, ...params },
});
/** Ids are saved in songs: never rename one. */
const PIANO = set('recorded-epiano', 'Recorded electric piano', 'Keyboards', 'Samples are from jRhodes3d by Jeffrey Learman, CC BY 4.0.', PIANO_ZONES, { release: 0.3, voices: 24 });
const GUITAR = set('recorded-guitar', 'Recorded clean guitar', 'Guitars', 'Recorded by the FreePats project, CC0.', GUITAR_ZONES, { release: 0.25, velocity: 0.7 });
for (const s of [PIANO, GUITAR]) registerSet(s);

const size = (s: SampleSet) => `${(setBytes(s) / 1e6).toFixed(1)} MB, fetched the first time it is played.`;
export interface RecordedInstrument { set: SampleSet; about: string; tags: readonly string[]; home: number }
export const RECORDED: readonly RecordedInstrument[] = [
  { set: PIANO, home: 60, tags: ['electric piano', 'recorded', 'natural', 'warm', 'soul'], about: `A tine piano from 1977, recorded at up to five loudnesses: soft and round, or barking when played hard. ${PIANO.credit} ${size(PIANO)}` },
  { set: GUITAR, home: 57, tags: ['guitar', 'electric guitar', 'recorded', 'natural', 'clean'], about: `An electric guitar with a clean amplifier, one recording for every three or four keys. How hard it is played changes its level, not its sound. ${size(GUITAR)}` },
];
export const recordedPatch = (r: RecordedInstrument): SamplesPatch => ({ type: 'samples', set: r.set.id, name: r.set.name, params: {} });
