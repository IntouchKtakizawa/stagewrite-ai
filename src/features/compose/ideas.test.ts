import { describe as suite, expect, it, vi } from 'vitest';
import { strength } from '../../music/compose/meter';
import { chordAt, chordScale, chordSpans, pcOf, tonesOf } from '../../music/compose/scale';
import { isSingleLine } from '../../music/compose/vary';
import type { NoteDraft } from '../../music/compose/line';
import { makeNote, type NoteEvent } from '../../music/notes';
import { barTicks, PPQ, type TimeSignature } from '../../music/timing';
import { parseChordSymbol, type Chord, type ModeId } from '../../music/theory';
import { newProject, newTrack, parseProject, sectionTicks, setTimeSignature, type Project, type Section } from '../../state/project';
import { applyIdea, basis, describe, isChordIdea, isIdea, loopRange, pitchRange, place, writeIdea, type ComposeOptions, type ComposeRequest, type Idea, type WriteKind } from './ideas';

// Hundreds of songs per property. Quick on an idle machine, but a busy one can pass the usual five seconds.
vi.setConfig({ testTimeout: 60_000 });

const METRES: TimeSignature[] = [{ num: 4, den: 4 }, { num: 3, den: 4 }, { num: 5, den: 4 }, { num: 2, den: 2 }, { num: 3, den: 8 }, { num: 5, den: 8 }, { num: 6, den: 8 }, { num: 7, den: 8 }, { num: 12, den: 8 }, { num: 7, den: 16 }];
const KEYS: { tonic: number; mode: ModeId }[] = [{ tonic: 0, mode: 'major' }, { tonic: 9, mode: 'minor' }, { tonic: 3, mode: 'dorian' }, { tonic: 7, mode: 'mixolydian' }, { tonic: 5, mode: 'lydian' }];
const SEEDS = Array.from({ length: 12 }, (_, i) => i + 1);
const OPTIONS: ComposeOptions = { cadence: 'closed', harmonicRhythm: 'medium', complexity: 'standard', fit: null, contour: 'arch', density: 'medium', spread: 'comfortable', ending: 'closed', side: 'below', bass: 'walking', comp: 'broken', vary: 'rhythm' };

const chord = (name: string, beats: number, locked = false): Chord => ({ id: `${name}${beats}${locked}`, ...parseChordSymbol(name)!, beats, ...(locked && { locked }) });
function song(ts: TimeSignature, key: { tonic: number; mode: ModeId }, chords: Chord[] = [], bars = 8, notes: NoteEvent[] = []): Project {
  const base = newProject(), track = { ...newTrack('piano', 'Lead'), id: 'lead' };
  const section: Section = { id: 'a', name: 'Verse', chords, repeat: 1, bars, notes: notes.length ? { lead: notes } : {} };
  return { ...setTimeSignature(base, ts), ...key, tracks: [track], sections: [section], activeSection: 0 };
}
const ask = (p: Project, kind: WriteKind, patch: Partial<ComposeRequest> = {}, options: Partial<ComposeOptions> = {}): ComposeRequest => ({
  kind, where: 'section', sectionId: 'a', trackId: 'lead', sourceId: 'lead', range: { start: 0, end: sectionTicks(p.sections[0], p.timeSig) }, noteIds: [], ...patch, options: { ...OPTIONS, ...options },
});
function wrote(p: Project, r: ComposeRequest, seed: number): Idea {
  const out = writeIdea(p, r, seed);
  if (!isIdea(out)) throw new Error(out.reason);
  return out;
}
const notesOf = (i: Idea): NoteDraft[] => { if (isChordIdea(i)) throw new Error('expected notes'); return i.notes; };
const chordsOf = (i: Idea) => { if (!isChordIdea(i)) throw new Error('expected chords'); return i; };
function after(p: Project, r: ComposeRequest, idea: Idea, how: 'replace' | 'add' = 'replace') {
  const out = applyIdea(p, r, idea, how);
  if ('reason' in out) throw new Error(out.reason);
  return out.project;
}
/** Notes that neither the scale nor the chord under them explains. */
const strangers = (p: Project, notes: readonly NoteDraft[]) => {
  const spans = chordSpans(p.sections[0].chords);
  return notes.filter((n) => !chordScale(chordAt(spans, n.start), p).has(pcOf(n.pitch)));
};
/** One chord per bar in the key, so every metre gets harmony of the right length. */
const withChords = (ts: TimeSignature, key: { tonic: number; mode: ModeId }, bars = 8, seed = 3) => {
  const empty = song(ts, key, [], bars);
  return after(empty, ask(empty, 'chords'), wrote(empty, ask(empty, 'chords'), seed));
};
const every = (fn: (ts: TimeSignature, key: { tonic: number; mode: ModeId }, label: string) => void) => {
  // Two keys for each metre, so that between them every key and every metre is covered.
  METRES.forEach((ts, i) => { for (const key of [KEYS[i % KEYS.length], KEYS[(i + 2) % KEYS.length]]) fn(ts, key, `${ts.num}/${ts.den} ${key.tonic} ${key.mode}`); });
};
const clean = (p: Project) => { const { updatedAt: _u, createdAt: _c, ...rest } = p; return JSON.parse(JSON.stringify(rest)) as unknown; };

