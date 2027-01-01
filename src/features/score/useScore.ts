import { useMemo } from 'react';
import type { Project, Track } from '../../state/project';
import { noteTracks } from '../../state/schema';
import type { ScoreStaff } from './layout';
import { partBars, scoreBars, sectionScoreKey, tempoMarks, writtenOctave } from './model';

const hasNotes = (p: Project) => p.sections.some((s) => Object.values(s.notes).some((n) => n.length > 0));

/** The song as bars and staves, for the screen and for print. `forced` writes every key with the same kind of accidentals. */
export function useScore(p: Project, flats: boolean, forced: boolean, shown: { all: boolean; chords: 'auto' | 'on' | 'off'; track: Track | null }) {
  const { sections, timeSig, tonic, mode, tracks } = p;
  const keys = useMemo(() => sections.map((s) => sectionScoreKey({ tonic, mode }, s, flats, forced)), [sections, tonic, mode, flats, forced]);
  // oxlint-disable-next-line react/exhaustive-deps
  const tempi = useMemo(() => tempoMarks(p), [sections, timeSig, p.bpm, p.tempo]);
  const bars = useMemo(() => scoreBars(sections, timeSig, keys.map((k) => k.fifths), tempi), [sections, timeSig, keys, tempi]);
  // Decided when a song is opened: the slash staff should not vanish under the first note someone writes.
  // oxlint-disable-next-line react/exhaustive-deps
  const startedEmpty = useMemo(() => !hasNotes(p), [p.id]);
  const harmony = sections.some((s) => s.chords.length > 0);
  const trackId = shown.track?.id;
  const staves = useMemo((): ScoreStaff[] => {
    const written = noteTracks({ tracks }), visible = shown.all ? written : written.filter((t) => t.id === trackId);
    const out: ScoreStaff[] = visible.map((t) => ({
      id: t.id, name: t.name, kind: 'notes', clef: t.clef, octave: writtenOctave(t), bars: sections.flatMap((s, i) => partBars(s, t.id, timeSig, keys[i])),
    }));
    if (!out.length || (harmony && (shown.chords === 'on' || (shown.chords === 'auto' && startedEmpty)))) out.push({ id: 'chords', name: 'Chords', kind: 'slash', clef: 'treble', octave: 0, bars: [] });
    return out;
  }, [tracks, sections, timeSig, keys, shown.all, shown.chords, trackId, harmony, startedEmpty]);
  return { keys, bars, staves, chordStaff: staves.some((s) => s.kind === 'slash') };
}
