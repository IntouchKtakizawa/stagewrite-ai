// Turns a MIDI file into a song. Whatever StageWrite cannot hold is named in `warnings`.
import { BPM_MAX, BPM_MIN, clampBpm, uid, type ModeId } from '../music/theory';
import { MIN_NOTE_TICKS, sortNotes, type NoteEvent } from '../music/notes';
import { barsUntil, metreAt, metresFrom, snapToGrid, tickOfBar, type Metres } from '../music/metre';
import { barTicks, COMMON_TIME, PPQ, sameTs, STEP_TICKS, stepsPerBar, tsLabel, type TimeSignature } from '../music/timing';
import { newProject, withPlayers, newTrack } from '../state/project';
import type { TempoPoint } from '../music/tempo';
import { DAW_LIMITS, type Marker } from '../state/daw';
import { sameKey } from '../state/keys';
import { CONTROL, LIMITS, MAX_SONG_TICKS, type ControlPoint, type Project, type Section, type SongKey } from '../state/schema';
import { BEND_MAX, BEND_RANGE, movesIn, thinned } from './controls';
import { DRUM_VOICES, instrumentForProgram, instrumentLabel, type DrumPattern, type DrumVoice, type InstrumentId } from './presets';
import { parseMidi, type MidiFile, type MidiNote, type MidiPart } from './midiParse';

export interface ImportedSong { project: Project; warnings: string[] }

const GM_NAMES = 'Acoustic grand piano|Bright piano|Electric grand|Honky-tonk piano|Electric piano 1|Electric piano 2|Harpsichord|Clavinet|Celesta|Glockenspiel|Music box|Vibraphone|Marimba|Xylophone|Tubular bells|Dulcimer|Drawbar organ|Percussive organ|Rock organ|Church organ|Reed organ|Accordion|Harmonica|Bandoneon|Nylon guitar|Steel guitar|Jazz guitar|Clean guitar|Muted guitar|Overdriven guitar|Distortion guitar|Guitar harmonics|Acoustic bass|Fingered bass|Picked bass|Fretless bass|Slap bass 1|Slap bass 2|Synth bass 1|Synth bass 2|Violin|Viola|Cello|Double bass|Tremolo strings|Pizzicato strings|Harp|Timpani|String ensemble 1|String ensemble 2|Synth strings 1|Synth strings 2|Choir aahs|Voice oohs|Synth voice|Orchestra hit|Trumpet|Trombone|Tuba|Muted trumpet|French horn|Brass section|Synth brass 1|Synth brass 2|Soprano sax|Alto sax|Tenor sax|Baritone sax|Oboe|English horn|Bassoon|Clarinet|Piccolo|Flute|Recorder|Pan flute|Bottle|Shakuhachi|Whistle|Ocarina|Square lead|Saw lead|Calliope lead|Chiff lead|Charang|Voice lead|Fifths lead|Bass and lead|New age pad|Warm pad|Polysynth|Choir pad|Bowed pad|Metallic pad|Halo pad|Sweep pad|Rain|Soundtrack|Crystal|Atmosphere|Brightness|Goblins|Echoes|Sci-fi|Sitar|Banjo|Shamisen|Koto|Kalimba|Bagpipe|Fiddle|Shanai|Tinkle bell|Agogo|Steel drums|Woodblock|Taiko|Melodic tom|Synth drum|Reverse cymbal|Fret noise|Breath noise|Seashore|Bird tweet|Telephone|Helicopter|Applause|Gunshot'.split('|');

const NAME_HINTS: [RegExp, InstrumentId][] = [
  [/ukulele|\buke\b/i, 'ukulele'], [/synth ?bass/i, 'synthbass'], [/\bbass\b/i, 'bass'], [/rhodes|wurli|e\.? ?piano|electric piano/i, 'epiano'], [/piano|\bkeys\b/i, 'piano'],
  [/organ/i, 'organ'], [/string|violin|viola|cello/i, 'strings'], [/\bpad\b|choir/i, 'pad'], [/vibes|vibraphone|marimba|bell/i, 'vibraphone'], [/nylon|acoustic guitar/i, 'guitar-nylon'],
  [/dist/i, 'guitar-distortion'], [/guitar|\bgtr\b/i, 'guitar-clean'], [/lead|synth/i, 'lead'],
];

