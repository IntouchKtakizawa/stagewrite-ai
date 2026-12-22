// The straightforward renderer: everything from scratch, no reuse. Only used by tests, to check that
// the fast one in arrange.ts gives the same music.
import { QUALITIES } from '../music/theory';
import { bassNote } from '../music/voicings';
import { barTicks, isCompound, STEP_TICKS, stepsPerBar, type TimeSignature } from '../music/timing';
import type { Project } from '../state/schema';
import { layoutSong, voicingFor, type Arrangement, type RenderedNote } from './arrange';
import { DRUM_VOICES, INSTRUMENTS, type DrumVoice } from './presets';

/** Strum hits as [step, up-stroke, velocity], repeated every bar from the start of a chord. */
function strumPattern(ts: TimeSignature): [number, boolean, number][] {
  const steps = stepsPerBar(ts);
  if (ts.num === 4 && ts.den === 4) return [[0, false, 0.8], [4, false, 0.6], [6, true, 0.45], [10, true, 0.5], [12, false, 0.6], [14, true, 0.45]];
  const pulse = isCompound(ts) ? 6 : 4;
  const out: [number, boolean, number][] = [];
  for (let s = 0; s < steps; s += 2) {
    if (s % pulse === 0) out.push([s, false, s === 0 ? 0.8 : 0.6]);
    else if (s % pulse === pulse - 2) out.push([s, true, 0.45]);
  }
  return out;
}

export function renderPlain(p: Project): Arrangement {
  const layout = layoutSong(p);
  const ts = p.timeSig;
  const pb = p.playback;
  const bar = barTicks(ts);
  const steps = stepsPerBar(ts);
  const pulse = isCompound(ts) ? 6 : 4;
  const notes: RenderedNote[] = [];

  // Swing bends time inside each eighth note, so band, drums and written notes all lean together.
  const late = pb.swing * STEP_TICKS * 0.66;
  const warp = (t: number) => {
    if (!late) return t;
    const cell = STEP_TICKS * 2;
    const inBar = (t - layout.segments.findLast((s) => s.start <= t)!.start) % bar, x = inBar % cell;
    if (inBar - x + cell > bar) return t;
    return Math.round(t - x + (x <= STEP_TICKS ? (x * (STEP_TICKS + late)) / STEP_TICKS : STEP_TICKS + late + ((x - STEP_TICKS) * (STEP_TICKS - late)) / STEP_TICKS));
  };
  const push = (n: RenderedNote) => { notes.push({ ...n, tick: warp(n.tick) }); };

  const keys = INSTRUMENTS[pb.instrument].kind !== 'guitar' && INSTRUMENTS[pb.instrument].kind !== 'ukulele';
  const gap = keys ? 0.003 : 0.016;
  const strum = strumPattern(ts);
  let prev: number[] | undefined;
  let arp = 0;

  layout.chords.forEach((c, i) => {
    const voicing = (prev = voicingFor(c.chord, pb.instrument, prev));
    const hit = (at: number, dur: number, vel: number, up = false) => {
      (up ? [...voicing].reverse() : voicing).forEach((pitch, k) => push({ tick: c.start + at, dur, pitch, vel, channel: 'chords', instrument: pb.instrument, delay: k * gap }));
    };
    const chordSteps = c.length / STEP_TICKS;
    switch (pb.comp) {
      case 'sustain':
        for (let at = 0; at < c.length; at += bar) hit(at, Math.min(bar, c.length - at) * 0.98, at ? 0.6 : 0.7);
        break;
      case 'pulse':
        for (let s = 0; s < chordSteps; s += 2) {
          if (s % 4 === 0) hit(s * STEP_TICKS, STEP_TICKS * 3, s % 8 === 0 ? 0.75 : 0.6);
          else if (keys) hit(s * STEP_TICKS, STEP_TICKS * 1.5, 0.45);
        }
        break;
      case 'strum':
        for (let b = 0; b < chordSteps; b += steps) for (const [s, up, vel] of strum) if (b + s < chordSteps) hit((b + s) * STEP_TICKS, STEP_TICKS * 4, vel, up);
        break;
      case 'arp': {
        const seq = [...voicing, ...voicing.slice(1, -1).reverse()];
        for (let s = 0; s < chordSteps; s += 2) push({ tick: c.start + s * STEP_TICKS, dur: STEP_TICKS * 3, pitch: seq[arp++ % seq.length], vel: 0.6, channel: 'chords', instrument: pb.instrument });
        break;
      }
      case 'offbeat':
        for (let s = pulse; s < chordSteps; s += pulse * 2) hit(s * STEP_TICKS, STEP_TICKS * 1.6, 0.6);
        break;
    }

    const root = bassNote(c.chord);
    const bass = (s: number, len: number, vel: number, pitch = root) => push({ tick: c.start + s * STEP_TICKS, dur: len * STEP_TICKS, pitch, vel, channel: 'bass', instrument: 'bass' });
    switch (pb.bass) {
      case 'root':
        bass(0, Math.min(8, chordSteps) * 0.9, 0.8);
        for (let s = 8; s < chordSteps; s += 16) bass(s, Math.min(7, chordSteps - s), 0.65);
        break;
      case 'eighths':
        for (let s = 0; s < chordSteps; s += 2) bass(s, 1.7, s % 4 === 0 ? 0.8 : 0.6);
        break;
      case 'fifths':
        for (let s = 0; s < chordSteps; s += 4) bass(s, 3.5, s % 8 === 0 ? 0.8 : 0.65, s % 8 === 0 ? root : root + 7);
        break;
      case 'walk': {
        const target = bassNote((layout.chords[i + 1] ?? layout.chords[0]).chord);
        const tones = QUALITIES[c.chord.quality].intervals;
        const third = tones.find((n) => n === 3 || n === 4) ?? 4, fifth = tones.find((n) => n >= 6 && n <= 8) ?? 7;
        const line = [root, root + third, root + fifth, root + 12];
        for (let s = 0, q = 0; s < chordSteps; s += 4, q++) bass(s, 3.6, 0.75, s + 4 >= chordSteps ? target + (target > root ? -1 : 1) : line[q % 4]);
        break;
      }
    }
  });

  for (const seg of layout.segments) {
    const s = p.sections[seg.sectionIndex];
    for (const t of p.tracks) {
      for (const n of s.notes[t.id] ?? []) {
        if (n.start < seg.length) push({ tick: seg.start + n.start, dur: Math.min(n.dur, seg.length - n.start), pitch: n.pitch, vel: n.vel / 127, channel: t.id, instrument: t.instrument });
      }
    }
    if (!pb.drumsOn) continue;
    const drum = (at: number, voice: DrumVoice | 'crash', vel: number) => push({ tick: seg.start + at, dur: STEP_TICKS / 2, pitch: 0, vel, channel: 'drums', instrument: 'drums', drum: voice });
    const segSteps = seg.length / STEP_TICKS;
    drum(0, 'crash', 0.8);
    for (let at = 0; at < segSteps; at++) {
      const step = at % steps;
      // A fill on the last beat of a section, when the section is long enough to have one.
      if (at >= segSteps - pulse && segSteps > steps) { drum(at * STEP_TICKS, at % 2 === 0 ? 'tom' : 'snare', 0.75); continue; }
      for (const v of DRUM_VOICES) {
        if (!pb.drums[v][step] || (at === 0 && (v === 'hat' || v === 'ride'))) continue;
        drum(at * STEP_TICKS, v, step % 4 === 0 ? 1 : 0.78);
      }
    }
  }

  notes.sort((a, b) => a.tick - b.tick);
  return { ...layout, notes };
}