suite('written chords', () => {
  it('fill the bars exactly, repeat for a seed, and survive being saved', () => every((ts, key, label) => {
    const p = song(ts, key);
    for (const seed of SEEDS.slice(0, 4)) for (const harmonicRhythm of ['slow', 'medium', 'fast'] as const) {
      const r = ask(p, 'chords', {}, { harmonicRhythm, complexity: seed % 2 ? 'rich' : 'simple' });
      const idea = chordsOf(wrote(p, r, seed));
      expect(idea.chords.reduce((n, c) => n + c.beats * PPQ, 0), label).toBe(8 * barTicks(ts));
      expect(wrote(p, r, seed)).toEqual(idea);
      const done = after(p, r, idea);
      expect(clean(parseProject(JSON.parse(JSON.stringify(done)))!), label).toEqual(clean(done));
    }
  }));

  it('end on the home chord when closed and away from it when open', () => every((ts, key, label) => {
    const p = song(ts, key);
    for (const seed of SEEDS) {
      expect(chordsOf(wrote(p, ask(p, 'chords'), seed)).chords.at(-1)!.root, label).toBe(key.tonic);
      expect(chordsOf(wrote(p, ask(p, 'chords', {}, { cadence: 'open' }), seed)).chords.at(-1)!.root, label).not.toBe(key.tonic);
    }
  }));

  it('leave locked chords alone, at the same moment, whatever is around them', () => every((ts, key) => {
    const q = (barTicks(ts) / PPQ);
    const p = song(ts, key, [chord('C', q), chord('F#m7b5', q * 2, true), chord('G', q), chord('Bbmaj9/D', q / 2 >= 0.5 && Number.isInteger(q * 2) ? q / 2 : q, true)]);
    const was = chordSpans(p.sections[0].chords);
    for (const seed of SEEDS) for (const harmonicRhythm of ['slow', 'fast'] as const) {
      const done = after(p, ask(p, 'chords', {}, { harmonicRhythm }), wrote(p, ask(p, 'chords', {}, { harmonicRhythm }), seed)).sections[0];
      const now = chordSpans(done.chords);
      for (const i of [1, 3]) {
        const at = done.chords.findIndex((c) => c.id === p.sections[0].chords[i].id);
        expect(done.chords[at]).toBe(p.sections[0].chords[i]);
        expect(now[at].start).toBe(was[i].start);
      }
      expect(now.at(-1)!.end).toBe(8 * barTicks(ts));
    }
  }));

  it('only change the bars asked for', () => {
    const p = withChords({ num: 4, den: 4 }, KEYS[0]);
    const bar = 1920, r = ask(p, 'chords', { where: 'loop', range: { start: bar * 2, end: bar * 4 } });
    for (const seed of SEEDS) {
      const done = after(p, r, wrote(p, r, seed)).sections[0].chords;
      expect(done.slice(0, 2)).toEqual(p.sections[0].chords.slice(0, 2));
      expect(done.slice(-4)).toEqual(p.sections[0].chords.slice(-4));
      expect(chordSpans(done).at(-1)!.end).toBe(8 * bar);
    }
  });

  it('refuse when nothing may change', () => {
    const p = song({ num: 4, den: 4 }, KEYS[0], [chord('C', 4, true)], 1);
    expect(writeIdea(p, ask(p, 'chords'), 1)).toHaveProperty('reason');
  });

  it('fit a melody better than chords written without hearing it', () => {
    const base = withChords({ num: 4, den: 4 }, KEYS[0]);
    let fitted = 0, blind = 0;
    for (const seed of SEEDS) {
      const tune = after(base, ask(base, 'melody'), wrote(base, ask(base, 'melody'), seed));
      const bare = { ...tune, sections: tune.sections.map((s) => ({ ...s, chords: [] })) };
      const idea = chordsOf(wrote(bare, ask(bare, 'chords', {}, { fit: 'lead' }), seed));
      fitted += idea.fit!;
      const other = after(bare, ask(bare, 'chords'), wrote(bare, ask(bare, 'chords'), seed));
      const spans = chordSpans(other.sections[0].chords), line = other.sections[0].notes.lead;
      blind += line.filter((n) => tonesOf(chordAt(spans, n.start), other).has(pcOf(n.pitch))).reduce((t, n) => t + n.dur, 0) / line.reduce((t, n) => t + n.dur, 0);
    }
    expect(fitted / SEEDS.length).toBeGreaterThan(0.7);
    expect(fitted).toBeGreaterThan(blind);
  });
});