const DRUM_KEYS: Partial<Record<number, DrumVoice | 'crash'>> = {
  35: 'kick', 36: 'kick', 37: 'snare', 38: 'snare', 39: 'snare', 40: 'snare', 42: 'hat', 44: 'hat', 46: 'open',
  41: 'tom', 43: 'tom', 45: 'tom', 47: 'tom', 48: 'tom', 50: 'tom', 51: 'ride', 53: 'ride', 59: 'ride', 49: 'crash', 52: 'crash', 55: 'crash', 57: 'crash',
};

const list = (names: string[], max = 4) => (names.length <= max ? names.join(', ') : `${names.slice(0, max).join(', ')} and ${names.length - max} more`);
const count = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

// ---------- key ----------

const MAJOR_PROFILE = [6.35, 2.23, 3.48, 2.33, 4.38, 4.09, 2.52, 5.19, 2.39, 3.66, 2.29, 2.88];
const MINOR_PROFILE = [6.33, 2.68, 3.52, 5.38, 2.6, 3.53, 2.54, 4.75, 3.98, 2.69, 3.34, 3.17];

/**
 * The key that best explains how long each pitch class sounds (Krumhansl and Schmuckler's method).
 * Null when there are no notes to go by.
 */
export function detectKeyFromNotes(notes: Iterable<Pick<NoteEvent, 'pitch' | 'dur'>>): { tonic: number; mode: ModeId } | null {
  const weight = new Array<number>(12).fill(0);
  let any = false;
  // Very long notes say no more about the key than a bar of the same note does.
  for (const n of notes) { weight[n.pitch % 12] += Math.min(n.dur, PPQ * 4); any = true; }
  if (!any) return null;
  const corr = (profile: number[], tonic: number) => {
    const mw = weight.reduce((a, b) => a + b) / 12, mp = profile.reduce((a, b) => a + b) / 12;
    let top = 0, dw = 0, dp = 0;
    for (let i = 0; i < 12; i++) { const w = weight[(i + tonic) % 12] - mw, p = profile[i] - mp; top += w * p; dw += w * w; dp += p * p; }
    return dw ? top / Math.sqrt(dw * dp) : 0;
  };
  let best = { tonic: 0, mode: 'major' as ModeId, score: -Infinity };
  for (let tonic = 0; tonic < 12; tonic++) for (const [mode, profile] of [['major', MAJOR_PROFILE], ['minor', MINOR_PROFILE]] as const) {
    const score = corr(profile, tonic);
    if (score > best.score + 1e-9) best = { tonic, mode, score };
  }
  return { tonic: best.tonic, mode: best.mode };
}

// ---------- drums ----------

/** The one bar these drums repeat, or a reason why there is none. `bars` is the length of the song. */
export function drumBar(notes: readonly MidiNote[], ts: TimeSignature, bars: number, tickScale = 1): { pattern: DrumPattern; different: number; other: number } | string {
  const steps = stepsPerBar(ts);
  const rows: Set<string>[] = Array.from({ length: bars }, () => new Set());
  /** Bars that open with a crash, which players hit instead of the hi-hat or ride. */
  const crashed = new Set<number>();
  let offGrid = 0, other = 0;
  for (const n of notes) {
    const voice = DRUM_KEYS[n.pitch];
    if (!voice) { other++; continue; }
    const tick = n.tick * tickScale;
    const step = Math.round(tick / STEP_TICKS);
    if (Math.abs(tick - step * STEP_TICKS) > STEP_TICKS / 5) offGrid++;
    // The band adds its own crash at the start of each section.
    if (voice !== 'crash') rows[Math.floor(step / steps)]?.add(`${voice}:${step % steps}`);
    else if (step % steps === 0) crashed.add(step / steps);
  }
  if (offGrid > notes.length * 0.05) return 'they do not sit on a sixteenth-note grid';
  const bar = rows.map((r) => [...r].sort().join());
  const tally = new Map<string, number>();
  for (const b of bar) if (b) tally.set(b, (tally.get(b) ?? 0) + 1);
  const main = [...tally].sort((a, b) => b[1] - a[1])[0]?.[0] ?? '';
  const underCrash = main.split(',').filter((h) => h !== 'hat:0' && h !== 'ride:0').join();
  const times = bar.filter((b, i) => b === main || (crashed.has(i) && b === underCrash)).length;
  if (!main || times < bars * 0.6) return 'they do not repeat the same bar';
  const hits = new Set(main.split(','));
  const pattern = Object.fromEntries(DRUM_VOICES.map((v) => [v, Array.from({ length: steps }, (_, i) => hits.has(`${v}:${i}`))])) as DrumPattern;
  return { pattern, different: bars - times, other };
}

