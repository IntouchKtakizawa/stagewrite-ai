// MusicXML 4.0 (partwise): write a song for Dorico, MuseScore, Sibelius or Finale, and read one back.
// Export reads the same bars as the score on screen. Import turns written music into sections, tracks and
// chords, and says in plain words what could not be carried over.
import { soundOf } from '../../audio/instruments/programs';
import { instrumentForProgram, instrumentLabel, isBassInstrument, TRACK_INSTRUMENT_IDS, type InstrumentId } from '../../audio/presets';
import type { Head, VoiceItem, VoiceLine } from '../../music/measures';
import type { NoteEvent } from '../../music/notes';
import type { TempoPoint } from '../../music/tempo';
import { DAW_LIMITS } from '../../state/daw';
import { sameKey } from '../../state/keys';
import { spellRoot, tonicOf } from '../../music/spelling';
import { BPM_MAX, BPM_MIN, clampBpm as bounded, MODES, prefersFlats, uid, type Chord, type ModeId, type Quality } from '../../music/theory';
import { barTicks, COMMON_TIME, groupsLabel, PPQ, sameTs, tsFullLabel, tsLabel, usualGroups, type TimeSignature } from '../../music/timing';
import { LIMITS, MAX_CHORD_BEATS, noteTracks, parseProject, sectionTicks, TRACK_BASE, type Project, type Section, type SongKey, type Track } from '../../state/schema';
import { partBars, scoreBars, sectionScoreKey, songMarks, tempoMarks, writtenOctave, type ScoreBar, type ScoreChord, type TempoMark } from './model';

// ---------- what both directions agree on ----------

type Degree = [value: number, alter: number, type: 'add' | 'alter' | 'subtract'];
/** The standard kind for each chord quality, plus the degrees MusicXML adds to it. */
const KINDS: Record<Quality, { kind: string; degrees?: Degree[] }> = {
  '': { kind: 'major' }, m: { kind: 'minor' }, dim: { kind: 'diminished' }, aug: { kind: 'augmented' }, '5': { kind: 'power' },
  sus2: { kind: 'suspended-second' }, sus4: { kind: 'suspended-fourth' }, '6': { kind: 'major-sixth' }, m6: { kind: 'minor-sixth' },
  '7': { kind: 'dominant' }, maj7: { kind: 'major-seventh' }, m7: { kind: 'minor-seventh' }, m7b5: { kind: 'half-diminished' }, dim7: { kind: 'diminished-seventh' }, mMaj7: { kind: 'major-minor' },
  '9': { kind: 'dominant-ninth' }, maj9: { kind: 'major-ninth' }, m9: { kind: 'minor-ninth' }, '13': { kind: 'dominant-13th' }, m11: { kind: 'minor-11th' },
  add9: { kind: 'major', degrees: [[9, 0, 'add']] }, madd9: { kind: 'minor', degrees: [[9, 0, 'add']] }, add11: { kind: 'major', degrees: [[11, 0, 'add']] },
  '69': { kind: 'major-sixth', degrees: [[9, 0, 'add']] }, '7sus4': { kind: 'suspended-fourth', degrees: [[7, -1, 'add']] },
  '7b9': { kind: 'dominant', degrees: [[9, -1, 'add']] }, '7#9': { kind: 'dominant', degrees: [[9, 1, 'add']] }, '7#11': { kind: 'dominant', degrees: [[11, 1, 'add']] },
};
const signature = (kind: string, degrees: Degree[]) => [kind, ...degrees.map((d) => `${d[2]}${d[0]}${d[1] < 0 ? 'b' : d[1] > 0 ? '#' : ''}`).sort()].join(' ');
const BY_KIND = new Map((Object.entries(KINDS) as [Quality, (typeof KINDS)[Quality]][]).map(([q, k]) => [signature(k.kind, k.degrees ?? []), q]));
/** Kinds with no exact counterpart here, and the closest one. */
const NEAREST_KIND: Record<string, Quality> = {
  'dominant-11th': '9', 'major-11th': 'maj9', 'major-13th': 'maj9', 'minor-13th': 'm11', 'augmented-seventh': 'aug', 'suspended-second': 'sus2',
  pedal: '5', Neapolitan: '', Italian: '7', French: '7', German: '7', Tristan: 'm7b5',
};

const TYPES: Record<number, string> = { 1: 'whole', 2: 'half', 4: 'quarter', 8: 'eighth', 16: '16th', 32: '32nd' };
const UNIT_TICKS: Record<string, number> = { long: 7680, breve: 3840, whole: 1920, half: 960, quarter: 480, eighth: 240, '16th': 120, '32nd': 60, '64th': 30 };
const ACCIDENTALS: Record<string, string> = { '-2': 'flat-flat', '-1': 'flat', 0: 'natural', 1: 'sharp', 2: 'double-sharp' };

// ---------- export ----------

// Control characters are not allowed in XML 1.0 at all, not even escaped.
// oxlint-disable-next-line no-control-regex
const esc = (s: string) => s.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]/g, '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

