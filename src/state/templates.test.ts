import { describe, expect, it } from 'vitest';
import { layoutSong, renderArrangement } from '../audio/arrange';
import { INSTRUMENT_INFO } from '../audio/presets';
import { chordPitchClasses } from '../music/theory';
import { barQuarters, barTicks, PPQ, stepsPerBar } from '../music/timing';
import { parseProject, sectionTicks, type Project } from './schema';
import { songFrom, TEMPLATES } from './templates';

const built = TEMPLATES.map((t) => [t.name, t.build(), t] as const);
const bars = (p: Project) => layoutSong(p).total / barTicks(p.timeSig);
const find = (id: string) => TEMPLATES.find((t) => t.id === id)!.build();

describe.each(built)('%s', (_name, p) => {
  it('is a valid song that is read back unchanged', () => {
    expect(parseProject(JSON.parse(JSON.stringify(p)))).toEqual(p);
  });
  it('fills whole bars with chords in every section', () => {
    const bar = barQuarters(p.timeSig);
    for (const s of p.sections) {
      const beats = s.chords.reduce((n, c) => n + c.beats, 0);
      expect(beats % bar, s.name).toBe(0);
      if (s.chords.length) expect(s.bars, s.name).toBe(beats / bar);
      // No chord is cut in two by a bar line it does not fill.
      let at = 0;
      for (const c of s.chords) { expect(at % bar === 0 || at % bar + c.beats <= bar, `${s.name} at ${at}`).toBe(true); at += c.beats; }
    }
  });
  it('has drums for its own metre', () => {
    for (const row of Object.values(p.playback.drums)) expect(row).toHaveLength(stepsPerBar(p.timeSig));
    if (p.playback.drumsOn) expect(Object.values(p.playback.drums).flat().some(Boolean)).toBe(true);
  });
  it('keeps written notes inside their section and in range', () => {
    for (const s of p.sections) for (const [id, notes] of Object.entries(s.notes)) {
      const [lo, hi] = INSTRUMENT_INFO[p.tracks.find((t) => t.id === id)!.instrument].range;
      for (const n of notes) {
        expect(n.start + n.dur).toBeLessThanOrEqual(sectionTicks(s, p.timeSig));
        expect(n.pitch >= lo && n.pitch <= hi, `${s.name} ${n.pitch}`).toBe(true);
      }
    }
  });
  it('becomes a new song that shares no ids with the template', () => {
    const q = songFrom(p, 'Mine');
    expect(parseProject(JSON.parse(JSON.stringify(q)))).toEqual(q);
    const ids = (x: Project) => [x.id, ...x.tracks.map((t) => t.id), ...x.sections.flatMap((s) => [s.id, ...s.chords.map((c) => c.id), ...Object.values(s.notes).flat().map((n) => n.id)])];
    expect(new Set([...ids(p), ...ids(q)]).size).toBe(ids(p).length * 2);
    expect(renderArrangement(q).notes.length).toBe(renderArrangement(p).notes.length);
  });
});

describe('forms', () => {
  it('are as long as their names say', () => {
    expect(find('blues').sections.every((s) => sectionTicks(s, find('blues').timeSig) === 12 * 4 * PPQ)).toBe(true);
    expect([bars(find('jazz')), bars(find('lead')), bars(find('hymn')), bars(find('waltz'))]).toEqual([32, 32, 8, 64]);
    expect(find('songwriter').timeSig).toEqual({ num: 6, den: 8 });
  });
  it('make a sound, except for the blank one', () => {
    for (const [name, p, t] of built) expect(renderArrangement(p).notes.length > 0, name).toBe(t.id !== 'blank' && t.kind !== 'audio');
  });
});

/** The chord sounding at a tick of a section. */
const chordAt = (s: Project['sections'][number], tick: number) => { let at = 0; return s.chords.find((c) => { at += c.beats * PPQ; return tick < at; })!; };

describe('melodies', () => {
  it.each(['lead', 'film'])('land on a chord note on the first beat of the bar (%s)', (id) => {
    const p = find(id);
    for (const s of p.sections) for (const notes of Object.values(s.notes)) for (const n of notes) {
      if (n.start % barTicks(p.timeSig)) continue;
      const c = chordAt(s, n.start);
      expect(chordPitchClasses(c), `${s.name} bar ${n.start / barTicks(p.timeSig) + 1}`).toContain(n.pitch % 12);
    }
  });
});

describe('four-part hymn', () => {
  const p = find('hymn');
  const [S, A, T, B] = p.tracks.map((t) => p.sections.flatMap((s) => s.notes[t.id]));
  const chords = p.sections.flatMap((s) => s.chords);
  const at = (i: number) => [S[i].pitch, A[i].pitch, T[i].pitch, B[i].pitch];
  it('sings every chord complete, with nothing foreign to it and the right note in the bass', () => {
    chords.forEach((c, i) => {
      const pcs = chordPitchClasses(c);
      expect(at(i).every((n) => pcs.includes(n % 12)), `chord ${i + 1}`).toBe(true);
      expect(pcs.every((pc) => at(i).some((n) => n % 12 === pc)) || c.quality === '7', `chord ${i + 1} complete`).toBe(true);
      expect(at(i)[3] % 12).toBe(c.bass ?? c.root);
    });
  });
  it('keeps the voices in range and in order', () => {
    const ranges = [[60, 81], [55, 74], [48, 67], [40, 62]];
    chords.forEach((_, i) => at(i).forEach((n, v) => {
      expect(n >= ranges[v][0] && n <= ranges[v][1], `voice ${v} chord ${i + 1}`).toBe(true);
      if (v) expect(n, `voices ${v - 1} and ${v} chord ${i + 1}`).toBeLessThanOrEqual(at(i)[v - 1]);
    }));
  });
  it('has no parallel fifths or octaves', () => {
    for (let i = 1; i < chords.length; i++) for (let a = 0; a < 4; a++) for (let b = a + 1; b < 4; b++) {
      const [p1, p2, q1, q2] = [at(i - 1)[a], at(i - 1)[b], at(i)[a], at(i)[b]];
      if (p1 === q1 || p2 === q2) continue;
      const [x, y] = [(p1 - p2) % 12, (q1 - q2) % 12];
      expect(x === y && (x === 0 || x === 7), `voices ${a} and ${b} into chord ${i + 1}`).toBe(false);
    }
  });
});
