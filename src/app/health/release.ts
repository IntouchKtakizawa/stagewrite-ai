import { forgetSong } from '../../audio/clips/buffers';
import { tidyLong } from '../../audio/clips/long';
import { dropSounds } from '../../audio/instruments/sounds';
import { clearDropouts } from './store';

/** Another song is open: give back the memory that the sounds of the last one took. What skipped was that song too. */
export function releaseSong() { forgetSong(); dropSounds('asset:'); clearDropouts(); void tidyLong(); }
