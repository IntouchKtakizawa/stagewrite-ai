// Starting points for new songs. Each one is an ordinary song: real sections, chords, metre, tempo,
// drums and tracks, all of it editable. Written out as short text so the music can be read here.
import { formatOf, OLD_FORMAT } from './format';
import { emptyProject } from './project';
import { DRUM_PRESETS, DRUM_VOICES, fitDrums, type DrumPattern, type DrumVoice, type InstrumentId } from '../audio/presets';
import { parseChordSymbol, uid, type Chord, type GenreId, type ModeId, type MoodId } from '../music/theory';
import { makeNote, sortNotes, type NoteEvent } from '../music/notes';
import { barQuarters, barTicks, COMMON_TIME, PPQ, STEP_TICKS, stepsPerBar, type TimeSignature } from '../music/timing';
import type { Bus, ChannelStrip, Insert } from './daw';
import { listUserTemplates, putUserTemplates, type UserTemplate } from './library';
import { emptyDaw, playbackForGenre, TRACK_BASE, type PlaybackSettings, type Project, type Section, type Track } from './schema';

export { listUserTemplates, putUserTemplates, removeUserTemplate, type UserTemplate } from './library';

export interface Template {
  id: string;
  name: string;
  /** What it is for, in one line. */
  about: string;
  /** For recording and arranging sound rather than writing chords. The band is silent in these. */
  kind?: 'audio';
  build: () => Project;
}