suite('written notes', () => {
  const KINDS: { kind: WriteKind; options: Partial<ComposeOptions>[] }[] = [
    { kind: 'melody', options: [{ density: 'sparse', contour: 'rise' }, { density: 'medium', ending: 'open' }, { density: 'busy', contour: 'wave', spread: 'wide' }] },
    { kind: 'bass', options: [{ bass: 'held' }, { bass: 'pulse' }, { bass: 'fifths' }, { bass: 'walking' }] },
    { kind: 'accompaniment', options: [{ comp: 'held' }, { comp: 'broken' }, { comp: 'updown' }, { comp: 'alberti' }, { comp: 'offbeat' }] },
  ];
  for (const { kind, options } of KINDS) it(`${kind}: inside the section, in key or explained by the chord, in range, repeatable`, () => every((ts, key, label) => {
    const p = withChords(ts, key), end = 8 * barTicks(ts);
    for (const o of options) for (const seed of SEEDS.slice(0, 3)) {
      const r = ask(p, kind, {}, o), idea = wrote(p, r, seed), notes = notesOf(idea), why = `${label} ${JSON.stringify(o)} seed ${seed}`;
      expect(wrote(p, r, seed)).toEqual(idea);
      expect(notes.every((n) => n.start >= 0 && n.dur >= 30 && n.start + n.dur <= end && Number.isInteger(n.start) && Number.isInteger(n.dur)), why).toBe(true);
      expect(strangers(p, notes), why).toEqual([]);
      const [lo, hi] = pitchRange(r, p.tracks[0]);
      expect(notes.every((n) => n.pitch >= lo && n.pitch <= hi), why).toBe(true);
      if (kind !== 'accompaniment') expect(isSingleLine(notes), why).toBe(true);
      const done = after(p, r, idea);
      expect(clean(parseProject(JSON.parse(JSON.stringify(done)))!), why).toEqual(clean(done));
    }
  }));

  it('melodies rest on chord notes on the first beat, end home when closed, and breathe', () => every((ts, key, label) => {
    const p = withChords(ts, key), spans = chordSpans(p.sections[0].chords);
    for (const seed of SEEDS) {
      const notes = notesOf(wrote(p, ask(p, 'melody'), seed));
      for (const n of notes) if (strength(n.start, ts) === 3) expect(tonesOf(chordAt(spans, n.start), p).has(pcOf(n.pitch)), label).toBe(true);
      const last = notes.at(-1)!;
      expect(pcOf(last.pitch), label).toBe(key.tonic);
      if (ts.num > 3) expect(last.start + last.dur, label).toBeLessThan(8 * barTicks(ts));
    }
  }));

  it('melodies move on by step from notes outside the chord', () => {
    const p = withChords({ num: 4, den: 4 }, KEYS[0]), spans = chordSpans(p.sections[0].chords);
    let hanging = 0, all = 0;
    for (let seed = 1; seed <= 60; seed++) {
      const notes = notesOf(wrote(p, ask(p, 'melody', {}, { density: 'busy' }), seed));
      notes.slice(0, -1).forEach((n, i) => { if (!tonesOf(chordAt(spans, n.start), p).has(pcOf(n.pitch))) { all++; if (Math.abs(notes[i + 1].pitch - n.pitch) > 2) hanging++; } });
    }
    expect(all).toBeGreaterThan(200);
    expect(hanging / all).toBeLessThan(0.02);
  });

  it('writes something without any chords', () => {
    const p = song({ num: 4, den: 4 }, KEYS[1]);
    for (const kind of ['melody', 'bass', 'accompaniment'] as const) expect(strangers(p, notesOf(wrote(p, ask(p, kind), 1)))).toEqual([]);
  });

  it('a harmony follows the melody note for note at a consonant distance', () => every((ts, key, label) => {
    const base = withChords(ts, key);
    for (const seed of SEEDS.slice(0, 4)) for (const side of ['below', 'above'] as const) {
      const p = after(base, ask(base, 'melody'), wrote(base, ask(base, 'melody', {}, { spread: 'narrow' }), seed));
      const r = ask(p, 'harmony', { trackId: 'two', newTrack: { ...newTrack('strings'), id: 'two' } }, { side }), notes = notesOf(wrote(p, r, seed));
      const tune = new Map(p.sections[0].notes.lead.map((n) => [n.start, n]));
      expect(notes.length).toBeGreaterThan(0);
      for (const n of notes) {
        const m = tune.get(n.start)!, gap = (n.pitch - m.pitch) * (side === 'below' ? -1 : 1);
        expect(gap >= 3 && gap <= 9, label).toBe(true);
        expect(n.dur).toBe(m.dur);
      }
      expect(strangers(p, notes), label).toEqual([]);
      const done = after(p, r, wrote(p, r, seed));
      expect(done.sections[0].notes.lead).toBe(p.sections[0].notes.lead);
      expect(done.tracks.map((t) => t.id)).toEqual(['lead', 'two']);
    }
  }));
});

