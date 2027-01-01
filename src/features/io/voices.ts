// Which tracks of a song are voices, for an export without them or of them alone. The song does not say, so this
// is a guess from what it does know, with the reason beside it. What the user ticks counts more than any guess and
// is remembered in this browser; it is no part of the song.
import type { Arrangement } from '../../audio/arrange';
import { sourcesOf } from '../../audio/stems';
import { assetsOf } from '../../state/daw';
import type { Project, Track } from '../../state/schema';

export interface Guess { voice: boolean; why: string }
export interface Part extends Guess { id: string; name: string; /** The user said so. */ chosen: boolean }

/** Names as people write them on files: 'Lead_Vox-02'. */
const plain = (name: string) => name.toLowerCase().replace(/\.[a-z0-9]{2,4}$/, '').replace(/[_\-.,()[\]+&/\d]+/g, ' ');
const WITHOUT = /\b(no|without|minus|sans) (the )?(vox|vocals?|voices?)\b|\binstrumentals?\b|\bkaraoke\b|\bbacking track\b|\bminus one\b/;
const VOICE = /\b(vox|vocals?|vocs?|voices?|vokal|gesang|voix|voz|singer|singing|rap|rapper|raps|ad ?libs?|a ?c+ap+el+a|choirs?|spoken|speech|narration|narrator|bvs?|bgvs?)\b|ボーカル|歌|声/;
const BAND = /\b(drums?|drumkit|kit|beats?|loops?|bass|sub|guitars?|gtrs?|piano|keys|rhodes|synths?|organ|strings?|kicks?|snares?|hats?|hihats?|claps?|toms?|cymbals?|perc\w*|pads?|plucks?|sax\w*|horns?|brass|violins?|cellos?|flutes?|trumpets?|ukulele|uke|banjo|harp|fx|riser|music|mix|master)\b/;
/** Sung, unless an instrument is named beside it. */
const SUNG = /\b(harmon(y|ies)|harms|humming|whispers?)\b/;
const named = (name: string): boolean | null => { const x = plain(name); return WITHOUT.test(x) ? false : VOICE.test(x) ? true : BAND.test(x) ? false : SUNG.test(x) ? true : null; };

/** Effects that are made for a voice, and those that are made for a guitar or bass. A doubler is used on both. */
const FOR_VOICE: ReadonlySet<string> = new Set(['tune', 'harmoniser', 'deesser']), FOR_STRINGS: ReadonlySet<string> = new Set(['amp', 'cab', 'wah', 'octaver', 'fuzz']);

const NO_SIGN = 'nothing says that it is a voice';

/** `recorded` holds the files that were recorded in the app. */
export function guessVoice(p: Pick<Project, 'clips' | 'strips'>, t: Track, recorded: ReadonlySet<string> = new Set()): Guess {
  const says = named(t.name);
  if (t.kind !== 'audio') {
    // A track called Vocals that a piano plays is a guide for the singer. Only recordings can hold a voice.
    const files = assetsOf({ clips: [], strips: {}, tracks: [t] }).size > 0;
    return files && (says ?? named(t.patch?.name ?? '')) ? { voice: true, why: 'plays recordings and is named like a voice' } : { voice: false, why: 'an instrument' };
  }
  if (says !== null) return { voice: says, why: says ? 'named like a voice' : 'named like something else' };
  const clips = p.clips.filter((c) => c.trackId === t.id && !c.mute);
  if (clips.some((c) => c.character === 'voice')) return { voice: true, why: 'its recording is set to Voice' };
  if (clips.length && clips.every((c) => c.character === 'drums')) return { voice: false, why: 'its recording is set to Drums' };
  const names = clips.map((c) => named(c.name));
  if (names.includes(true)) return { voice: true, why: 'a region is named like a voice' };
  if (names.length && names.every((x) => x === false)) return { voice: false, why: 'its regions are named like something else' };
  const on = (p.strips[t.id]?.inserts ?? []).filter((i) => i.on).map((i) => i.type);
  if (on.some((x) => FOR_VOICE.has(x))) return { voice: true, why: 'has effects for a voice' };
  if (on.some((x) => FOR_STRINGS.has(x))) return { voice: false, why: 'has effects for a guitar or bass' };
  if (clips.some((c) => recorded.has(c.asset))) return { voice: true, why: 'recorded here' };
  return { voice: false, why: NO_SIGN };
}

