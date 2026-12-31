import { expect, it } from 'vitest';
import { layoutSong } from '../../audio/arrange';
import { sing } from '../../audio/fx/kernels/testVoices';
import { readCurve, tuneNotes } from '../../audio/clips/tune';
import { newClip, type AudioClip } from '../../state/daw';
import { emptySection, newProject, partNotes, type Project } from '../../state/project';
import { centres, foundNotes } from '../../state/tune';
import { addHarmony, harmonyOf, melodyOf, writeMelody } from './melody';

const SR = 44100, C = { tonic: 0, mode: 'major' as const };
/** Beginning and length in seconds, and pitch: C D E F G A G E, a little out of tune and with vibrato. */
const LINE = [60, 62, 64, 65, 67, 69, 67, 64].map((pitch, i) => ({ at: 0.25 + i * 0.5, long: 0.42, pitch, off: [0.1, -0.15, 0.05, 0.12, -0.1, 0.08, -0.05, 0.14][i] }));
const SECONDS = 4.5, x = sing(SR, { seconds: SECONDS, vowel: 'aFemale', breath: 0.05, hiss: 0.003, pitch: (t) => { const n = LINE.find((l) => t >= l.at && t < l.at + l.long); return n ? n.pitch + n.off + 0.25 * Math.sin(2 * Math.PI * 5.5 * t) : null; } });
const curve = readCurve([x], SR), notes = foundNotes(curve), own = centres(curve, notes);
const song = (c: Partial<AudioClip> = {}, o: Partial<Project> = {}): Project => ({ ...newProject(), bpm: 120, tonic: 0, mode: 'major', sections: [{ ...emptySection('A', 4), id: 'a' }], ...o, clips: [newClip({ id: 'c', trackId: 'v', asset: 'a', name: 'Lead', start: 480, length: SECONDS, ...c })] });

it('writes a sung line as notes at the right pitch and time', () => {
  const p = song(), played = melodyOf(p, p.clips[0], SECONDS, notes, own), w = writeMelody(p, p.clips[0], played, null), got = partNotes(w.project.sections[0], w.trackId);
  expect(got.map((n) => n.pitch)).toEqual(LINE.map((l) => l.pitch));
  const late = got.map((n, i) => (n.start - 480) / 960 - LINE[i].at), short = got.map((n, i) => n.dur / 960 - LINE[i].long);
  console.log(`starts off by at most ${(Math.max(...late.map(Math.abs)) * 1000).toFixed(0)} ms, lengths by ${(Math.max(...short.map(Math.abs)) * 1000).toFixed(0)} ms`);
  for (const v of late) expect(Math.abs(v)).toBeLessThan(0.03);
  for (const v of short) expect(Math.abs(v)).toBeLessThan(0.05);
  expect(w).toMatchObject({ count: 8, outside: 0, repeats: false });
  // On an eighth, which is where they were meant to be.
  const q = writeMelody(p, p.clips[0], played, 240);
  expect(partNotes(q.project.sections[0], q.trackId).map((n) => n.start)).toEqual(LINE.map((l) => 480 + l.at * 960));
});
it('takes only what is heard, as it is heard', () => {
  const c = { offset: 1.2, length: 2, start: 0, pitch: -12, stretch: 1 }, p = song(c), moved = notes.map((n, i) => (i === 3 ? { ...n, shift: 2 } : n));
  expect(melodyOf(p, p.clips[0], SECONDS, moved, own).map((n) => n.pitch)).toEqual([52, 55, 55, 57]);
  const back = song({ reverse: true, start: 0 });
  expect(melodyOf(back, back.clips[0], SECONDS, notes, own).map((n) => n.pitch)).toEqual(LINE.map((l) => l.pitch).reverse());
  const slow = song({ stretch: 2, length: 9, start: 0 });
  melodyOf(slow, slow.clips[0], SECONDS, notes, own).forEach((n, i) => expect(Math.abs(n.tick / 960 - LINE[i].at * 2)).toBeLessThan(0.06));
});
it('says what had no place, and writes a section that comes round again once', () => {
  const p = song({}, { sections: [{ ...emptySection('A', 1), id: 'a', repeat: 2 }] }), w = writeMelody(p, p.clips[0], melodyOf(p, p.clips[0], SECONDS, notes, own), null);
  expect(layoutSong(p).segments.map((s) => s.start / 960)).toEqual([0, 2]);
  expect(w).toMatchObject({ count: 3, outside: 1, repeats: true });
  const far = song({ start: 480 * 400 });
  expect(writeMelody(far, far.clips[0], melodyOf(far, far.clips[0], SECONDS, notes, own), null).project).toBe(far);
});
it('makes a third and a fifth in the key', () => {
  expect([60, 62, 64, 65, 67, 69, 71].map((n) => harmonyOf(n, 2, C))).toEqual([64, 65, 67, 69, 71, 72, 74]);
  expect([60, 71].map((n) => harmonyOf(n, 4, C))).toEqual([67, 77]);
  expect(harmonyOf(60.2, -2, C)).toBeCloseTo(57.2);
  const p = song(), { project, clipId } = addHarmony(p, p.clips[0], SECONDS, notes, own, 2, 'Third above'), h = project.clips.find((c) => c.id === clipId)!;
  expect(project.clips).toHaveLength(2);
  expect(h).toMatchObject({ asset: 'a', start: 480, takes: null });
  expect(project.tracks.find((t) => t.id === h.trackId)).toMatchObject({ kind: 'audio', name: 'Third above' });
  // Sung again by the note editor, and heard with the same ear.
  const y = tuneNotes([x], curve, h.tune)[0], again = readCurve([y], SR), heard = foundNotes(again), at = centres(again, heard), want = [64, 65, 67, 69, 71, 72, 71, 67];
  const cents = LINE.map((l, i) => { const n = heard.find((k) => k.start < l.at + 0.2 && k.end > l.at + 0.2); return n ? (at.get(n.id)! - want[i] - l.off) * 100 : NaN; });
  console.log(`cents off: ${cents.map((v) => v.toFixed(0))}`);
  for (const v of cents) expect(Math.abs(v)).toBeLessThan(25);
});
it('follows the key of the section', () => {
  const p = song({ start: 0 }, { sections: [{ ...emptySection('A', 1), id: 'a' }, { ...emptySection('B', 1), id: 'b', key: { tonic: 4, mode: 'major' } }] }), { project, clipId } = addHarmony(p, p.clips[0], SECONDS, notes, own, 2, 'Third above');
  const h = project.clips.find((c) => c.id === clipId)!, to = h.tune.map((n) => Math.round(own.get(n.id)! + n.shift));
  // C D E F in C major, then G A G E in E major, where G, being between two notes, goes by the lower one.
  expect(to.slice(0, 4)).toEqual([64, 65, 67, 69]);
  expect(to[7]).toBe(68);
});