suite('variations of a selection', () => {
  const VARY = ['rhythm', 'pitches', 'simplify', 'ornament', 'invert', 'continue', 'answer'] as const;
  it('change only the chosen notes and stay inside the section', () => every((ts, key, label) => {
    const base = withChords(ts, key), bar = barTicks(ts);
    for (const seed of SEEDS.slice(0, 3)) {
      const p = after(base, ask(base, 'melody'), wrote(base, ask(base, 'melody'), seed)), line = p.sections[0].notes.lead;
      const chosen = line.filter((n) => n.start >= bar && n.start < bar * 3), ids = chosen.map((n) => n.id);
      const range = { start: chosen[0].start, end: chosen.at(-1)!.start + chosen.at(-1)!.dur };
      for (const vary of VARY) {
        const r = ask(p, 'variation', { where: 'selection', noteIds: ids, range }, { vary });
        const out = writeIdea(p, r, seed);
        if (!isIdea(out)) { expect(out.reason.length).toBeGreaterThan(10); continue; }
        const why = `${label} ${vary} seed ${seed}`, notes = notesOf(out);
        expect(writeIdea(p, r, seed)).toEqual(out);
        expect(strangers(p, notes), why).toEqual([]);
        const done = after(p, r, out).sections[0].notes.lead;
        const [a, b] = vary === 'continue' || vary === 'answer' ? [(out as { range: { start: number } }).range.start, (out as { range: { end: number } }).range.end] : [NaN, NaN];
        const untouched = line.filter((n) => (Number.isNaN(a) ? !ids.includes(n.id) : n.start < a || n.start >= b));
        for (const n of untouched) expect(done, why).toContain(n);
        expect(isSingleLine(done), why).toBe(true);
        expect(done.every((n) => n.start >= 0 && n.start + n.dur <= 8 * bar), why).toBe(true);
        if (vary === 'simplify') expect(notes.length, why).toBeLessThan(chosen.length);
        if (vary === 'ornament') expect(notes.length, why).toBeGreaterThan(chosen.length);
        if (vary === 'pitches') expect(notes.map((n) => [n.start, n.dur]), why).toEqual(chosen.map((n) => [n.start, n.dur]));
        if (vary === 'rhythm') expect(notes.map((n) => [n.start, n.dur]), why).not.toEqual(chosen.map((n) => [n.start, n.dur]));
      }
    }
  }));

  it('explain why there is no room to continue', () => {
    const p = song({ num: 4, den: 4 }, KEYS[0], [], 1, [makeNote({ pitch: 60, start: 0, dur: 480, vel: 80 })]);
    const r = ask(p, 'variation', { where: 'selection', noteIds: [p.sections[0].notes.lead[0].id], range: { start: 0, end: 480 } }, { vary: 'continue' });
    expect(writeIdea(p, r, 1)).toEqual({ reason: expect.stringContaining('end of the section') as string });
  });

  it('a melody for the chosen notes leaves the others as they were, even in the same beats', () => {
    const p = song({ num: 4, den: 4 }, KEYS[0], [chord('C', 4)], 1, [makeNote({ pitch: 60, start: 0, dur: 480, vel: 80 }), makeNote({ pitch: 48, start: 480, dur: 480, vel: 80 }), makeNote({ pitch: 64, start: 960, dur: 480, vel: 80 }), makeNote({ pitch: 65, start: 1440, dur: 480, vel: 80 })]);
    const [a, , c] = p.sections[0].notes.lead, r = ask(p, 'melody', { where: 'selection', noteIds: [a.id, c.id], range: { start: 0, end: 1440 } }, { density: 'busy' });
    for (const seed of SEEDS) {
      const done = after(p, r, wrote(p, r, seed)).sections[0].notes.lead;
      expect(done).toContain(p.sections[0].notes.lead[1]);
      expect(done).toContain(p.sections[0].notes.lead[3]);
      expect(isSingleLine(done)).toBe(true);
    }
  });
});