// ---------- the song ----------

/** The time signatures of the file in order, one at most for each place. A file that starts without one is in 4/4. */
function signatures(file: MidiFile): MidiFile['timeSigs'] {
  const sigs = file.timeSigs.filter((s, i, a) => a[i + 1]?.tick !== s.tick);
  if (!sigs.length || sigs[0].tick > 0) sigs.unshift({ tick: 0, num: 4, den: 4 });
  return sigs;
}
const isKnown = (s: { num: number; den: number }) => s.num <= 16 && [2, 4, 8, 16].includes(s.den);

/**
 * Where the metre changes, when every change falls on a bar line and is to a metre a section can have. Null when the
 * file stays in one metre or cannot be divided that way. `pad` is the rest that makes a full bar of a pickup.
 */
function changesOf(file: MidiFile, scale: number): { parts: { start: number; ts: TimeSignature }[]; pad: number } | null {
  const parts: { start: number; ts: TimeSignature }[] = [];
  for (const s of signatures(file)) {
    if (s.tick >= file.end && parts.length) break;
    if (!isKnown(s)) return null;
    const ts = { num: s.num, den: s.den as TimeSignature['den'] }, last = parts[parts.length - 1];
    if (!last || !sameTs(last.ts, ts)) parts.push({ start: Math.round(s.tick * scale), ts });
  }
  let pad = 0;
  // Programs write a pickup as one short bar with a time signature of its own.
  if (parts.length > 1 && parts[1].start <= barTicks(parts[1].ts) / 2) {
    const [, { start, ts }] = parts;
    pad = barTicks(ts) - start;
    parts.shift();
    parts.forEach((x, i) => { x.start = i ? x.start + pad : 0; });
  }
  if (parts.length < 2 || parts.length > LIMITS.sections) return null;
  for (let i = 1; i < parts.length; i++) {
    const { start, ts } = parts[i - 1], bar = barTicks(ts), line = start + Math.round((parts[i].start - start) / bar) * bar;
    if (line === start || Math.abs(line - parts[i].start) > 2) return null;
    parts[i].start = line;
  }
  return { parts, pad };
}

/** The metre that lasts longest, and where it first applies. */
function mainMetre(file: MidiFile): { ts: TimeSignature; at: number; changes: number; odd: string | null } {
  const sigs = signatures(file);
  const spans = new Map<string, { num: number; den: number; at: number; length: number }>();
  sigs.forEach((s, i) => {
    const key = `${s.num}/${s.den}`;
    const length = Math.max(0, (sigs[i + 1]?.tick ?? Math.max(file.end, s.tick + 1)) - s.tick);
    const span = spans.get(key);
    if (span) span.length += length; else spans.set(key, { num: s.num, den: s.den, at: s.tick, length });
  });
  const main = [...spans.values()].sort((a, b) => b.length - a.length)[0];
  const known = isKnown(main);
  return {
    ts: known ? { num: main.num, den: main.den as TimeSignature['den'] } : COMMON_TIME,
    at: known ? main.at : 0, changes: spans.size - 1, odd: known ? null : `${main.num}/${main.den}`,
  };
}