const PITCH: Record<string, number> = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };
/** 'F#4' to a MIDI number; middle C is C4. */
function midi(name: string): number {
  const m = /^([A-G])([#b]?)(-?\d)$/.exec(name);
  if (!m) throw new Error(`Not a note: ${name}`);
  return PITCH[m[1]] + (m[2] === '#' ? 1 : m[2] === 'b' ? -1 : 0) + 12 * (Number(m[3]) + 1);
}

/** 'C | Am7 F | G:3 C:1'. Bars are split by |. Chords share a bar equally unless they say how many quarters they last. */
function chords(text: string, ts: TimeSignature = COMMON_TIME): Chord[] {
  return text.split('|').flatMap((bar) => {
    const parts = bar.trim().split(/\s+/);
    return parts.map((part): Chord => {
      const [symbol, beats] = part.split(':');
      const c = parseChordSymbol(symbol);
      if (!c) throw new Error(`Not a chord: ${symbol}`);
      const chord: Chord = { id: uid(), root: c.root, quality: c.quality, beats: beats ? Number(beats) : barQuarters(ts) / parts.length };
      if (c.bass !== undefined) chord.bass = c.bass;
      return chord;
    });
  });
}

/** 'A4:2 G4:1 r:1 | …': pitch and length in quarters, r for a rest. Bar lines are only there to read by. */
function line(text: string, vel = 88): NoteEvent[] {
  let at = 0;
  const out: NoteEvent[] = [];
  for (const part of text.replace(/\|/g, ' ').trim().split(/\s+/)) {
    const [name, beats] = part.split(':');
    const dur = Number(beats) * PPQ;
    if (name !== 'r') out.push(makeNote({ pitch: midi(name), start: at, dur, vel }));
    at += dur;
  }
  return out;
}

/** A figure played over each chord: steps in sixteenths from the start of the bar, with the chord tone to play. */
function figure(harmony: Chord[], ts: TimeSignature, hits: { step: number; len: number; tone: number }[], octave: number, vel = 84): NoteEvent[] {
  const bar = barTicks(ts);
  const out: NoteEvent[] = [];
  let at = 0;
  for (const c of harmony) {
    const minor = /^m(?!aj)|^dim/.test(c.quality);
    const tones = [0, minor ? 3 : 4, c.quality === 'dim7' ? 6 : 7, 12];
    const end = at + c.beats * PPQ;
    for (let b = at; b < end; b += bar) for (const h of hits) {
      const start = b + h.step * STEP_TICKS;
      if (start < end) out.push(makeNote({ pitch: octave + c.root + tones[h.tone], start, dur: h.len * STEP_TICKS, vel }));
    }
    at = end;
  }
  return sortNotes(out);
}

const kit = (rows: Partial<Record<DrumVoice, string>>, ts: TimeSignature): DrumPattern =>
  Object.fromEntries(DRUM_VOICES.map((v) => [v, Array.from({ length: stepsPerBar(ts) }, (_, i) => rows[v]?.replace(/\s/g, '')[i] === 'x')])) as DrumPattern;

const track = (name: string, instrument: InstrumentId, more: Partial<Track> = {}): Track => ({
  ...TRACK_BASE, id: uid(), name, instrument, volume: 0.8, pan: 0, mute: false, solo: false, clef: 'treble', ...more,
});

interface Part { name: string; chords?: Chord[]; bars?: number; repeat?: number; notes?: [Track, NoteEvent[]][] }
function section(ts: TimeSignature, { name, chords: harmony = [], bars, repeat = 1, notes = [] }: Part): Section {
  const written = harmony.reduce((n, c) => n + c.beats, 0) / barQuarters(ts);
  return { id: uid(), name, chords: harmony, repeat, bars: bars ?? Math.max(1, written), notes: Object.fromEntries(notes.filter(([, n]) => n.length).map(([t, n]) => [t.id, n])) };
}

interface Song {
  name: string; tonic: number; mode?: ModeId; genre: GenreId; mood?: MoodId; bpm: number; timeSig?: TimeSignature;
  tracks: Track[]; sections: Part[]; playback?: Partial<PlaybackSettings>; drums?: Partial<Record<DrumVoice, string>>;
}
function song({ name, tonic, mode = 'major', genre, mood = mode === 'minor' ? 'sad' : 'happy', bpm, timeSig = COMMON_TIME, tracks, sections, playback, drums }: Song): Project {
  const now = Date.now();
  const base = playbackForGenre(genre, undefined, timeSig);
  return {
    ...emptyDaw(), schemaVersion: OLD_FORMAT, id: uid() + uid(), name, tonic, mode, genre, mood, complexity: 'standard', length: 4, bpm, timeSig, tracks,
    sections: sections.map((s) => section(timeSig, s)), activeSection: 0, notes: '',
    playback: { ...base, ...(drums ? { drumPreset: 'custom', drums: kit(drums, timeSig) } : {}), ...playback },
    folder: '', favourite: false, createdAt: now, updatedAt: now,
  };
}

const SIX_EIGHT: TimeSignature = { num: 6, den: 8 };
const THREE_FOUR: TimeSignature = { num: 3, den: 4 };

function pop() {
  const verse = 'D | A/C# | Bm7 | G | D | A/C# | Bm7 | G', lift = 'Em7 | A | Bm7 | Asus4 A', chorus = 'G | D | A | Bm7 | G | D | A | A';
  return song({
    name: 'Pop song', tonic: 2, genre: 'pop', mood: 'uplifting', bpm: 104,
    tracks: [track('Lead vocal', 'piano'), track('Keys', 'epiano', { volume: 0.6 }), track('Strings', 'strings', { volume: 0.55 })],
    sections: [
      { name: 'Intro', chords: chords('D | A/C# | Bm7 | G') },
      { name: 'Verse 1', chords: chords(verse) }, { name: 'Pre-chorus 1', chords: chords(lift) }, { name: 'Chorus 1', chords: chords(chorus) },
      { name: 'Verse 2', chords: chords(verse) }, { name: 'Pre-chorus 2', chords: chords(lift) }, { name: 'Chorus 2', chords: chords(chorus) },
      { name: 'Bridge', chords: chords('Em7 | F#m7 | G | G | Em7 | F#m7 | G | Asus4 A') },
      { name: 'Last chorus', chords: chords(chorus), repeat: 2 },
      { name: 'Outro', chords: chords('G | D | A | D') },
    ],
  });
}

function songwriter() {
  const c = (t: string) => chords(t, SIX_EIGHT);
  const verse = 'G | Em7 | C | D | G | Em7 | C | D', chorus = 'C | G/B | Am7 | G | C | G/B | Am7 | D';
  return song({
    // Tempo counts quarter notes: 84 is a dotted quarter at 56.
    name: 'Singer-songwriter', tonic: 7, genre: 'folk', bpm: 84, timeSig: SIX_EIGHT,
    playback: { bass: 'root', comp: 'strum', instrument: 'guitar-nylon' },
    drums: { kick: 'x..... ......', snare: '...... x.....', hat: 'x.x.x. x.x.x.' },
    tracks: [track('Voice', 'piano'), track('Second guitar', 'guitar-nylon', { volume: 0.6, pan: 0.25 })],
    sections: [
      { name: 'Intro', chords: c('G | Cadd9 | G | Cadd9') },
      { name: 'Verse 1', chords: c(verse) }, { name: 'Chorus 1', chords: c(chorus) },
      { name: 'Verse 2', chords: c(verse) }, { name: 'Chorus 2', chords: c(chorus) },
      { name: 'Bridge', chords: c('Em | Bm | C | G | Am7 | C | Dsus4 | D') },
      { name: 'Last chorus', chords: c(chorus) },
      { name: 'Outro', chords: c('C | G/B | Am7 | G') },
    ],
  });
}

function blues() {
  const chorus = 'A7 | D7 | A7 | A7 | D7 | D7 | A7 | A7 | E7 | D7 | A7 | E7';
  return song({
    name: '12-bar blues', tonic: 9, genre: 'blues', mood: 'gritty', bpm: 96,
    tracks: [track('Voice', 'piano'), track('Lead guitar', 'guitar-overdrive', { volume: 0.7 })],
    sections: [
      { name: 'Chorus', chords: chords(chorus), repeat: 2 },
      { name: 'Solo', chords: chords(chorus), repeat: 2 },
      { name: 'Last chorus', chords: chords('A7 | D7 | A7 | A7 | D7 | D7 | A7 | A7 | E7 | D7 | A7 D7 | A7') },
    ],
  });
}

function jazz() {
  const a = 'Bb6 G7 | Cm7 F7 | Dm7 G7 | Cm7 F7 | Fm7 Bb7 | Ebmaj7 Edim7';
  return song({
    name: 'Jazz standard form', tonic: 10, genre: 'jazz', bpm: 168,
    tracks: [track('Melody', 'vibraphone'), track('Solo', 'guitar-jazz', { volume: 0.7 })],
    sections: [
      { name: 'A1', chords: chords(`${a} | Dm7 G7 | Cm7 F7`) },
      { name: 'A2', chords: chords(`${a} | Cm7 F7 | Bb6`) },
      { name: 'B', chords: chords('D7 | D7 | G7 | G7 | C7 | C7 | F7 | F7') },
      { name: 'A3', chords: chords(`${a} | Cm7 F7 | Bb6`) },
    ],
  });
}

function waltz() {
  const c = (t: string) => chords(t, THREE_FOUR);
  const a = 'F | F | C7/G | C7 | C7 | C7 | F | F | F | F7/A | Bb | Bdim7 | F/C | C7 | F';
  return song({
    name: 'Waltz', tonic: 5, genre: 'folk', bpm: 144, timeSig: THREE_FOUR,
    playback: { instrument: 'guitar-nylon', comp: 'strum', bass: 'root' },
    drums: { kick: 'x... .... ....', hat: '.... x... x...' },
    tracks: [track('Melody', 'strings'), track('Piano', 'piano', { volume: 0.65 })],
    sections: [
      { name: 'First strain', chords: c(`${a} | F`), repeat: 2 },
      { name: 'Trio', chords: c('Bb | Bb | F7/C | F7 | F7 | F7 | Bb | Bb | D7 | D7 | Gm | Bdim7 | F/C | F/C | C7 | C7') },
      { name: 'Return', chords: c(`${a} | F`) },
    ],
  });
}

function lofi() {
  return song({
    name: 'Lo-fi loop', tonic: 3, genre: 'lofi', mood: 'chill', bpm: 78,
    playback: { instrument: 'epiano' },
    tracks: [track('Melody', 'vibraphone', { volume: 0.65 }), track('Pad', 'pad', { volume: 0.45 })],
    sections: [
      { name: 'Loop', chords: chords('Fm9 | Bb13 | Ebmaj9 | C7b9'), repeat: 4 },
      { name: 'Turn', chords: chords('Abmaj9 | Gm7 | Fm9 | Bb7sus4') },
      { name: 'Loop again', chords: chords('Fm9 | Bb13 | Ebmaj9 | C7b9'), repeat: 2 },
    ],
  });
}

function edm() {
  const lead = track('Lead', 'lead', { volume: 0.65 }), rise = track('Riser', 'lead', { volume: 0.5 }), sub = track('Sub bass', 'synthbass', { volume: 0.75, clef: 'bass' });
  const loop = 'Am | F | C | G', ts = COMMON_TIME;
  // Repeated notes twice as fast every two bars, then a beat of silence before the drop.
  const build = (): NoteEvent[] => {
    const out: NoteEvent[] = [];
    [4, 4, 2, 2, 2, 2, 1, 1].forEach((every, bar) => {
      for (let s = 0; s < (bar === 7 ? 12 : 16); s += every) {
        const step = bar * 16 + s;
        out.push(makeNote({ pitch: bar < 4 ? 76 : 88, start: step * STEP_TICKS, dur: every * STEP_TICKS * 0.75, vel: 56 + Math.round((step / 128) * 52) }));
      }
    });
    return out;
  };
  const drop = (): Part => {
    const harmony = chords(`${loop} | ${loop}`);
    return {
      name: 'Drop', chords: harmony, repeat: 2,
      notes: [
        [lead, figure(harmony, ts, [{ step: 0, len: 2, tone: 2 }, { step: 3, len: 2, tone: 2 }, { step: 6, len: 2, tone: 1 }, { step: 10, len: 2, tone: 2 }, { step: 12, len: 4, tone: 3 }], 72)],
        [sub, figure(harmony, ts, [2, 6, 10, 14].map((step) => ({ step, len: 2, tone: 0 })), 24, 100)],
      ],
    };
  };
  const rising = (): Part => ({ name: 'Build', chords: chords('F | F | G | G | Am | Am | E | E'), notes: [[rise, build()]] });
  return song({
    name: 'Build and drop', tonic: 9, mode: 'minor', genre: 'edm', mood: 'dark', bpm: 126,
    playback: { bass: 'off', instrument: 'pad', comp: 'sustain' },
    tracks: [lead, rise, sub],
    sections: [
      { name: 'Intro', chords: chords(`${loop} | ${loop}`) },
      rising(), drop(),
      { name: 'Breakdown', chords: chords('Fmaj7 | G | Am7 | Am7 | Fmaj7 | G | Em7 | Em7') },
      { ...rising(), name: 'Build 2' }, { ...drop(), name: 'Drop 2' },
      { name: 'Outro', chords: chords(`${loop} | ${loop}`) },
    ],
  });
}

function film() {
  const high = track('High strings', 'strings', { volume: 0.7 }), low = track('Low strings', 'strings', { clef: 'bass', volume: 0.75 }), piano = track('Piano', 'piano', { volume: 0.6 });
  const pulse = [0, 2, 4, 6, 8, 10, 12, 14].map((step, i) => ({ step, len: 2, tone: [0, 2, 3, 2][i % 4] }));
  const rise = chords('Bb | C | Dm | Dm/C | Bb | C | Asus4 | A'), peak = chords('Dm | Bb | F | C | Dm | Bb | Gm | A');
  return song({
    name: 'Film cue', tonic: 2, mode: 'minor', genre: 'cinematic', mood: 'tense', bpm: 72,
    playback: { drumsOn: false, instrument: 'strings', comp: 'sustain', humanize: true },
    tracks: [high, low, piano],
    sections: [
      { name: 'Opening', chords: chords('Dm:8 | Bb:8 | Gm:8 | A:8'.replace(/ \| /g, ' ')), notes: [[piano, line('D5:4 | r:4 | F5:4 | r:4 | D5:4 | r:2 Bb4:2 | C#5:4 | r:4', 64)]] },
      { name: 'Theme', chords: chords('Dm | Bb | F | C | Gm | Dm/F | Asus4 | A'), notes: [[high, line('A4:3 D5:1 | F5:2 D5:2 | C5:3 A4:1 | G4:4 | Bb4:2 D5:2 | A4:3 F4:1 | D5:4 | C#5:4', 80)]] },
      { name: 'Rise', chords: rise, notes: [[low, figure(rise, COMMON_TIME, pulse, 36, 78)]] },
      { name: 'Peak', chords: peak, notes: [[high, line('D6:3 A5:1 | F5:2 Bb5:2 | A5:3 C6:1 | G5:4 | D6:2 F6:2 | D6:3 Bb5:1 | Bb5:2 G5:2 | A5:4', 104)], [low, figure(peak, COMMON_TIME, pulse, 36, 96)]] },
      { name: 'Ending', chords: chords('Bb | Gm | Asus4 A | D'), notes: [[piano, line('D5:4 | Bb4:4 | D5:2 C#5:2 | F#5:4', 60)]] },
    ],
  });
}

function leadSheet() {
  const melody = track('Melody', 'piano');
  const a = 'A4:2 G4:1 F4:1 | A4:3 C5:1 | Bb4:2 A4:1 G4:1 | G4:3 Bb4:1 | C5:2 A4:1 G4:1 | F4:2 A4:2 | Bb4:1 A4:1 G4:1 E4:1 |';
  const first = 'F | Dm7 | Gm7 | C7 | Am7 | Dm7 | Gm7 C7 |';
  return song({
    name: 'Lead sheet', tonic: 5, genre: 'jazz', mood: 'chill', bpm: 92,
    playback: { instrument: 'piano', comp: 'sustain', bass: 'root', swing: 0 },
    drums: { kick: 'x... .... x... ....', hat: '.... x... .... x...', ride: 'x... x... x... x...' },
    tracks: [melody],
    sections: [
      { name: 'A', chords: chords(`${first} F`), repeat: 2, notes: [[melody, line(`${a} F4:4`)]] },
      { name: 'B', chords: chords('Bbmaj7 | C7 | Am7 | Dm7 | Gm7 | C7 | Fmaj7 | C7sus4 C7'), notes: [[melody, line('D5:2 C5:1 Bb4:1 | C5:2 Bb4:1 G4:1 | C5:2 A4:2 | D5:3 C5:1 | Bb4:2 A4:1 G4:1 | E4:2 G4:2 | A4:4 | G4:2 C5:2')]] },
      { name: 'Last A', chords: chords(`${first} F`), notes: [[melody, line(`${a} F4:4`)]] },
    ],
  });
}

/** Soprano, alto, tenor, bass and chord for every beat of a short hymn tune. */
const CHORALE: string[] = [
  'B4 G4 D4 G3 G | A4 D4 A3 F#3 D/F# | G4 E4 B3 E3 Em | A4 F#4 D4 D3 D || B4 G4 D4 G3 G | C5 G4 E4 C3 C | D5 G4 B3 G3 G:2 || D5 G4 D4 B3 G/B | C5 A4 E4 A3 Am | B4 G4 E4 E3 Em | A4 E4 C4 A2 Am || G4 D4 B3 B2 G/B | G4 E4 B3 E3 Em | A4 F#4 D4 D3 D:2',
  'B4 G4 D4 G3 G | B4 G4 E4 E3 Em | C5 A4 E4 A3 Am | C5 G4 E4 C3 C || D5 G4 D4 B2 G/B | E5 G4 C4 C3 C | D5 G4 B3 G3 G:2 || C5 E4 C4 A3 Am | B4 G4 D4 B3 G/B | A4 E4 C4 C3 Am/C | A4 F#4 C4 D3 D7 || G4 D4 B3 G2 G:4',
];
function chorale() {
  const voices = [
    track('Soprano', 'organ', { pan: -0.2 }), track('Alto', 'organ', { pan: 0.1, volume: 0.7 }),
    track('Tenor', 'organ', { pan: -0.1, volume: 0.7, clef: 'bass' }), track('Bass', 'organ', { pan: 0.2, clef: 'bass' }),
  ];
  return song({
    name: 'Four-part hymn', tonic: 7, genre: 'folk', bpm: 76,
    // The voices are the whole piece. The chords stay for reading and analysis, but are not played.
    playback: { drumsOn: false, mute: { chords: true, bass: true, drums: true }, humanize: false, instrument: 'organ', comp: 'sustain', bass: 'root' },
    tracks: voices,
    sections: CHORALE.map((text, i): Part => {
      const beats = text.split('|').filter((x) => x.trim()).map((x) => x.trim().split(' '));
      const length = (b: string[]) => b[4].split(':')[1] ?? '1';
      return {
        name: i ? 'Second phrase' : 'First phrase',
        chords: chords(beats.map((b) => `${b[4].split(':')[0]}:${length(b)}`).join(' ')),
        notes: voices.map((v, k) => [v, line(beats.map((b) => `${b[k]}:${length(b)}`).join(' '), k === 0 ? 92 : 80)]),
      };
    }),
  });
}

function blank(): Project {
  const p = song({ name: 'Untitled song', tonic: 0, genre: 'pop', bpm: 104, tracks: [track('Melody', 'piano')], sections: [{ name: 'Verse', bars: 8 }] });
  return { ...p, playback: { ...p.playback, drumsOn: false, drums: fitDrums(DRUM_PRESETS.pop.pattern, 16) } };
}

// ---------- for recording ----------

const audioTrack = (name: string, more: Partial<Track> = {}): Track => track(name, 'piano', { kind: 'audio', volume: 1, ...more });
const bus = (name: string, colour: number, volume = 0.8): Bus => ({ id: uid() + uid(), name, colour, volume, pan: 0, mute: false, solo: false });
const effect = (type: string, params: Record<string, number>): Insert => ({ id: uid() + uid(), type, on: true, params });
const strip = (more: Partial<ChannelStrip>): ChannelStrip => ({ inserts: [], sends: [], output: 'master', ...more });

/** A little less of the room, a little more air, and the loud words held back. */
const VOICE = () => [effect('eq3', { low: -4, lowHz: 160, mid: 0, high: 2, highHz: 8000 }), effect('compressor', { threshold: -22, ratio: 2.5, attack: 12, release: 150, makeup: 3 })];
const SPEECH = () => [effect('eq3', { low: -5, lowHz: 120, mid: 1, midHz: 3000, high: 1, highHz: 9000 }), effect('compressor', { threshold: -24, ratio: 3, attack: 8, release: 180, makeup: 4 })];
/** Only for sending to: nothing of the dry sound comes back. */
const ROOM = (decay: number) => [effect('reverb', { decay, predelay: 25, lowcut: 220, damp: 6000, mix: 100 })];

interface Recording {
  name: string; genre: GenreId; bpm: number; bars?: number; section?: string; tonic?: number; mode?: ModeId;
  tracks: Track[]; buses?: Bus[]; strips?: Record<string, ChannelStrip>;
}
/** One empty section with the band silent and nothing on the master, so what is recorded comes out as it went in. */
function recording({ name, genre, bpm, bars = 16, section: part = 'Song', tonic = 0, mode = 'major', tracks, buses = [], strips = {} }: Recording): Project {
  const p = song({ name, tonic, mode, genre, bpm, tracks, sections: [{ name: part, bars }], playback: { drumsOn: false } });
  // Someone who records does not want a band that they never asked for. The Add menu has it.
  const made = { ...p, ...emptyDaw('clean'), band: [], buses, strips };
  return { ...made, schemaVersion: formatOf(made) };
}

function overBeat() {
  const beat = audioTrack('Beat', { volume: 0.75 }), vocal = audioTrack('Vocal'), verb = bus('Reverb', 5);
  return recording({ name: 'Record over a beat', genre: 'rnb', bpm: 90, tracks: [beat, vocal], buses: [verb], strips: { [vocal.id]: strip({ inserts: VOICE(), sends: [{ bus: verb.id, level: 0.2, pre: false }] }), [verb.id]: strip({ inserts: ROOM(1.4) }) } });
}
function vocals() {
  const lead = audioTrack('Lead vocal'), double = audioTrack('Double', { volume: 0.55 }), left = audioTrack('Harmony left', { volume: 0.55, pan: -0.5 }), right = audioTrack('Harmony right', { volume: 0.55, pan: 0.5 });
  const all = bus('Vocals', 1, 1), verb = bus('Reverb', 5);
  const voice = (level: number) => strip({ inserts: VOICE(), sends: [{ bus: verb.id, level, pre: false }], output: all.id });
  return recording({ name: 'Vocal recording', genre: 'pop', bpm: 100, tracks: [lead, double, left, right], buses: [all, verb], strips: { [lead.id]: voice(0.2), [double.id]: voice(0.12), [left.id]: voice(0.3), [right.id]: voice(0.3), [verb.id]: strip({ inserts: ROOM(1.8) }) } });
}
function sampling() {
  const loop = audioTrack('Sample'), chops = audioTrack('Chops', { volume: 0.8 }), bass = track('Bass', 'synthbass', { volume: 0.7, clef: 'bass' }), keys = track('Keys', 'epiano', { volume: 0.55 });
  const verb = bus('Reverb', 5);
  return recording({ name: 'Sample-based production', genre: 'lofi', bpm: 86, bars: 8, section: 'Loop', mode: 'minor', tonic: 9, tracks: [loop, chops, bass, keys], buses: [verb], strips: { [loop.id]: strip({ inserts: [effect('eq3', { low: -3, lowHz: 120, high: -3, highHz: 7000 })] }), [chops.id]: strip({ sends: [{ bus: verb.id, level: 0.15, pre: false }] }), [keys.id]: strip({ sends: [{ bus: verb.id, level: 0.2, pre: false }] }), [verb.id]: strip({ inserts: ROOM(1.2) }) } });
}
function hipHop() {
  const drums = audioTrack('Drum loop'), sample = audioTrack('Sample', { volume: 0.7 }), low = track('808', 'synthbass', { volume: 0.8, clef: 'bass' }), vocal = audioTrack('Vocal'), adlibs = audioTrack('Ad-libs', { volume: 0.5, pan: 0.3 });
  const beat = bus('Beat', 2, 1), voices = bus('Vocals', 1, 1), verb = bus('Reverb', 5);
  return recording({ name: 'Hip-hop production', genre: 'rnb', bpm: 88, mode: 'minor', tonic: 5, tracks: [drums, sample, low, vocal, adlibs], buses: [beat, voices, verb], strips: {
    [drums.id]: strip({ output: beat.id }), [sample.id]: strip({ inserts: [effect('eq3', { low: -6, lowHz: 150 })], output: beat.id }), [low.id]: strip({ output: beat.id }),
    [vocal.id]: strip({ inserts: VOICE(), sends: [{ bus: verb.id, level: 0.15, pre: false }], output: voices.id }), [adlibs.id]: strip({ inserts: VOICE(), sends: [{ bus: verb.id, level: 0.35, pre: false }], output: voices.id }),
    [verb.id]: strip({ inserts: ROOM(1.1) }),
  } });
}
function podcast() {
  const host = audioTrack('Host'), guest = audioTrack('Guest'), music = audioTrack('Music', { volume: 0.3 }), speech = bus('Speech', 1, 1);
  return recording({ name: 'Podcast', genre: 'pop', bpm: 120, bars: 64, section: 'Episode', tracks: [host, guest, music], buses: [speech], strips: {
    [host.id]: strip({ inserts: SPEECH(), output: speech.id }), [guest.id]: strip({ inserts: SPEECH(), output: speech.id }), master: strip({ inserts: [effect('limiter', { gain: 0, ceiling: -1 })] }),
  } });
}
function guitars() {
  const one = audioTrack('Guitar 1', { pan: -0.4, volume: 0.8 }), two = audioTrack('Guitar 2', { pan: 0.4, volume: 0.8 }), lead = audioTrack('Lead guitar', { volume: 0.8 }), verb = bus('Reverb', 5);
  const rhythm = () => strip({ inserts: [effect('eq3', { low: -3, lowHz: 110 })], sends: [{ bus: verb.id, level: 0.12, pre: false }] });
  return recording({ name: 'Guitar recording', genre: 'rock', bpm: 110, tonic: 4, tracks: [one, two, lead], buses: [verb], strips: { [one.id]: rhythm(), [two.id]: rhythm(), [lead.id]: strip({ inserts: [effect('compressor', { threshold: -20, ratio: 2, attack: 20, release: 200, makeup: 2 })], sends: [{ bus: verb.id, level: 0.28, pre: false }] }), [verb.id]: strip({ inserts: ROOM(1.6) }) } });
}
function remix() {
  const vocal = audioTrack('Original vocal'), rest = audioTrack('Original music', { volume: 0.7 }), beat = audioTrack('New drums'), bass = track('New bass', 'synthbass', { volume: 0.7, clef: 'bass' }), synth = track('New synth', 'lead', { volume: 0.5 });
  const original = bus('Original', 3, 1), added = bus('New parts', 4, 1), verb = bus('Reverb', 5);
  return recording({ name: 'Remix', genre: 'edm', bpm: 124, bars: 32, mode: 'minor', tonic: 9, tracks: [vocal, rest, beat, bass, synth], buses: [original, added, verb], strips: {
    [vocal.id]: strip({ sends: [{ bus: verb.id, level: 0.2, pre: false }], output: original.id }), [rest.id]: strip({ output: original.id }), [beat.id]: strip({ output: added.id }), [bass.id]: strip({ output: added.id }),
    [synth.id]: strip({ sends: [{ bus: verb.id, level: 0.2, pre: false }], output: added.id }), [verb.id]: strip({ inserts: ROOM(2) }),
  } });
}
const emptyAudio = () => recording({ name: 'Audio project', genre: 'pop', bpm: 120, tracks: [audioTrack('Audio 1')] });

export const TEMPLATES: Template[] = [
  { id: 'empty', name: 'Empty project', about: 'No tracks, no chords and no band. Add only what you want.', build: () => ({ ...emptyProject(), name: 'Untitled song' }) },
  { id: 'blank', name: 'Blank song', about: 'One empty section of eight bars and one track. The drums are off.', build: blank },
  { id: 'pop', name: 'Pop song', about: 'Verse, pre-chorus and chorus twice, a bridge and a double last chorus, in D major.', build: pop },
  { id: 'songwriter', name: 'Singer-songwriter', about: 'A slow 6/8 in G major for voice and nylon guitar, with a quiet kit.', build: songwriter },
  { id: 'blues', name: '12-bar blues', about: 'A shuffle in A with a quick change, a turnaround into each chorus and room for a solo.', build: blues },
  { id: 'jazz', name: 'Jazz standard form', about: 'AABA, 32 bars, on rhythm changes in B♭ with a cycle of dominants in the bridge.', build: jazz },
  { id: 'waltz', name: 'Waltz', about: 'Two 16-bar strains in 3/4: F major, a trio in B♭, and back.', build: waltz },
  { id: 'lofi', name: 'Lo-fi loop', about: 'Four bars of ninth chords in E♭ over a swung beat, with a turn to break it up.', build: lofi },
  { id: 'edm', name: 'Build and drop', about: 'A minor at 126. The riser doubles its speed as it goes, then stops a beat before the drop.', build: edm },
  { id: 'film', name: 'Film cue', about: 'Strings and piano in D minor, from a bare opening to a peak and a major ending.', build: film },
  { id: 'lead', name: 'Lead sheet', about: 'A 32-bar ballad with its melody written out under the chord symbols, ready for the score.', build: leadSheet },
  { id: 'hymn', name: 'Four-part hymn', about: 'Soprano, alto, tenor and bass, voiced by the usual rules, eight bars in G major.', build: chorale },
  { id: 'overbeat', kind: 'audio', name: 'Record over a beat', about: 'A track for the beat and one for your voice, which has gentle tone and level control and a reverb to send to.', build: overBeat },
  { id: 'vocal', kind: 'audio', name: 'Vocal recording', about: 'Lead, double and two harmonies through one vocal bus, with a shared reverb.', build: vocals },
  { id: 'sampling', kind: 'audio', name: 'Sample-based production', about: 'A sample, its chops, bass and keys over an eight-bar loop.', build: sampling },
  { id: 'hiphop', kind: 'audio', name: 'Hip-hop production', about: 'Drum loop, sample and 808 on a beat bus, vocal and ad-libs on a vocal bus.', build: hipHop },
  { id: 'podcast', kind: 'audio', name: 'Podcast recording', about: 'Host, guest and quiet music. Voices are evened out, and a limiter keeps the whole below full scale.', build: podcast },
  { id: 'guitar', kind: 'audio', name: 'Guitar recording', about: 'Two rhythm guitars, one on each side, and a lead with more reverb.', build: guitars },
  { id: 'remix', kind: 'audio', name: 'Remix project', about: 'The original on one bus and your new parts on another, so you can balance the two.', build: remix },
  { id: 'audio', kind: 'audio', name: 'Empty audio project', about: 'One audio track, no band and nothing on the master.', build: emptyAudio },
];

/** A new song from any song: nothing in it shares an id with the original, except the sound files, which are never changed. */
export function songFrom(source: Project, name = source.name): Project {
  const now = Date.now();
  const fresh = (items: readonly { id: string }[]) => new Map(items.map((x) => [x.id, uid() + uid()]));
  const tracks = fresh(source.tracks), buses = fresh(source.buses), patterns = fresh(source.patterns), sections = fresh(source.sections), stacks = fresh(source.stacks);
  const inserts = fresh(Object.values(source.strips).flatMap((s) => s.inserts));
  const takes = new Map(source.clips.flatMap((c) => (c.takes ? [[c.takes, uid() + uid()] as const] : [])));
  // The band, the click and the master are called the same in every song.
  const channel = (id: string) => tracks.get(id) ?? buses.get(id) ?? id;
  const moved = <T,>(by: Readonly<Record<string, T>>, to: (id: string) => string) => Object.fromEntries(Object.entries(by).map(([id, x]) => [to(id), x]));
  const played = source.performance;
  const target = (t: string) => { const [kind, id, ...rest] = t.split(':'); return kind === 'fx' ? ['fx', inserts.get(id) ?? id, ...rest].join(':') : kind === 'send' ? `send:${buses.get(id) ?? id}` : t; };
  return {
    ...source, id: uid() + uid(), name, folder: '', favourite: false, createdAt: now, updatedAt: now + 1, activeSection: 0,
    tracks: source.tracks.map((t) => ({ ...t, id: tracks.get(t.id)!, solo: false })),
    sections: source.sections.map((s) => ({
      ...s, id: sections.get(s.id)!, chords: s.chords.map((c) => ({ ...c, id: uid() })), ...(s.controls ? { controls: moved(s.controls, channel) } : {}),
      notes: Object.fromEntries(Object.entries(s.notes).flatMap(([id, list]) => { const to = tracks.get(id); return to ? [[to, list.map((n) => ({ ...n, id: uid() }))]] : []; })),
    })),
    tempo: source.tempo.map((t) => ({ ...t, id: uid() + uid() })),
    markers: source.markers.map((m) => ({ ...m, id: uid() + uid() })),
    clips: source.clips.map((c) => ({ ...c, id: uid() + uid(), trackId: channel(c.trackId), takes: c.takes && takes.get(c.takes)! })),
    buses: source.buses.map((b) => ({ ...b, id: buses.get(b.id)!, solo: false })),
    strips: Object.fromEntries(Object.entries(source.strips).map(([id, s]) => [channel(id), {
      ...s, inserts: s.inserts.map((i) => ({ ...i, id: inserts.get(i.id)!, ...(i.side ? { side: channel(i.side) } : {}) })), sends: s.sends.map((x) => ({ ...x, bus: channel(x.bus) })), output: channel(s.output),
      ...(s.macros ? { macros: s.macros.map((m) => ({ ...m, id: uid() + uid(), maps: m.maps.map((x) => ({ ...x, insert: inserts.get(x.insert) ?? x.insert })) })) } : {}),
    }])),
    order: source.order.map(channel),
    looks: Object.fromEntries(Object.entries(source.looks).map(([id, l]) => [channel(id), l.stack ? { ...l, stack: stacks.get(l.stack) ?? l.stack } : l])),
    stacks: source.stacks.map((s) => ({ ...s, id: stacks.get(s.id)!, ...(s.bus ? { bus: channel(s.bus) } : {}) })),
    ...(played ? { performance: { ...played, channels: moved(played.channels, channel), sections: moved(played.sections, (id) => sections.get(id) ?? id) } } : {}),
    automation: source.automation.map((l) => ({ ...l, id: uid() + uid(), channel: channel(l.channel), target: target(l.target), points: l.points.map((q) => ({ ...q, id: uid() + uid() })) })),
    patterns: source.patterns.map((q) => ({ ...q, id: patterns.get(q.id)! })),
    blocks: source.blocks.map((b) => ({ ...b, id: uid() + uid(), trackId: channel(b.trackId), patternId: patterns.get(b.patternId) ?? b.patternId })),
  };
}

/** Keep a song as a template under a name of its own. Two templates never share a name. */
export async function saveAsTemplate(source: Project, wanted: string): Promise<UserTemplate | null> {
  const names = new Set((await listUserTemplates()).map((t) => t.name));
  const base = wanted.trim() || source.name;
  let name = base;
  for (let n = 2; names.has(name); n++) name = `${base} ${n}`;
  const t: UserTemplate = { id: uid() + uid(), name, at: Date.now(), project: songFrom(source, name) };
  return await putUserTemplates([t]) ? t : null;
}