function harmonyXml(c: ScoreChord, fifths: number, offset: number): string {
  const root = spellRoot(c.chord, fifths);
  const step = (tag: string, letter: string, acc: number) => `<${tag}-step>${letter}</${tag}-step>${acc ? `<${tag}-alter>${acc}</${tag}-alter>` : ''}`;
  const { kind, degrees = [] } = KINDS[c.chord.quality];
  // The bass name is already worked out in the symbol: C/E, D♭/F.
  const bass = /\/([A-G])([#b]*)$/.exec(c.symbol);
  const bassXml = c.chord.bass !== undefined && bass ? `<bass>${step('bass', bass[1], bass[2].length * (bass[2][0] === 'b' ? -1 : 1))}</bass>` : '';
  return `<harmony><root>${step('root', root.letter, root.acc)}</root><kind>${kind}</kind>${bassXml}${degrees.map(([v, a, t]) => `<degree><degree-value>${v}</degree-value><degree-alter>${a}</degree-alter><degree-type>${t}</degree-type></degree>`).join('')}${offset ? `<offset>${offset}</offset>` : ''}</harmony>`;
}

const noHarmonyXml = (offset: number) => `<harmony><root><root-step>C</root-step></root><kind text="N.C.">none</kind>${offset ? `<offset>${offset}</offset>` : ''}</harmony>`;

/** Beam tags for each item of a voice. */
function beamTags(voice: VoiceLine): Map<number, string> {
  const out = new Map<number, string>();
  for (const { items } of voice.beams) {
    const count = items.map((i) => Math.log2(voice.items[i].base) - 2);
    items.forEach((item, k) => {
      let xml = '';
      for (let l = 1; l <= count[k]; l++) {
        const before = k > 0 && count[k - 1] >= l, after = k + 1 < items.length && count[k + 1] >= l;
        xml += `<beam number="${l}">${before && after ? 'continue' : after ? 'begin' : before ? 'end' : k > 0 ? 'backward hook' : 'forward hook'}</beam>`;
      }
      out.set(item, xml);
    });
  }
  return out;
}

function voiceXml(voice: VoiceLine, number: number, vel: Map<string, number>, before: (item: VoiceItem) => string): string {
  const beams = beamTags(voice);
  let xml = '';
  voice.items.forEach((it, i) => {
    xml += before(it);
    if (it.hidden) { xml += `<forward><duration>${it.ticks}</duration><voice>${number}</voice></forward>`; return; }
    const tuplet = it.tuplet === undefined ? null : voice.tuplets[it.tuplet];
    const timing = tuplet ? `<time-modification><actual-notes>${tuplet.actual}</actual-notes><normal-notes>${tuplet.normal}</normal-notes><normal-type>${TYPES[tuplet.base]}</normal-type></time-modification>` : '';
    const type = `<type>${TYPES[it.base]}</type>${'<dot/>'.repeat(it.dots)}`;
    const bracket = tuplet ? `${tuplet.first === i ? '<tuplet type="start" bracket="yes" number="1"/>' : ''}${tuplet.last === i ? '<tuplet type="stop" number="1"/>' : ''}` : '';
    if (!it.heads.length) {
      xml += `<note><rest${it.full ? ' measure="yes"' : ''}/><duration>${it.ticks}</duration><voice>${number}</voice>${it.full ? '' : type}${timing}${bracket ? `<notations>${bracket}</notations>` : ''}</note>`;
      return;
    }
    it.heads.forEach((h: Head, k) => {
      const { letter, acc, octave } = h.spelled;
      const tied = (tag: string) => `${h.tieIn ? `<${tag} type="stop"/>` : ''}${h.tieOut ? `<${tag} type="start"/>` : ''}`;
      const notations = tied('tied') + (k ? '' : bracket);
      // MusicXML gives loudness as a percentage of a standard forte, which is velocity 90.
      const loud = Math.round(((vel.get(h.ids[0]) ?? 90) / 90) * 10000) / 100;
      xml += `<note dynamics="${loud}">${k ? '<chord/>' : ''}<pitch><step>${letter}</step>${acc ? `<alter>${acc}</alter>` : ''}<octave>${octave}</octave></pitch><duration>${it.ticks}</duration>${tied('tie')}`
        + `<voice>${number}</voice>${type}${h.showAcc ? `<accidental>${ACCIDENTALS[h.spelled.acc]}</accidental>` : ''}${timing}${k ? '' : beams.get(i) ?? ''}${notations ? `<notations>${notations}</notations>` : ''}</note>`;
    });
  });
  return xml;
}

/** A key and a metre, each only when it is written. Beats grouped in an unusual way are written as "3+2+2". */
function signatureXml(key: { fifths: number; mode: ModeId } | null, ts: TimeSignature | null): string {
  return (key ? `<key><fifths>${key.fifths}</fifths><mode>${key.mode === 'harmonic' ? 'minor' : key.mode}</mode></key>` : '')
    + (ts ? `<time><beats>${ts.groups && tsFullLabel(ts) !== tsLabel(ts) ? groupsLabel(ts.groups) : ts.num}</beats><beat-type>${ts.den}</beat-type></time>` : '');
}

const tempoXml = (m: TempoMark) => {
  const place = m.tick ? `<offset sound="yes">${m.tick}</offset>` : '';
  if (m.word) return `<direction placement="above"><direction-type><words>${m.word}</words></direction-type>${place}</direction>`;
  return `<direction placement="above"><direction-type><metronome><beat-unit>quarter</beat-unit><per-minute>${m.bpm}</per-minute></metronome></direction-type>${place}<sound tempo="${m.bpm}"/></direction>`;
};

/** The song as a MusicXML 4.0 partwise score. Melody tracks become parts, and chords become chord symbols. */
export function exportMusicXml(project: Project): string {
  const p = { ...project, tracks: noteTracks(project) }, ts = p.timeSig;
  const keys = p.sections.map((s) => sectionScoreKey(p, s, prefersFlats(p.tonic, p.mode), false));
  const bars = scoreBars(p.sections, ts, keys.map((k) => k.fifths), tempoMarks(p));
  // A song without tracks still has harmony to write, on a staff of rests.
  const chordsOnly: Track = { ...TRACK_BASE, id: 'chords', name: 'Chords', instrument: p.playback.instrument, volume: 0.8, pan: 0, mute: false, solo: false, clef: 'treble' };
  const tracks = p.tracks.length ? p.tracks : [chordsOnly], marks = songMarks(p);
  const partId = (i: number) => (p.tracks.length ? `P${i + 1}` : 'chords');

  const list = tracks.map((t, i) => {
    // Programs are counted from 1 here. A kit is the first one on the channel for drums.
    const id = partId(i), sound = soundOf(t), channel = sound.program === null ? 10 : i % 15 + 1 + (i % 15 >= 9 ? 1 : 0);
    return `<score-part id="${id}"><part-name>${esc(t.name)}</part-name><score-instrument id="${id}-I1"><instrument-name>${esc(sound.name)}</instrument-name></score-instrument>`
      + `<midi-instrument id="${id}-I1"><midi-channel>${channel}</midi-channel><midi-program>${(sound.program ?? 0) + 1}</midi-program><volume>${Math.round(t.volume * 100)}</volume><pan>${Math.round(t.pan * 90)}</pan></midi-instrument></score-part>`;
  }).join('\n    ');

  const parts = tracks.map((t, i) => {
    const octave = writtenOctave(t);
    const written = p.sections.map((s, k) => partBars(s, t.id, ts, keys[k]));
    const measures = bars.map((bar, b) => {
      const section = p.sections[bar.sectionIndex], key = keys[bar.sectionIndex], old = bars[b - 1];
      const vel = new Map((section.notes[t.id] ?? []).map((n) => [n.id, n.vel]));
      let xml = '';
      if (bar.first && bar.repeat > 1) xml += '<barline location="left"><bar-style>heavy-light</bar-style><repeat direction="forward"/></barline>';
      if (b === 0) {
        xml += `<attributes><divisions>${PPQ}</divisions>${signatureXml(key, bar.ts)}`
          + `<clef><sign>${t.clef === 'bass' ? 'F' : 'G'}</sign><line>${t.clef === 'bass' ? 4 : 2}</line>${octave ? `<clef-octave-change>${-octave}</clef-octave-change>` : ''}</clef></attributes>`;
      }
      else if (bar.first) {
        const was = keys[old.sectionIndex], signs = signatureXml(was.fifths === key.fifths && was.mode === key.mode ? null : key, sameTs(old.ts, bar.ts) ? null : bar.ts);
        if (signs) xml += `<attributes>${signs}</attributes>`;
      }
      if (i === 0) {
        for (const m of bar.tempi) xml += tempoXml(m);
        for (const m of marks[bar.sectionIndex]) if (m.tick >= bar.start && m.tick < bar.start + bar.ticks) xml += `<direction placement="above"><direction-type><words>${esc(m.text)}</words></direction-type>${m.tick > bar.start ? `<offset>${m.tick - bar.start}</offset>` : ''}</direction>`;
        if (bar.first) xml += `<direction placement="above"><direction-type><rehearsal>${esc(section.name)}</rehearsal></direction-type></direction>`;
      }
      const harmony = i === 0 ? harmonyEvents(bar, section, bars[b - 1]) : [];
      const staff = written[bar.sectionIndex][Math.round(bar.start / barTicks(bar.ts))];
      staff.voices.forEach((v, k) => {
        if (k) xml += `<backup><duration>${bar.ticks}</duration></backup>`;
        xml += voiceXml(v, k + 1, vel, (it) => (k ? '' : harmony.filter((h) => h.tick >= it.start && h.tick < it.start + it.ticks).map((h) => h.xml(key.fifths, h.tick - it.start)).join('')));
      });
      if (bar.last && (bar.repeat > 1 || b === bars.length - 1)) {
        xml += `<barline location="right"><bar-style>light-heavy</bar-style>${bar.repeat > 1 ? `<repeat direction="backward"${bar.repeat > 2 ? ` times="${bar.repeat}"` : ''}/>` : ''}</barline>`;
      }
      return `    <measure number="${bar.number}">${xml}</measure>`;
    }).join('\n');
    return `  <part id="${partId(i)}">\n${measures}\n  </part>`;
  }).join('\n');

  return `<?xml version="1.0" encoding="UTF-8" standalone="no"?>
<!DOCTYPE score-partwise PUBLIC "-//Recordare//DTD MusicXML 4.0 Partwise//EN" "http://www.musicxml.org/dtds/partwise.dtd">
<score-partwise version="4.0">
  <work><work-title>${esc(p.name)}</work-title></work>
  <identification><encoding><software>StageWrite Studio</software><supports element="accidental" type="yes"/><supports element="beam" type="yes"/></encoding></identification>
  <part-list>
    ${list}
  </part-list>
${parts}
</score-partwise>
`;
}

/** Chord symbols of a bar, and "N.C." where the harmony of a section runs out before its bars do. */
function harmonyEvents(bar: ScoreBar, section: Section, previous?: ScoreBar): { tick: number; xml: (fifths: number, offset: number) => string }[] {
  const out = bar.chords.map((c) => ({ tick: c.tick, xml: (f: number, o: number) => harmonyXml(c, f, o) }));
  const end = section.chords.reduce((t, c) => t + c.beats * PPQ, 0) - bar.start;
  const stopsHere = end >= 0 && end < bar.ticks && (section.chords.length ? true : bar.first && !!previous?.harmony);
  if (stopsHere) out.push({ tick: end, xml: (_f, o) => noHarmonyXml(o) });
  return out;
}

// ---------- import ----------

/** Larger than any real score StageWrite can hold; stops a runaway file before it is parsed. */
export const MAX_XML_LENGTH = 24_000_000;
const MAX_PLAYED_BARS = 4000;

export interface ImportResult { project: Project; warnings: string[] }

export const importMusicXml = (xml: string): Project => importMusicXmlDetailed(xml).project;

const kids = (el: Element, tag?: string) => [...el.children].filter((c) => !tag || c.tagName === tag);
const kid = (el: Element | undefined, tag: string) => (el ? [...el.children].find((c) => c.tagName === tag) : undefined);
const path = (el: Element | undefined, ...tags: string[]) => tags.reduce<Element | undefined>((e, t) => kid(e, t), el);
const textOf = (el: Element | undefined) => el?.textContent?.trim() ?? '';
const number = (s: string | null | undefined): number | undefined => { const n = s ? Number(s) : NaN; return Number.isFinite(n) ? n : undefined; };
const numOf = (el: Element | undefined) => number(textOf(el));

interface RawNote { start: number; end: number; pitch: number; vel: number; staff: number; tieIn: boolean; tieOut: boolean }
interface RawHarmony { at: number; chord: { root: number; quality: Quality; bass?: number } | null }
interface RawBar {
  notes: RawNote[]; harmony: RawHarmony[]; ticks: number; time: TimeSignature; key?: SongKey;
  /** Tempo marks, and the words that say the next one is reached gradually. */
  tempi: { at: number; bpm?: number; gradual?: boolean }[];
  mark?: string; forward?: boolean; backward?: number; endingStart?: number[]; endingStop?: boolean;
}
interface RawPart { bars: RawBar[]; staves: number; clefs: Map<number, 'treble' | 'bass'>; key?: SongKey; time?: TimeSignature; tempo?: number }

const PITCH: Record<string, number> = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };

/** Read a MusicXML score. Throws an Error that can be shown to the user; everything less serious is a warning. */
export function importMusicXmlDetailed(xml: string): ImportResult {
  if (xml.startsWith('PK')) throw new Error('This is a compressed MusicXML file (.mxl). Export it again as uncompressed MusicXML (.musicxml or .xml).');
  if (xml.length > MAX_XML_LENGTH) throw new Error('This file is too large to be a song StageWrite can open.');
  // A real score never declares entities. Refusing them here rules out entity-expansion attacks before
  // the parser sees them. DOMParser does not run scripts, and it does not fetch external DTDs or entities.
  if (/<!ENTITY/i.test(xml)) throw new Error('This file declares XML entities, which scores do not need, so it was not opened.');
  const doc = new DOMParser().parseFromString(xml.replace(/^\uFEFF/, ''), 'application/xml');
  const root = doc.documentElement as Element | null;
  if (!root || doc.getElementsByTagName('parsererror').length) throw new Error('This file is not valid XML, so it could not be read. It may be damaged or incomplete.');
  if (root.tagName === 'score-timewise') throw new Error('This score is stored bar by bar (timewise MusicXML). Export it again as partwise MusicXML, which is the usual kind.');
  if (root.tagName !== 'score-partwise') throw new Error('This is not a MusicXML score.');

  /** Only our own words are known to mean that the next tempo is reached gradually. */
  const ours = textOf(path(root, 'identification', 'encoding', 'software')).startsWith('StageWrite');
  const warnings = new Set<string>();
  const warn = (s: string) => { warnings.add(s); };
  const partEls = kids(root, 'part');
  if (!partEls.length || !partEls.some((p) => kids(p, 'measure').length)) throw new Error('This score has no bars in it.');
  const info = new Map(kids(kid(root, 'part-list') ?? root, 'score-part').map((e) => [e.getAttribute('id') ?? '', e]));
  const parts = partEls.map((el) => ({ el, id: el.getAttribute('id') ?? '', raw: readPart(el, warn) }));

  const lead = parts[0].raw;
  const count = Math.max(...parts.map((p) => p.raw.bars.length));
  if (parts.some((p) => p.raw.bars.length !== count)) warn('Some parts have fewer bars than others. The missing bars are empty.');
  const timeSig = lead.time ?? COMMON_TIME;
  const times = Array.from({ length: count }, (_, i) => (lead.bars[i] ?? parts.find((p) => p.raw.bars[i])!.raw.bars[i]).time);
  const songKey: SongKey = lead.key ?? { tonic: 0, mode: 'major' };
  const keys = Array.from({ length: count }, (_, i) => lead.bars[i]?.key ?? songKey);
  const barLengths = times.map((t, i) => Math.max(...parts.map((p) => p.raw.bars[i]?.ticks ?? 0)) || barTicks(t));
  // Repeats, marks and endings may be written in any part; most programs repeat them in all of them.
  const flags = Array.from({ length: count }, (_, i) => {
    const all = parts.map((p) => p.raw.bars[i]).filter((b): b is RawBar => !!b);
    const pickOne = <T,>(f: (b: RawBar) => T | undefined) => { for (const b of all) { const v = f(b); if (v !== undefined) return v; } return undefined; };
    return { change: i > 0 && (!sameTs(times[i], times[i - 1]) || !sameKey(keys[i], keys[i - 1])), mark: pickOne((b) => b.mark), forward: pickOne((b) => b.forward) ?? false, backward: pickOne((b) => b.backward), endingStart: pickOne((b) => b.endingStart), endingStop: pickOne((b) => b.endingStop) ?? false };
  });
  const runs = playOrder(flags, warn);

  // ---- tracks: one per staff that holds notes, or per part when it is empty ----
  interface Source { part: number; staff: number; track: Track }
  const sources: Source[] = [];
  parts.forEach(({ id, raw }, part) => {
    const el = info.get(id);
    if (id === 'chords' && raw.bars.every((b) => !b.notes.length)) return;
    const used = [...new Set(raw.bars.flatMap((b) => b.notes.map((n) => n.staff)))].sort((a, b) => a - b);
    const staves = used.length ? used : [1];
    const name = textOf(kid(el, 'part-name')) || `Part ${part + 1}`;
    const midi = kid(el, 'midi-instrument');
    const volume = numOf(kid(midi, 'volume')), pan = numOf(kid(midi, 'pan'));
    const instrument = instrumentFor(numOf(kid(midi, 'midi-program')), `${textOf(path(el, 'score-instrument', 'instrument-name'))} ${name}`);
    for (const staff of staves) {
      sources.push({ part, staff, track: {
        ...TRACK_BASE, id: uid(), name: staves.length > 1 ? `${name.slice(0, LIMITS.trackName - 4)} (${staff})` : name.slice(0, LIMITS.trackName), instrument,
        volume: volume === undefined ? 0.8 : Math.min(1, Math.max(0, volume / 100)), pan: pan === undefined ? 0 : Math.max(-1, Math.min(1, pan / 90)),
        mute: false, solo: false, clef: raw.clefs.get(staff) ?? (isBassInstrument(instrument) ? 'bass' : 'treble'),
      } });
    }
    if (staves.length > 1) warn(`"${name}" has ${staves.length} staves, so it became ${staves.length} tracks.`);
  });
  if (sources.length > LIMITS.tracks) warn(`The score has ${sources.length} staves. Only the first ${LIMITS.tracks} were opened.`);
  const kept = sources.slice(0, LIMITS.tracks);

  // ---- sections ----
  if (runs.length > LIMITS.sections) warn(`The score has more than ${LIMITS.sections} sections. The rest was left out.`);
  const harmonyPart = parts.find((p) => p.raw.bars.some((b) => b.harmony.length))?.raw;
  const names = new Map<string, number>();
  let mark = '';
  let split = false, uneven = false, late = false, holes = false, rounded = false;

  const sections: Section[] = runs.slice(0, LIMITS.sections).map((run, r) => {
    const starts: number[] = [], ts = times[run.from], bar = barTicks(ts);
    let length = 0;
    for (let i = run.from; i < run.to; i++) {
      // A pickup is written at the end of a full first bar, so the barlines that follow stay in place.
      const pickup = i === 0 && run.from === 0 && barLengths[0] < bar && count > 1 && run.to - run.from > 1;
      if (pickup) { length += bar - barLengths[0]; warn('The pickup became a full first bar that starts with rests.'); }
      else if (barLengths[i] !== bar && i < run.to - 1) uneven = true;
      starts.push(length);
      length += barLengths[i];
    }
    mark = flags[run.from].mark ?? mark;
    const base = (mark || `Part ${r + 1}`).slice(0, LIMITS.sectionName);
    // Two sections may really share a name. Only bars that are played again, or follow without a mark, are numbered.
    const again = !flags[run.from].mark || runs.slice(0, r).some((x) => x.from === run.from);
    const seen = again ? (names.get(base) ?? 0) + 1 : 1;
    names.set(base, Math.max(seen, names.get(base) ?? 0));

    const notes: Record<string, NoteEvent[]> = {};
    for (const src of kept) {
      // Notes waiting for the other end of their tie. A note without one must not touch it: another voice may hold the same pitch.
      const open = new Map<number, NoteEvent>();
      const list: NoteEvent[] = [];
      for (let i = run.from; i < run.to; i++) {
        const at = starts[i - run.from];
        for (const n of parts[src.part].raw.bars[i]?.notes ?? []) {
          if (n.staff !== src.staff) continue;
          const start = at + n.start, end = at + n.end;
          const held = n.tieIn ? open.get(n.pitch) : undefined;
          if (n.tieIn && !held && n.start === 0 && i === run.from && r > 0) split = true;
          if (held && Math.abs(held.start + held.dur - start) < 2) { held.dur = end - held.start; if (!n.tieOut) open.delete(n.pitch); }
          else { const note = { id: uid(), pitch: n.pitch, start, dur: Math.max(1, end - start), vel: n.vel }; list.push(note); if (n.tieOut) open.set(n.pitch, note); }
        }
      }
      if (list.length > LIMITS.notesPerPart) warn(`"${src.track.name}" has too many notes in one section. Some were left out.`);
      if (list.length) notes[src.track.id] = list;
    }

    // Chords follow each other without gaps, in half beats, from the start of the section.
    const chords: Chord[] = [];
    if (harmonyPart) {
      const events: RawHarmony[] = [];
      for (let i = run.from; i < run.to; i++) for (const h of harmonyPart.bars[i]?.harmony ?? []) {
        const at = Math.round((starts[i - run.from] + h.at) / (PPQ / 2)) * (PPQ / 2);
        if (Math.abs(at - starts[i - run.from] - h.at) > 1) rounded = true;
        if (at < length) { if (events.at(-1)?.at === at) events.pop(); events.push({ ...h, at }); }
      }
      while (events.length && !events[0].chord) events.shift();
      if (events.length && events[0].at > 0) { events[0] = { ...events[0], at: 0 }; late = true; }
      const stop = events.at(-1)?.chord ? length : events.at(-1)?.at ?? 0;
      const real = events.filter((e) => e.chord);
      if (events.slice(0, -1).some((e) => !e.chord)) holes = true;
      real.forEach((e, k) => {
        let beats = Math.round(((real[k + 1]?.at ?? stop) - e.at) / (PPQ / 2)) / 2;
        for (; beats > 0 && chords.length <= LIMITS.chordsPerSection; beats -= MAX_CHORD_BEATS) {
          const c: Chord = { id: uid(), root: e.chord!.root, quality: e.chord!.quality, beats: Math.min(MAX_CHORD_BEATS, beats) };
          if (e.chord!.bass !== undefined && e.chord!.bass !== c.root) c.bass = e.chord!.bass;
          chords.push(c);
        }
      });
      if (chords.length > LIMITS.chordsPerSection) warn(`"${base}" has more than ${LIMITS.chordsPerSection} chords. The rest were left out.`);
    }
    // When chords end inside a bar the section ends there too, so its bar count must not reach past them.
    const filled = chords.reduce((t, c) => t + c.beats * PPQ, 0) === length && length > bar;
    return { id: uid(), name: seen > 1 ? `${base.slice(0, LIMITS.sectionName - 3)} ${seen}` : base, ...(sameTs(ts, timeSig) ? {} : { timeSig: ts }), ...(sameKey(keys[run.from], songKey) ? {} : { key: keys[run.from] }), chords, repeat: run.repeat, bars: Math.max(1, filled ? Math.floor(length / bar) : Math.ceil(length / bar)), notes };
  });

  if (uneven) warn('Some bars are longer or shorter than the time signature. The notes keep their timing, but later barlines may move.');
  if (split) warn('Notes tied from one section into the next were split at the join.');
  if (late) warn('A section began before its first chord symbol, so that chord starts with the section.');
  if (holes) warn('Bars marked "no chord" keep the chord before them.');
  if (rounded) warn('Some chord changes were moved to the nearest half beat.');

  const odd = parts.flatMap((p) => p.raw.bars.flatMap((b) => b.tempi)).find((t) => t.bpm !== undefined && (t.bpm < BPM_MIN || t.bpm > BPM_MAX));
  if (odd) warn(`The tempo of ${Math.round(odd.bpm!)} is outside ${BPM_MIN} to ${BPM_MAX}, so the nearest one is used.`);
  // Marks may stand in any part. Each is placed where it is played, so a repeat brings its tempo again.
  const marked = Array.from({ length: count }, (_, i) => parts.map((p) => p.raw.bars[i]?.tempi ?? []).find((t) => t.length) ?? []);
  const tempo: TempoPoint[] = [], first = parts.map((p) => p.raw.tempo).find((t) => t !== undefined) ?? 120;
  let place = 0, going = bounded(first), gradual = false;
  sections.forEach((s, r) => {
    const run = runs[r], ts = times[run.from], pickup = run.from === 0 && run.to - run.from > 1 && barLengths[0] < barTicks(ts) ? barTicks(ts) - barLengths[0] : 0;
    for (let pass = 0; pass < s.repeat; pass++) {
      let at = place + pickup;
      for (let i = run.from; i < run.to; i++) {
        for (const m of marked[i]) {
          if (m.bpm === undefined) { gradual = ours; continue; }
          const bpm = bounded(m.bpm), tick = Math.round(at + m.at);
          if (bpm !== going) tempo.push({ id: uid(), tick, bpm, ...(gradual ? { glide: true } : {}) });
          going = bpm; gradual = false;
        }
        at += barLengths[i];
      }
      place += sectionTicks(s, timeSig);
    }
  });
  if (tempo[0]?.tick === 0) tempo.shift();
  if (tempo.length > DAW_LIMITS.tempo) warn(`The score has more than ${DAW_LIMITS.tempo} tempo changes. The rest was left out.`);
  const title = textOf(path(root, 'work', 'work-title')) || textOf(kid(root, 'movement-title')) || 'Imported score';
  const now = Date.now();
  const project = parseProject({
    id: uid(), name: title, ...songKey, timeSig, bpm: bounded(first),
    // A written score already has its own rhythm section, or wants none.
    playback: { drumsOn: false }, tracks: kept.map((s) => s.track), sections, createdAt: now, updatedAt: now,
  });
  if (!project) throw new Error('No music could be read from this file.');
  return { project: { ...project, tempo: tempo.slice(0, DAW_LIMITS.tempo) }, warnings: [...warnings] };
}

function instrumentFor(program: number | undefined, name: string): InstrumentId {
  if (/ukulele/i.test(name)) return 'ukulele';
  // Our own files name the exact sound.
  for (const id of TRACK_INSTRUMENT_IDS) if (name.startsWith(`${instrumentLabel(id)} `)) return id;
  // Many programs write 1 for every part, so that alone says nothing.
  if (program !== undefined && program !== 1) return instrumentForProgram(program - 1).id;
  if (/\bbass\b(?! (clarinet|drum|flute|trombone|voice))/i.test(name) && /guitar|electric|fretless|e-bass|\bbass\b\s*$/i.test(name)) return 'bass';
  if (/guitar/i.test(name)) return /jazz/i.test(name) ? 'guitar-jazz' : /electric|clean/i.test(name) ? 'guitar-clean' : 'guitar-nylon';
  return 'piano';
}

interface Flags { /** The metre or the key changes here, so a section must begin. */ change: boolean; mark?: string; forward: boolean; backward?: number; endingStart?: number[]; endingStop: boolean }

/** Follow the repeats, then describe what was played as runs of bars. A run played several times in a row is one repeated section. */
function playOrder(flags: Flags[], warn: (s: string) => void): { from: number; to: number; repeat: number }[] {
  const ending = new Map<number, { numbers: number[]; to: number }>();
  flags.forEach((f, i) => {
    if (!f.endingStart) return;
    let to = i;
    while (to < flags.length - 1 && !flags[to].endingStop && !flags[to + 1].endingStart) to++;
    ending.set(i, { numbers: f.endingStart, to });
  });
  if (ending.size) warn('Repeats with different endings were written out in full.');

  const order: number[] = [];
  let start = 0, pass = 1, last = -1;
  for (let i = 0; i < flags.length;) {
    if (order.length > MAX_PLAYED_BARS) { warn('The repeats in this score are too long to follow. The rest was left out.'); break; }
    if (flags[i].forward && i !== start) { start = i; pass = 1; }
    const end = ending.get(i);
    if (end) {
      if (!end.numbers.includes(pass)) { i = end.to + 1; if (!ending.has(i)) { start = i; pass = 1; } continue; }
      last = end.to;
    }
    order.push(i);
    const times = flags[i].backward;
    if (times !== undefined) {
      // Endings of this repeat stand side by side, from the first one after its start.
      const inBlock: number[] = [];
      let e = start;
      while (e <= i && !ending.has(e)) e++;
      for (let x = ending.get(e); x; x = ending.get(e)) { inBlock.push(...x.numbers); e = x.to + 1; }
      if (pass < Math.min(LIMITS.repeat, Math.max(times, ...inBlock))) { pass++; i = start; continue; }
      start = i + 1; pass = 1;
    } else if (i === last && !ending.has(i + 1)) { start = i + 1; pass = 1; }
    i++;
  }

  const cut = flags.map((f, i) => f.change || !!f.mark || f.forward || (i > 0 && flags[i - 1].backward !== undefined && !f.endingStart));
  const runs: { from: number; to: number; repeat: number }[] = [];
  order.forEach((i, k) => {
    const r = runs.at(-1);
    if (r && k > 0 && order[k - 1] === i - 1 && r.to === i && !cut[i] && i - r.from < LIMITS.bars) r.to = i + 1;
    else runs.push({ from: i, to: i + 1, repeat: 1 });
  });
  const merged: typeof runs = [];
  for (const r of runs) {
    const prev = merged.at(-1);
    if (prev && prev.from === r.from && prev.to === r.to && prev.repeat < LIMITS.repeat) prev.repeat++;
    else merged.push(r);
  }
  return merged;
}

function readPart(part: Element, warn: (s: string) => void): RawPart {
  const out: RawPart = { bars: [], staves: 1, clefs: new Map() };
  let divisions = 1;
  let time: TimeSignature = COMMON_TIME, keyNow: SongKey | undefined;
  let chromatic = 0;
  const unpitched = { seen: false };

  for (const measure of kids(part, 'measure')) {
    const bar: RawBar = { notes: [], harmony: [], ticks: 0, time, key: keyNow, tempi: [] };
    let at = 0, end = 0, chordStart = 0;
    const ticks = (d: number) => (d * PPQ) / divisions;
    const go = (to: number) => { at = Math.max(0, to); end = Math.max(end, at); };

    for (const el of measure.children) {
      switch (el.tagName) {
        case 'attributes': {
          divisions = Math.max(1e-6, numOf(kid(el, 'divisions')) ?? divisions);
          const tr = kid(el, 'transpose');
          if (tr) chromatic = Math.round((numOf(kid(tr, 'chromatic')) ?? 0) + 12 * (numOf(kid(tr, 'octave-change')) ?? 0));
          const fifths = numOf(path(el, 'key', 'fifths'));
          if (fifths !== undefined) {
            const name = textOf(path(el, 'key', 'mode')).toLowerCase();
            const mode: ModeId = name === 'aeolian' ? 'minor' : name in MODES ? (name as ModeId) : 'major';
            if (name && name !== 'none' && name !== 'ionian' && name !== 'aeolian' && !(name in MODES)) warn(`The mode "${name.slice(0, 20)}" is not available, so the key is read as major.`);
            // Transposing instruments are written in their own key; songs are kept at concert pitch.
            const key = { tonic: (tonicOf(Math.max(-7, Math.min(7, Math.round(fifths))), mode) + chromatic % 12 + 12) % 12, mode };
            out.key ??= key;
            if (at > 0 && keyNow && !sameKey(key, keyNow)) warn('A key that changes inside a bar starts with the bar.');
            bar.key = keyNow = key;
          }
          const t = kid(el, 'time');
          if (t && !kid(t, 'senza-misura')) {
            const read = readTime(t);
            if ('num' in read) time = read;
            else warn(`The time signature ${read.text} is not available, so ${time.num}/${time.den} is used.`);
            out.time ??= time;
            bar.time = time;
          }
          for (const c of kids(el, 'clef')) {
            const staff = number(c.getAttribute('number')) ?? 1;
            if (!out.clefs.has(staff)) out.clefs.set(staff, textOf(kid(c, 'sign')) === 'F' ? 'bass' : 'treble');
          }
          break;
        }
        case 'backup': go(at - ticks(numOf(kid(el, 'duration')) ?? 0)); break;
        case 'forward': go(at + ticks(numOf(kid(el, 'duration')) ?? 0)); break;
        case 'note': {
          if (kid(el, 'grace')) { warn('Grace notes were left out.'); break; }
          if (kid(el, 'cue')) warn('Cue notes were read as ordinary notes.');
          const dur = ticks(numOf(kid(el, 'duration')) ?? 0);
          const start = kid(el, 'chord') ? chordStart : at;
          if (!kid(el, 'chord')) { chordStart = at; go(at + dur); }
          if (kid(el, 'unpitched')) { unpitched.seen = true; break; }
          const p = kid(el, 'pitch');
          if (!p || dur <= 0) break;
          const pitch = Math.round((PITCH[textOf(kid(p, 'step'))] ?? 0) + (numOf(kid(p, 'alter')) ?? 0) + 12 * ((numOf(kid(p, 'octave')) ?? 4) + 1)) + chromatic;
          if (pitch < 0 || pitch > 127) { warn('Notes outside the playable range were left out.'); break; }
          const ties = [...kids(el, 'tie'), ...kids(kid(el, 'notations') ?? el, 'tied')].map((t) => t.getAttribute('type'));
          const loud = number(el.getAttribute('dynamics'));
          const s = Math.round(start);
          bar.notes.push({
            start: s, end: Math.max(s + 1, Math.round(start + dur)), pitch, staff: Math.round(numOf(kid(el, 'staff')) ?? 1),
            vel: Math.max(1, Math.min(127, Math.round(((loud ?? 100) / 100) * 90))), tieIn: ties.includes('stop'), tieOut: ties.includes('start'),
          });
          break;
        }
        case 'harmony': {
          const offset = ticks(numOf(kid(el, 'offset')) ?? 0);
          bar.harmony.push({ at: Math.max(0, at + offset), chord: readHarmony(el, chromatic, warn) });
          break;
        }
        case 'direction':
        case 'sound': readDirection(el, bar, out, warn, at + ticks(numOf(kid(el, 'offset')) ?? 0)); break;
        case 'barline': {
          const rep = kid(el, 'repeat');
          if (rep?.getAttribute('direction') === 'forward') bar.forward = true;
          if (rep?.getAttribute('direction') === 'backward') bar.backward = Math.max(2, Math.min(99, Math.round(number(rep.getAttribute('times')) ?? 2)));
          const e = kid(el, 'ending');
          if (e?.getAttribute('type') === 'start') bar.endingStart = (e.getAttribute('number') ?? '1').split(/[ ,]+/).flatMap((x) => { const n = parseInt(x, 10); return n > 0 && n < 100 ? [n] : []; });
          else if (e) bar.endingStop = true;
          break;
        }
      }
    }
    // Several voices can leave rounding dust behind; a bar is always a whole number of ticks.
    bar.ticks = Math.round(end);
    bar.harmony.sort((a, b) => a.at - b.at);
    out.bars.push(bar);
  }
  if (unpitched.seen) warn('Unpitched percussion was left out. The drum editor holds drum patterns.');
  return out;
}

/** A metre, also one written as a sum: 3+2+2/8, or 2/4 + 3/8, which is counted in its smallest unit. */
function readTime(t: Element): TimeSignature | { text: string } {
  const types = kids(t, 'beat-type').map((x) => numOf(x) ?? 0), counts = kids(t, 'beats').map((x) => textOf(x).split('+').map((n) => Number(n) || 0));
  const den = Math.max(0, ...types), text = counts.map((c, i) => `${c.join('+')}/${types[i] || '?'}`).join(' + ');
  if ((den !== 2 && den !== 4 && den !== 8 && den !== 16) || types.some((d) => !d || den % d)) return { text };
  const single = counts.length === 1 && counts[0].length === 1;
  // A larger unit is a beat of its own; a lone number of small ones is felt as usual.
  const units = counts.flatMap((c, i) => { const by = den / types[i]; return c.flatMap((n) => (by > 1 ? Array<number>(Math.max(0, Math.min(n, 16))).fill(by) : c.length > 1 || n < 5 ? [n] : [...usualGroups(n)])); });
  const num = single ? counts[0][0] : units.reduce((a, b) => a + b, 0);
  if (num < 1 || num > 16 || !Number.isInteger(num)) return { text };
  return single || den < 8 || units.some((n) => n < 1 || !Number.isInteger(n)) ? { num, den } : { num, den, groups: units };
}

function readDirection(el: Element, bar: RawBar, out: RawPart, warn: (s: string) => void, at: number) {
  const sound = el.tagName === 'sound' ? el : kid(el, 'sound');
  const tempo = (bpm: number | undefined) => {
    if (bpm === undefined || bpm <= 0) return;
    out.tempo ??= bpm;
    bar.tempi.push({ at: Math.max(0, at), bpm });
  };
  const bySound = number(sound?.getAttribute('tempo'));
  tempo(bySound);
  if (sound && ['dacapo', 'dalsegno', 'tocoda', 'coda', 'fine'].some((a) => sound.hasAttribute(a))) warn('Jumps such as D.C., D.S. and Coda were not followed. The score plays straight through.');
  for (const type of kids(el, 'direction-type')) {
    const r = textOf(kid(type, 'rehearsal'));
    if (r && !bar.mark) bar.mark = r;
    if (/^(accel|rit)\.$/.test(textOf(kid(type, 'words')))) bar.tempi.push({ at: Math.max(0, at) });
    const m = kid(type, 'metronome');
    if (m && bySound === undefined) {
      const unit = UNIT_TICKS[textOf(kid(m, 'beat-unit'))];
      const dots = kids(m, 'beat-unit-dot').length;
      const per = number(/\d+(\.\d+)?/.exec(textOf(kid(m, 'per-minute')))?.[0]);
      if (unit && per !== undefined) tempo((per * unit * (2 - 1 / 2 ** dots)) / PPQ);
    }
  }
}

function readHarmony(el: Element, chromatic: number, warn: (s: string) => void): RawHarmony['chord'] {
  const pc = (e: Element | undefined, tag: string) => {
    const step = PITCH[textOf(kid(e, `${tag}-step`))];
    return step === undefined ? undefined : (((step + Math.round(numOf(kid(e, `${tag}-alter`)) ?? 0) + chromatic) % 12) + 12) % 12;
  };
  const kind = textOf(kid(el, 'kind')) || 'major';
  if (kind === 'none') return null;
  const root = pc(kid(el, 'root'), 'root');
  if (root === undefined) { warn('Chord symbols without a root, such as Roman numerals, were left out.'); return null; }
  const degrees = kids(el, 'degree').map((d): Degree => [numOf(kid(d, 'degree-value')) ?? 0, Math.sign(numOf(kid(d, 'degree-alter')) ?? 0), textOf(kid(d, 'degree-type')) as Degree[2]]);
  let quality = BY_KIND.get(signature(kind, degrees)) ?? BY_KIND.get(signature(kind, degrees.map(([v, a, t]) => [v, a, t === 'alter' ? 'add' : t])));
  if (quality === undefined && kind === 'half-diminished') quality = 'm7b5';
  if (quality === undefined && kind === 'minor-seventh' && degrees.length === 1 && degrees[0][0] === 5 && degrees[0][1] < 0) quality = 'm7b5';
  if (quality === undefined) {
    quality = BY_KIND.get(kind) ?? NEAREST_KIND[kind] ?? '';
    warn('Some chord types are not available, so the closest ones are used.');
  }
  const bass = pc(kid(el, 'bass'), 'bass');
  return { root, quality, ...(bass === undefined ? {} : { bass }) };
}