const atOrBefore = <T extends { tick: number }>(items: T[], tick: number): T | undefined => items.findLast((x) => x.tick <= tick) ?? items[0];

export function importMidi(bytes: Uint8Array, fileName = 'Imported song'): ImportedSong {
  const file = parseMidi(bytes);
  if (!file.parts.length) throw new Error('This MIDI file has no notes in it.');
  const warnings: string[] = [];
  const scale = PPQ / file.ppq;

  // --- tempo and metre
  const tempo = file.tempos.filter((t) => t.tick === 0).at(-1)?.bpm ?? file.tempos[0]?.bpm ?? 120;
  const bpm = clampBpm(tempo);
  if (file.smpte) warnings.push('This file counts in seconds, not beats, so notes may not line up with the bars.');
  if (tempo < BPM_MIN - 0.5 || tempo > BPM_MAX + 0.5) warnings.push(`The file's tempo is ${Math.round(tempo)} BPM. StageWrite goes from ${BPM_MIN} to ${BPM_MAX}, so it is set to ${bpm}.`);
  else if (Math.abs(tempo - bpm) > 0.05) warnings.push(`The tempo is rounded from ${tempo.toFixed(1)} to ${bpm} BPM.`);
  const metre = mainMetre(file), changes = changesOf(file, scale);
  const { ts } = metre;
  const bar = barTicks(ts);
  if (metre.odd) warnings.push(`StageWrite has no ${metre.odd} metre, so the bars are drawn in 4/4. The notes keep their timing.`);
  if (metre.changes > 0 && !changes) warnings.push(`The time signature changes during the file. The song uses ${tsLabel(ts)} throughout: the notes keep their timing, but some bar lines will be in other places.`);
  // Music before the main metre begins (a pickup) would push every bar line out of place. Pad it to a full bar.
  const lead = Math.round(metre.at * scale) % bar;
  const pad = changes ? changes.pad : lead ? bar - lead : 0;
  if (pad) warnings.push('A short rest was added at the start so that the bar lines fall in the right places.');
  const at = (tick: number) => Math.round(tick * scale) + pad;

  const changing: TempoPoint[] = [];
  let going = bpm;
  for (const t of file.tempos) {
    const next = Math.min(BPM_MAX, Math.max(BPM_MIN, Math.round(t.bpm * 100) / 100)), tick = at(t.tick);
    // The opening tempo is that of the song, which is a whole number.
    if (t.tick === 0 || Math.abs(next - going) < 0.05) continue;
    if (changing.at(-1)?.tick === tick) changing.pop();
    changing.push({ id: uid(), tick, bpm: next });
    going = next;
  }
  if (changing.length > DAW_LIMITS.tempo) { warnings.push(`The tempo changes more than ${DAW_LIMITS.tempo} times during the file, which is more than a song can hold. It uses the first tempo, ${bpm} BPM, throughout.`); changing.length = 0; }

  // --- tracks
  const melodic = file.parts.filter((p) => p.channel !== 9);
  const drums = file.parts.filter((p) => p.channel === 9);
  let kept = melodic;
  if (melodic.length > LIMITS.tracks) {
    // Keep the ones with the most notes, in their old order.
    const busiest = new Set([...melodic].sort((a, b) => b.notes.length - a.notes.length).slice(0, LIMITS.tracks));
    kept = melodic.filter((p) => busiest.has(p));
    const lost = melodic.filter((p) => !busiest.has(p));
    warnings.push(`A song can hold ${LIMITS.tracks} tracks. Left out: ${list(lost.map((p, i) => p.name || `Track ${i + 1}`))} (${count(lost.reduce((n, p) => n + p.notes.length, 0), 'note')}).`);
  }
  const standIns = new Map<string, string>();
  let programChanges = 0, otherControls = false;
  const perTrack = new Map<number, number>();
  for (const p of kept) perTrack.set(p.track, (perTrack.get(p.track) ?? 0) + 1);
  const parts = kept.map((p, i) => {
    const setup = file.setup.filter((x) => x.channel === p.channel);
    const programs = p.programs.length ? p.programs : setup.flatMap((x) => x.programs);
    const controls = p.controls.length ? p.controls : setup.flatMap((x) => x.controls);
    const first = p.notes[0].tick;
    const program = atOrBefore(programs, first)?.program;
    if (new Set(programs.filter((x) => x.tick >= first).map((x) => x.program).concat(program ?? [])).size > 1) programChanges++;
    otherControls ||= p.controls.some((c) => c.tick > first && (c.controller === 7 || c.controller === 10));
    const bend = bendRange(controls);
    let instrument: InstrumentId;
    if (program === undefined) instrument = NAME_HINTS.find(([re]) => re.test(p.name))?.[1] ?? 'piano';
    else {
      const found = instrumentForProgram(program);
      instrument = found.id;
      if (!found.exact) standIns.set(GM_NAMES[program], instrumentLabel(found.id));
    }
    const fallback = program === undefined ? `Track ${i + 1}` : GM_NAMES[program];
    // One track that plays on several channels becomes several tracks; tell them apart by their sound.
    const name = !p.name ? fallback : (perTrack.get(p.track) ?? 0) > 1 ? `${p.name} (${fallback})` : p.name;
    const volume = atOrBefore(controls.filter((c) => c.controller === 7), first)?.value;
    const pan = atOrBefore(controls.filter((c) => c.controller === 10), first)?.value;
    const notes = p.notes.map((n): NoteEvent => {
      const start = at(n.tick);
      return { id: uid(), pitch: n.pitch, start, dur: Math.max(MIN_NOTE_TICKS, at(n.tick + n.dur) - start), vel: n.vel };
    });
    const mean = notes.reduce((a, n) => a + n.pitch, 0) / notes.length;
    return {
      track: {
        ...newTrack(instrument, name.slice(0, LIMITS.trackName)),
        volume: volume ? Math.round((volume / 127) * 100) / 100 : 0.8,
        pan: pan === undefined ? 0 : Math.round(Math.max(-1, (pan - 64) / 63) * 100) / 100,
        clef: mean < 57 ? 'bass' as const : 'treble' as const,
        ...(bend === BEND_RANGE ? {} : { bend }),
      },
      notes, moves: movesOf(controls, p, at),
    };
  });

  // --- length and sections
  let end = Math.max(1, at(file.end));
  for (const p of parts) for (const n of p.notes) end = Math.max(end, n.start + n.dur);
  for (const p of drums) for (const n of p.notes) end = Math.max(end, at(n.tick) + 1);
  const metres = metresFrom(changes?.parts ?? [{ start: 0, ts }], ts);
  // A last note let go a little late does not need another bar.
  const bars = Math.max(1, barsUntil(metres, end - STEP_TICKS / 2)), total = tickOfBar(metres, bars);
  if (total > MAX_SONG_TICKS) throw new Error('This MIDI file is too long to import.');
  const divided = divideHeld(parts, metres);
  if (divided) warnings.push(`${count(divided, 'note')} held across a change of metre ${divided === 1 ? 'was' : 'were'} divided there.`);
  // Many programs write C major without asking, so a lone signature that says nothing is not believed.
  const signed = file.keySigs.filter((k) => Math.abs(k.sharps) <= 7).map((k) => ({ tick: k.tick, key: { tonic: ((k.sharps * 7 + (k.minor ? 9 : 0)) % 12 + 12) % 12, mode: (k.minor ? 'minor' : 'major') as ModeId } }))
    .filter((k, i, all) => !i || !sameKey(k.key, all[i - 1].key));
  const { sections, markers, unusedKeys } = splitSections(file, parts, metres, ts, total, at, signed);
  if (unusedKeys) warnings.push(`${count(unusedKeys, 'change')} of key could not start a section, because a note is held across it or it is not on a bar line. The next section takes the new key.`);
  const crowded = sections.some((s) => Object.values(s.notes).some((n) => n.length > LIMITS.notesPerPart));
  if (crowded) {
    let lost = 0;
    for (const s of sections) for (const [id, notes] of Object.entries(s.notes)) if (notes.length > LIMITS.notesPerPart) { lost += notes.length - LIMITS.notesPerPart; s.notes[id] = notes.slice(0, LIMITS.notesPerPart); }
    warnings.push(`One part can hold ${LIMITS.notesPerPart.toLocaleString('en-GB')} notes in a section. ${count(lost, 'note')} at the end did not fit.`);
  }

  let still = 0;
  for (const s of sections) for (const [id, points] of Object.entries(s.controls ?? {})) if (points.length > LIMITS.controls) { still++; s.controls![id] = points.slice(0, LIMITS.controls); }
  if (still) warnings.push(`One part can hold ${LIMITS.controls.toLocaleString('en-GB')} movements of pedals and wheels in a section. The rest did not fit in ${count(still, 'part')}.`);

  // --- drums
  let pattern: DrumPattern | null = null;
  if (drums.length) {
    const hits = drums.flatMap((p) => p.notes.map((n) => ({ ...n, tick: at(n.tick) })));
    // Only the parts in the main metre can show which bar repeats. They are put end to end.
    let inMetre = 0;
    const mine = metres.flatMap((m, i) => {
      if (!sameTs(m.ts, ts)) return [];
      const until = metres[i + 1]?.tick ?? Infinity, by = inMetre * bar - m.tick;
      inMetre += (metres[i + 1]?.bar ?? bars) - m.bar;
      return hits.filter((h) => h.tick >= m.tick && h.tick < until).map((h) => ({ ...h, tick: h.tick + by }));
    });
    const found = drumBar(mine, ts, inMetre);
    if (typeof found === 'string') warnings.push(`The drums were not imported (${count(hits.length, 'hit')}): ${found}, and StageWrite drums are one repeating bar.`);
    else {
      pattern = found.pattern;
      warnings.push(`The drums became one repeating bar${found.different ? `; ${count(found.different, 'bar')} with fills or changes follow it too` : ''}. StageWrite adds its own crash and fill to each section.`);
      if (mine.length < hits.length) warnings.push(`Where the metre is not ${tsLabel(ts)}, as much of that bar is played as fits.`);
      if (found.other) warnings.push(`${count(found.other, 'percussion hit')} had no matching drum and were left out.`);
    }
  }

  // --- everything else that has no home here
  if (standIns.size) warnings.push(`Closest sounds used: ${list([...standIns].map(([from, to]) => `${from} plays as ${to}`))}.`);
  if (programChanges) warnings.push(`${count(programChanges, 'track')} changed instrument part way through. The first instrument is used for the whole track.`);
  if (otherControls) warnings.push('Volume and pan changes during the song are not imported.');
  if (file.unclosed) warnings.push(`${count(file.unclosed, 'note')} had no end in the file and were held to the end of the track.`);
  if (file.missingTracks) warnings.push(`The file promises ${count(file.missingTracks, 'more track')} than it holds. It may be incomplete.`);
  if (!parts.length && !pattern) throw new Error('This MIDI file only holds drums that are not one repeating bar, so there is nothing StageWrite can import.');
  if (parts.length) warnings.push('Chords are not worked out from the notes. The band stays quiet until you add chords and unmute it.');

  const allNotes = parts.flatMap((p) => p.notes);
  const heard = detectKeyFromNotes(allNotes);
  const key = signed.length > 1 || (signed[0] && !sameKey(signed[0].key, { tonic: 0, mode: 'major' })) ? signed[0].key
    : heard ?? { tonic: 0, mode: 'major' as ModeId };

  const base = withPlayers(newProject());
  const title = file.titles[0] || (file.format === 0 ? file.parts[0].name : '') || fileName.replace(/\.[^.]+$/, '').trim() || 'Imported song';
  const { playback } = base;
  return {
    warnings,
    project: {
      // Only what the file holds: its beat goes to the drums, and there are no chords or bass that it did not bring.
      ...base, band: pattern ? ['drums'] : [], name: title.slice(0, LIMITS.name), bpm, tempo: changing, markers, timeSig: ts, tonic: key.tonic, mode: key.mode, mood: key.mode === 'minor' ? 'sad' : 'happy',
      tracks: parts.map((p) => p.track), sections, activeSection: 0, notes: lyricText(file).slice(0, LIMITS.notes),
      playback: {
        ...playback, swing: 0, drumsOn: !!pattern, drumPreset: pattern ? 'custom' : playback.drumPreset,
        drums: pattern ?? Object.fromEntries(DRUM_VOICES.map((v) => [v, new Array<boolean>(stepsPerBar(ts)).fill(false)])) as DrumPattern,
        mute: { chords: true, bass: true, drums: false },
      },
    },
  };
}

