import { describe, expect, it } from 'vitest';
import { makeNote } from '../music/notes';
import { uid, type Chord, type Quality } from '../music/theory';
import { barTicks, PPQ, stepsPerBar, TIME_SIGNATURES } from '../music/timing';
import {
  addTrack, duplicateSection, moveSection, newProject, newTrack, removeTrack, setPart, setTimeSignature, transposeSong, updateSection, updateTrack, type Project,
} from '../state/project';
import { firstAt, layoutSong, renderArrangement, type Arrangement } from './arrange';
import { renderPlain } from './arrange.reference';
import { mixLevels } from './mix';
import { seeded } from './player';
import { BASS_STYLES, COMP_STYLES, TRACK_INSTRUMENT_IDS, type ChordInstrument } from './presets';

const song = (): Project => {
  const p = newProject();
  const chord = (id: string, root: number) => ({ id, root, quality: '' as const, beats: 4 });
  return { ...p, sections: [{ ...p.sections[0], chords: [chord('a', 0), chord('b', 7)], bars: 2, repeat: 2 }] };
};

describe('renderArrangement', () => {
  it('lays out sections with repeats', () => {
    const l = layoutSong(song());
    expect(l.total).toBe(4 * 4 * PPQ);
    expect(l.segments.map((s) => [s.pass, s.start])).toEqual([[0, 0], [1, 8 * PPQ]]);
    expect(l.chords.map((c) => c.start / PPQ)).toEqual([0, 4, 8, 12]);
  });
  it('plays written notes on every pass at their exact time and length', () => {
    const p = song();
    const t = p.tracks[0].id;
    const a = renderArrangement(setPart(p, 0, t, [makeNote({ pitch: 72, start: 137, dur: 201, vel: 127 })]));
    expect(a.notes.filter((n) => n.channel === t).map((n) => [n.tick, n.dur, n.vel])).toEqual([[137, 201, 1], [137 + 8 * PPQ, 201, 1]]);
  });
  it('gives notes in time order', () => {
    const a = renderArrangement(song());
    expect(a.notes.every((n, i) => !i || n.tick >= a.notes[i - 1].tick)).toBe(true);
    expect(firstAt(a.notes, 480)).toBe(a.notes.findIndex((n) => n.tick >= 480));
  });
  it('follows the metre everywhere', () => {
    const p = setTimeSignature(song(), { num: 7, den: 8 });
    expect(p.sections[0].chords.map((c) => c.beats)).toEqual([3.5, 3.5]);
    expect(p.playback.drums.kick).toHaveLength(14);
    const a = renderArrangement(p);
    expect(a.total).toBe(4 * barTicks(p.timeSig));
    expect(stepsPerBar(p.timeSig)).toBe(14);
    expect(a.notes.every((n) => n.tick < a.total)).toBe(true);
  });
  it('comes back unchanged from a metre change and back', () => {
    const p = song();
    expect(setTimeSignature(setTimeSignature(p, { num: 6, den: 8 }), { num: 4, den: 4 }).sections).toEqual(p.sections);
  });
  it('plays a section that has a melody but no chords', () => {
    const p = song();
    const t = p.tracks[0].id;
    const q = setPart({ ...p, sections: [{ ...p.sections[0], chords: [], bars: 1 }] }, 0, t, [makeNote({ pitch: 60, start: 5 * PPQ, dur: 100, vel: 80 })]);
    expect(layoutSong(q).segments[0].length).toBe(8 * PPQ);
  });
});

describe('mixLevels', () => {
  it('lets solo silence everything else, and mute win over solo', () => {
    const p = song();
    const t = { ...p.tracks[0], solo: true };
    const m = mixLevels({ ...p, tracks: [t] });
    expect([m[t.id].gain, m.chords.gain, m.drums.gain]).toEqual([t.volume, 0, 0]);
    expect(mixLevels({ ...p, tracks: [{ ...t, mute: true }] })[t.id].gain).toBe(0);
  });
});