suite('putting an idea into the song', () => {
  const p = withChords({ num: 4, den: 4 }, KEYS[0]);
  it('adding keeps every note that was there', () => {
    const one = after(p, ask(p, 'melody'), wrote(p, ask(p, 'melody'), 1));
    const two = after(one, ask(one, 'accompaniment'), wrote(one, ask(one, 'accompaniment'), 2), 'add');
    for (const n of one.sections[0].notes.lead) expect(two.sections[0].notes.lead).toContain(n);
  });
  it('draws exactly the notes it will write', () => {
    const r = ask(p, 'melody'), idea = wrote(p, r, 4);
    if (isChordIdea(idea)) throw new Error();
    const drawn = place(p, r, idea, 'replace').add;
    expect(after(p, r, idea).sections[0].notes.lead.map(({ id: _i, ...n }) => n)).toEqual(drawn);
  });
  it('never changes the song it is given', () => {
    const before = JSON.stringify(p);
    after(p, ask(p, 'bass'), wrote(p, ask(p, 'bass'), 1));
    expect(JSON.stringify(p)).toBe(before);
  });
  it('knows which changes matter to an idea', () => {
    const r = ask(p, 'melody'), was = basis(p, r);
    expect(basis({ ...p, bpm: 200, notes: 'La la', tracks: p.tracks.map((t) => ({ ...t, volume: 0.1 })) }, r)).toBe(was);
    expect(basis(after(p, r, wrote(p, r, 1)), r)).toBe(was);
    expect(basis({ ...p, mode: 'minor' }, r)).not.toBe(was);
    expect(basis({ ...p, sections: p.sections.map((s) => ({ ...s, chords: s.chords.slice(1) })) }, r)).not.toBe(was);
    const c = ask(p, 'chords'), free = basis(p, c);
    expect(basis(after(p, c, wrote(p, c, 9)), c)).toBe(free);
    expect(basis({ ...p, sections: p.sections.map((s) => ({ ...s, chords: s.chords.map((x, i) => (i ? x : { ...x, locked: true })) })) }, c)).not.toBe(free);
  });
  it('describes chords and notes in plain facts', () => {
    expect(describe(p, ask(p, 'melody'), wrote(p, ask(p, 'melody'), 1))).toMatch(/^\d+ notes, .+ to .+\. .*Ends on C\.$/);
    expect(describe(p, ask(p, 'chords'), wrote(p, ask(p, 'chords'), 1))).toMatch(/cadence\.|Resolves home\./);
  });
});