/** Semitones that the pitch wheel goes, where the file says so. */
function bendRange(controls: MidiPart['controls']): number {
  let high = 127, low = 127;
  for (const c of controls) {
    if (c.controller === 101) high = c.value;
    else if (c.controller === 100) low = c.value;
    else if (c.controller === 6 && !high && !low && c.value) return Math.min(BEND_MAX, c.value);
  }
  return BEND_RANGE;
}

/** Pedals and wheels of a part, in song ticks. */
function movesOf(controls: MidiPart['controls'], p: MidiPart, at: (tick: number) => number): ControlPoint[] {
  const kept = [CONTROL.sustain, CONTROL.modulation, CONTROL.expression].map((n) => controls.filter((c) => c.controller === n).map((c): ControlPoint => ({ tick: at(c.tick), control: n, value: c.value / 127 })));
  const bends = p.bends.map((b): ControlPoint => ({ tick: at(b.tick), control: CONTROL.bend, value: b.value / 16384 })), pressure = p.pressure.map((b): ControlPoint => ({ tick: at(b.tick), control: CONTROL.pressure, value: b.value / 127 }));
  return [...kept, bends, pressure].flatMap(thinned).sort((a, b) => a.tick - b.tick);
}

/** A new metre begins a new section, and a note cannot reach into it: what is held is played again there. Returns how many were divided. */
function divideHeld(parts: { notes: NoteEvent[] }[], metres: Metres): number {
  let divided = 0;
  for (const { tick } of metres.slice(1)) for (const p of parts) {
    const rest: NoteEvent[] = [];
    for (const n of p.notes) {
      const over = n.start + n.dur - tick;
      if (n.start >= tick || over <= 0) continue;
      n.dur = tick - n.start;
      // A note let go a little late is only cut short.
      if (over > STEP_TICKS / 4) { rest.push({ ...n, id: uid(), start: tick, dur: over }); divided++; }
    }
    p.notes.push(...rest);
  }
  return divided;
}