describe('reusing rendered sections', () => {
  // Finding a new guitar shape is slow, so only a few chords are used.
  const QUALITIES_USED: Quality[] = ['', 'm', 'm7', '7', 'maj9'];
  /** Order between notes at the same tick does not matter to anybody. */
  const canon = (a: Arrangement) => [...a.notes].map((n) => JSON.stringify([n.tick, n.channel, n.pitch, n.drum, n.dur, n.vel, n.delay, n.instrument])).sort();
  const same = (p: Project) => {
    const fast = renderArrangement(p), plain = renderPlain(p);
    expect(canon(fast)).toEqual(canon(plain));
    expect(fast.notes.every((n, i) => !i || n.tick >= fast.notes[i - 1].tick)).toBe(true);
    expect([fast.total, fast.segments, fast.chords]).toEqual([plain.total, plain.segments, plain.chords]);
  };

  it('gives the same music as rendering from scratch, through hundreds of random edits', () => {
    const rand = seeded(7);
    const int = (n: number) => Math.floor(rand() * n);
    const pick = <T,>(xs: readonly T[]) => xs[int(xs.length)];
    const chord = (): Chord => ({ id: uid(), root: pick([0, 2, 5, 7]), quality: pick(QUALITIES_USED), beats: pick([0.5, 1, 1.5, 2, 3, 4, 6]) });
    const notes = () => Array.from({ length: int(12) }, () => makeNote({ pitch: 40 + int(40), start: int(8 * PPQ), dur: 30 + int(900), vel: 1 + int(127) }));
    let p = song();
    const past = [p];
    const edits: ((q: Project) => Project)[] = [
      (q) => updateSection(q, int(q.sections.length), (s) => ({ ...s, chords: Array.from({ length: int(6) }, chord) })),
      (q) => setPart(q, int(q.sections.length), pick(q.tracks).id, notes()),
      (q) => updateSection(q, int(q.sections.length), (s) => ({ ...s, repeat: 1 + int(3) })),
      (q) => updateSection(q, int(q.sections.length), (s) => ({ ...s, bars: 1 + int(5) })),
      (q) => (q.sections.length < 7 ? duplicateSection(q, int(q.sections.length)) : { ...q, sections: q.sections.slice(1) }),
      (q) => moveSection(q, int(q.sections.length), int(q.sections.length)),
      (q) => (q.tracks.length < 4 ? addTrack(q, newTrack(pick(TRACK_INSTRUMENT_IDS))) : removeTrack(q, q.tracks[0].id)),
      (q) => updateTrack(q, pick(q.tracks).id, { instrument: pick(TRACK_INSTRUMENT_IDS), volume: rand() }),
      (q) => setTimeSignature(q, pick([...TIME_SIGNATURES, { num: 3, den: 16 as const }, { num: 5, den: 16 as const }])),
      (q) => ({ ...q, playback: { ...q.playback, comp: pick(COMP_STYLES).value } }),
      (q) => ({ ...q, playback: { ...q.playback, bass: pick(BASS_STYLES).value } }),
      (q) => ({ ...q, playback: { ...q.playback, swing: pick([0, 0.3, 0.6, 1]), drumsOn: rand() < 0.7 } }),
      (q) => ({ ...q, playback: { ...q.playback, instrument: pick(['piano', 'pad', 'guitar-clean'] as ChordInstrument[]) } }),
      (q) => ({ ...q, playback: { ...q.playback, drums: { ...q.playback.drums, kick: q.playback.drums.kick.map(() => rand() < 0.4) } } }),
      (q) => transposeSong(q, pick([5, 7])),
      () => pick(past),
    ];
    for (let i = 0; i < 200; i++) {
      p = pick(edits)(p);
      if (i % 10 === 0) past.push(p);
      same(p);
    }
  }, 120_000);

  /** Processor time in ms, so a busy test machine does not count against us. */
  const { process } = globalThis as unknown as { process: { cpuUsage(): { user: number; system: number } } };
  const cpu = () => { const u = process.cpuUsage(); return (u.user + u.system) / 1000; };

  const big = (): Project => {
    let p = newProject();
    p = { ...p, tracks: Array.from({ length: 5 }, (_, i) => newTrack('piano', `T${i}`)) };
    const chords = () => Array.from({ length: 10 }, (_, i) => ({ id: uid(), root: (i * 5) % 12, quality: '' as const, beats: 4 }));
    const part = () => Array.from({ length: 200 }, (_, i) => makeNote({ pitch: 50 + (i % 30), start: i * 96, dur: 90, vel: 80 }));
    return { ...p, sections: Array.from({ length: 20 }, (_, i) => ({ id: uid(), name: `S${i}`, chords: chords(), repeat: 1, bars: 10, notes: Object.fromEntries(p.tracks.map((t) => [t.id, part()])) })) };
  };

  it('keeps every other section as it was after an edit, and ignores the mixer', () => {
    const p = big();
    const a = renderArrangement(p);
    const t = p.tracks[0].id;
    const b = renderArrangement(setPart(p, 7, t, [...p.sections[7].notes[t], makeNote({ pitch: 60, start: 0, dur: 100, vel: 90 })]));
    const old = new Set(a.notes);
    const seg = b.segments[7];
    expect(b.notes.filter((n) => !old.has(n)).every((n) => n.tick >= seg.start && n.tick < seg.start + seg.length)).toBe(true);
    const c = renderArrangement({ ...p, tracks: p.tracks.map((x) => ({ ...x, volume: 0.1 })), playback: { ...p.playback, mix: { ...p.playback.mix, chords: 0 } } });
    const again = new Set(renderArrangement(p).notes);
    expect(c.notes.every((n) => again.has(n))).toBe(true);
  }, 30_000);

  it('re-renders a 200-bar song with 20,000 notes in a few milliseconds after one edit', () => {
    let p = big();
    const t = p.tracks[0].id;
    expect(renderArrangement(p).notes.length).toBeGreaterThan(20_000);
    const times: number[] = [];
    for (let i = 0; i < 30; i++) {
      p = setPart(p, i % 20, t, [...p.sections[i % 20].notes[t], makeNote({ pitch: 60, start: i * 10, dur: 100, vel: 90 })]);
      const at = cpu();
      renderArrangement(p);
      times.push(cpu() - at);
    }
    // Not the very first runs, which include compiling the code.
    const quick = times.sort((a, b) => a - b)[5];
    console.info(`one edit: ${quick.toFixed(2)} ms, median ${times[15].toFixed(2)} ms, slowest ${times.at(-1)!.toFixed(2)} ms`);
    expect(quick).toBeLessThan(8);
  }, 60_000);
});
