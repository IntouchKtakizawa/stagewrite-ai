import { useMemo } from 'react';
import type { Project, Track } from '../../state/project';
import { noteTracks } from '../../state/schema';
import type { ScoreStaff } from './layout';
import { partBars, scoreBars, scoreKey, writtenOctave } from './model';

const hasNotes = (p: Project) => p.sections.some((s) => Object.values(s.notes).some((n) => n.length > 0));

/** The song as bars and staves, for the screen and for print. */
export function useScore(p: Project, flats: boolean, shown: { all: boolean; chords: 'auto' | 'on' | 'off'; track: Track | null }) {
  const { sections, timeSig, tonic, mode, tracks } = p;
  const key = useMemo(() => scoreKey({ tonic, mode }, flats), [tonic, mode, flats]);
  const bars = useMemo(() => scoreBars(sections, timeSig, key.fifths), [sections, timeSig, key]);
  // Decided when a song is opened: the slash staff should not vanish under the first note someone writes.
  // oxlint-disable-next-line react/exhaustive-deps
  const startedEmpty = useMemo(() => !hasNotes(p), [p.id]);
  const harmony = sections.some((s) => s.chords.length > 0);
  const trackId = shown.track?.id;
  const staves = useMemo((): ScoreStaff[] => {
    const written = noteTracks({ tracks }), visible = shown.all ? written : written.filter((t) => t.id === trackId);
    const out: ScoreStaff[] = visible.map((t) => ({
      id: t.id, name: t.name, kind: 'notes', clef: t.clef, octave: writtenOctave(t), bars: sections.flatMap((s) => partBars(s, t.id, timeSig, key)),
    }));
    if (!out.length || (harmony && (shown.chords === 'on' || (shown.chords === 'auto' && startedEmpty)))) out.push({ id: 'chords', name: 'Chords', kind: 'slash', clef: 'treble', octave: 0, bars: [] });
    return out;
  }, [tracks, sections, timeSig, key, shown.all, shown.chords, trackId, harmony, startedEmpty]);
  return { key, bars, staves, chordStaff: staves.some((s) => s.kind === 'slash') };
}