/** One section, or one for each change of metre, and each change of key and marker that sits on a bar line with nothing held across it. */
function splitSections(file: MidiFile, parts: { track: { id: string }; notes: NoteEvent[]; moves: ControlPoint[] }[], metres: Metres, song: TimeSignature, total: number, at: (tick: number) => number, signed: { tick: number; key: SongKey }[]): { sections: Section[]; markers: Marker[]; unusedKeys: number } {
  const cuts: { start: number; name: string }[] = metres.slice(1).map((m) => ({ start: m.tick, name: '' }));
  /** Those that do not begin a section stay markers. */
  const markers: Marker[] = [], keep = (tick: number, name: string) => { if (markers.length < DAW_LIMITS.markers && !markers.some((m) => m.tick === tick)) markers.push({ id: uid(), tick, name: name.slice(0, 60) }); };
  let unusedKeys = 0;
  // The furthest end of any note that begins before a tick tells whether something is held across it.
  const all = parts.flatMap((p) => p.notes).sort((a, b) => a.start - b.start);
  const reach = (tick: number) => { let end = 0; for (const n of all) { if (n.start >= tick) break; if (n.start + n.dur > end) end = n.start + n.dur; } return end; };
  for (const m of file.markers) {
    const raw = at(m.tick);
    const start = snapToGrid(metres, raw, 'bar');
    const same = cuts.find((c) => c.start === start);
    if (same) { if (!same.name) same.name = m.text; else if (same.name !== m.text) keep(raw, m.text); continue; }
    // A lead-in before the first bar line still names the opening.
    if (start === 0 || (Math.abs(raw - start) <= STEP_TICKS / 4 && start < total && reach(start) <= start && cuts.length < LIMITS.sections)) cuts.push({ start, name: m.text });
    else keep(raw, m.text);
  }
  const keys = signed.map((k, i) => ({ start: i ? snapToGrid(metres, at(k.tick), 'bar') : 0, raw: at(k.tick), key: k.key }));
  for (const { start, raw } of keys.slice(1)) {
    if (start >= total || cuts.some((c) => c.start === start)) continue;
    if (start > 0 && Math.abs(raw - start) <= STEP_TICKS / 4 && reach(start) <= start && cuts.length < LIMITS.sections) cuts.push({ start, name: '' });
    else unusedKeys++;
  }
  if (!cuts.some((c) => c.start === 0)) cuts.unshift({ start: 0, name: cuts.some((c) => c.name) ? 'Intro' : cuts.length ? '' : 'Song' });
  // A section holds a limited number of bars, so a longer stretch is divided at the last clean bar line.
  for (let i = 0; i < cuts.length && cuts.length < LIMITS.sections; i++) {
    cuts.sort((a, b) => a.start - b.start);
    const end = cuts[i + 1]?.start ?? total, bar = barTicks(metreAt(metres, cuts[i].start).ts);
    if (end - cuts[i].start <= LIMITS.bars * bar) continue;
    let start = cuts[i].start + LIMITS.bars * bar;
    while (start > cuts[i].start && reach(start) > start) start -= bar;
    if (start > cuts[i].start) cuts.push({ start, name: `Part ${cuts.length + 1}` });
  }
  cuts.sort((a, b) => a.start - b.start);
  if (cuts.length > LIMITS.sections) for (const c of cuts.splice(LIMITS.sections)) if (c.name) keep(c.start, c.name);
  const sections = cuts.map((c, i): Section => {
    const end = cuts[i + 1]?.start ?? total, { ts } = metreAt(metres, c.start), key = keys.findLast((k) => k.start <= c.start)?.key;
    const notes: Record<string, NoteEvent[]> = {}, controls: Record<string, ControlPoint[]> = {};
    for (const p of parts) {
      const mine = p.notes.filter((n) => n.start >= c.start && (n.start < end || i === cuts.length - 1)).map((n) => ({ ...n, start: n.start - c.start }));
      if (mine.length) notes[p.track.id] = sortNotes(mine);
      const moves = movesIn(p.moves, c.start, end);
      if (moves.length) controls[p.track.id] = moves;
    }
    return { id: uid(), name: (c.name || (metres.length > 1 || keys.length > 1 ? `Part ${i + 1}` : '')).slice(0, LIMITS.sectionName), ...(sameTs(ts, song) ? {} : { timeSig: ts }), ...(key && !sameKey(key, keys[0].key) ? { key } : {}), chords: [], repeat: 1, bars: Math.min(LIMITS.bars, Math.max(1, Math.round((end - c.start) / barTicks(ts)))), notes, ...(Object.keys(controls).length ? { controls } : {}) };
  });
  return { sections, markers, unusedKeys };
}

/** Sung words, joined from the syllables karaoke files store. */
function lyricText(file: MidiFile): string {
  if (!file.lyrics.length) return '';
  return file.lyrics.map((l) => l.text).join('').replace(/[\\/]|\r\n?/g, '\n').replace(/\n{3,}/g, '\n\n').trim();
}

export type { MidiPart };
