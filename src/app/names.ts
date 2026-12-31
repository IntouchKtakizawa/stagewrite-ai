import { useMemo } from 'react';
import { namesIn } from '../state/keys';
import { useStudio } from './studio';

/** The key of the open section, and how its notes and chords are written. */
export function useNames() {
  const { project: { tonic, mode }, section, flats, spell } = useStudio(), own = section?.key;
  return useMemo(() => namesIn({ tonic, mode }, { key: own }, { flats, spell }), [tonic, mode, own, flats, spell]);
}