/** Every track that is heard, and whether it counts as a voice. The band never does. */
export function partsOf(p: Project, arr: Pick<Arrangement, 'notes' | 'clips'>, recorded: ReadonlySet<string>, chosen: Readonly<Record<string, boolean>>): Part[] {
  const heard = new Set(sourcesOf(p, arr).map((x) => x.id)), filesOf = (id: string) => p.clips.filter((c) => c.trackId === id && !c.mute).map((c) => c.asset);
  const all = p.tracks.map((t): Part => { const own = Object.hasOwn(chosen, t.id), g = guessVoice(p, t, recorded); return { id: t.id, name: t.name, voice: own ? chosen[t.id] : g.voice, why: own ? 'your choice' : g.why, chosen: own }; });
  // A harmony or a double that was made from a voice plays the same file on a track of another name, such as 'Third above'.
  const sung = new Set(all.filter((x) => x.voice).flatMap((x) => filesOf(x.id)));
  return all.filter((x) => heard.has(x.id)).map((x) => (x.why === NO_SIGN && filesOf(x.id).some((a) => sung.has(a)) ? { ...x, voice: true, why: 'plays the recording of a voice' } : x));
}
/** A voice that is there but muted, or left out by a solo, for saying why there is none. */
export const silentVoice = (p: Project, arr: Pick<Arrangement, 'notes' | 'clips'>, recorded: ReadonlySet<string>, chosen: Readonly<Record<string, boolean>>): string | null => {
  const heard = new Set(sourcesOf(p, arr).map((x) => x.id));
  return p.tracks.find((t) => !heard.has(t.id) && p.clips.some((c) => c.trackId === t.id) && (chosen[t.id] ?? guessVoice(p, t, recorded).voice))?.name ?? null;
};

// ---------- what the user said ----------

const KEY = 'sw5:voices', KEEP = 200;
type Kept = Record<string, Record<string, boolean>>;
/** What is stored, as far as it can be read. */
export function parseChosen(raw: string | null): Kept {
  try {
    const v: unknown = JSON.parse(raw ?? '{}');
    if (!v || typeof v !== 'object' || Array.isArray(v)) return {};
    return Object.fromEntries(Object.entries(v).filter(([, x]) => x && typeof x === 'object').map(([id, x]) => [id, Object.fromEntries(Object.entries(x as object).filter(([, b]) => typeof b === 'boolean'))]));
  } catch { return {}; }
}
/** Kept for each track by itself, so that a track that is added later is still guessed. The songs changed last stay. */
export function withChoice(all: Kept, song: string, channel: string, voice: boolean | null): Kept {
  const { [song]: mine = {}, ...rest } = all, next = { ...mine };
  if (voice === null) delete next[channel]; else next[channel] = voice;
  return Object.fromEntries([...Object.entries(rest), ...(Object.keys(next).length ? [[song, next] as const] : [])].slice(-KEEP));
}
const read = () => { try { return parseChosen(localStorage.getItem(KEY)); } catch { return {}; } };
export const chosenVoices = (song: string): Readonly<Record<string, boolean>> => read()[song] ?? {};
export function chooseVoice(song: string, channel: string, voice: boolean | null): Readonly<Record<string, boolean>> {
  const next = withChoice(read(), song, channel, voice);
  try { localStorage.setItem(KEY, JSON.stringify(next)); } catch { /* It holds until the window is closed. */ }
  return next[song] ?? {};
}