it('a loop range is taken in whole bars of the open section', () => {
  const p = song({ num: 3, den: 4 }, KEYS[0], [], 4), bar = 1440;
  expect(loopRange({ start: bar * 4 + 100, end: bar * 6 - 100 }, { start: bar * 4, length: bar * 4 }, p.timeSig)).toEqual({ start: 0, end: bar * 2 });
  expect(loopRange({ start: 0, end: bar }, { start: bar * 4, length: bar * 4 }, p.timeSig)).toHaveProperty('reason');
  expect(loopRange(null, { start: 0, length: bar }, p.timeSig)).toHaveProperty('reason');
});

suite('faults found in review', () => {
  it('keeps the length of a section that grew after chords were written for a part of it', () => {
    const p = song({ num: 4, den: 4 }, KEYS[0], [chord('C', 4), chord('F', 4), chord('G', 4), chord('C', 4)], 4);
    const r = ask(p, 'chords', { where: 'loop', range: { start: 0, end: barTicks(p.timeSig) * 2 } });
    const idea = wrote(p, r, 1);
    const longer = { ...p, sections: [{ ...p.sections[0], bars: 8 }, ...p.sections.slice(1)] };
    const done = applyIdea(longer, r, idea, 'replace');
    if ('reason' in done) throw new Error(done.reason);
    expect(done.project.sections[0].bars).toBe(8);
  });
  it('can carry a phrase on without touching the notes that follow', () => {
    const bar = barTicks({ num: 4, den: 4 });
    const line = [0, 1, 2, 3].map((i) => makeNote({ pitch: 60 + i * 2, start: i * PPQ, dur: PPQ, vel: 90 })), next = makeNote({ pitch: 67, start: bar, dur: PPQ, vel: 90 });
    const p = song({ num: 4, den: 4 }, KEYS[0], [chord('C', 4), chord('F', 4), chord('G', 4), chord('C', 4)], 4, [...line, next]);
    const r = ask(p, 'variation', { where: 'selection', noteIds: line.map((n) => n.id), range: { start: 0, end: bar } }, { vary: 'continue' });
    const done = applyIdea(p, r, wrote(p, r, 1), 'add');
    if ('reason' in done) throw new Error(done.reason);
    expect(done.project.sections[0].notes.lead).toContainEqual(next);
  });
});
