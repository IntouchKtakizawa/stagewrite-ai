// How the score is shown on this device. Never part of the song.
import { useSyncExternalStore } from 'react';

export interface ScorePrefs {
  /** Show every track, or only the selected one. */
  all: boolean;
  /** The slash staff for the harmony. 'auto' shows it while the song has no written notes. */
  chords: 'auto' | 'on' | 'off';
  size: 'small' | 'normal' | 'large';
  tempo: boolean;
  /** Print the title and composer above the music. */
  header: boolean;
  composer: string;
}
const KEY = 'sw3:score';
const DEFAULTS: ScorePrefs = { all: true, chords: 'auto', size: 'normal', tempo: true, header: true, composer: '' };

function restore(): ScorePrefs {
  try {
    const x = JSON.parse(localStorage.getItem(KEY) ?? '{}') as Partial<Record<keyof ScorePrefs, unknown>>;
    return {
      all: x.all !== false, tempo: x.tempo !== false, header: x.header !== false,
      chords: x.chords === 'on' || x.chords === 'off' ? x.chords : 'auto',
      size: x.size === 'small' || x.size === 'large' ? x.size : 'normal',
      composer: typeof x.composer === 'string' ? x.composer.slice(0, 80) : '',
    };
  } catch { return DEFAULTS; }
}

let prefs = restore();
const listeners = new Set<() => void>();
export function setPrefs(patch: Partial<ScorePrefs>) {
  prefs = { ...prefs, ...patch };
  try { localStorage.setItem(KEY, JSON.stringify(prefs)); } catch { /* the choice still holds until the page closes */ }
  listeners.forEach((l) => l());
}
const subscribe = (l: () => void) => { listeners.add(l); return () => { listeners.delete(l); }; };
export const usePrefs = () => useSyncExternalStore(subscribe, () => prefs);
