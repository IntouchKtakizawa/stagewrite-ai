import { forgetSong } from '../../audio/clips/buffers';
import { dropSounds } from '../../audio/instruments/sounds';

/** Another song is open: give back the memory that the sounds of the last one took. */
export function releaseSong() { forgetSong(); dropSounds('asset:'); }
