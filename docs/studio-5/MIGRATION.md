# From version 4 to version 5

Nobody has to do anything. Songs of versions 2, 3 and 4 open as they are and sound the same.

## What happens to a song

1. A song keeps the format of version 4 until it holds something that version 4 would lose. Most songs never change format.
2. At the first change that needs the new format, the song as it was is kept as a version of its own, "The last version that StageWrite 4 can open". It is in the version history and is only ever removed by the user.
3. "Copy for version 4" in Projects, or in the version history, saves a package that version 4 opens. It lists what the copy leaves out before it is made.
4. Version 4 does not open a song in the new format and does not change it. It says that it cannot read the song and leaves it on the disk.

Songs stay in the browser they were made in. Nothing is uploaded.

## What needs the new format

- deleted chords, bass or drums, which come back muted
- the order of the channels
- folders, icons and hidden tracks
- project notes
- how the song was generated, which is needed to write one part anew (`recipe`, from 5.1.0-beta.1)
- gradual tempo changes
- input level and polarity of channels
- the pan of chords, bass and drums
- macro knobs
- compressors that follow only the kick of a kit, which then follow all of it
- effects that are new in version 5
- bent automation curves
- rolls and triplets in drum patterns
- timing, pitch and pan of single drum steps
- drum blocks that begin in the middle of their pattern
- arpeggiators
- instruments made of several recordings, which play a plain sound instead
- instruments that are new in version 5, which play a plain sound instead
- recorded instruments and drums, which play a synthesised or an older sound instead
- how the beats of a bar are grouped
- key changes
- beats of single sections
- pedal, wheel and pitch bend
- how far pitch bend goes
- colours of sections
- recordings put together from parts of several takes
- hits that were marked in recordings
- recordings stretched as drums or as a voice, which sound a little different
- kept or moved formants of recordings
- breaths that were turned down

## What sounds different on purpose

- The first beat of an exported file is as loud as the others. Versions 3 and 4 made it up to 8 dB too quiet, because the browser's compressor on the master needs 0.2 s to settle.
- A recording that is stretched or tuned keeps a hit at its very start. It was all but lost before.
- "Normalise" in the export dialog brings the true peak to -1 dB.
- Songs in odd eighth metres without beat groups have quieter clicks between the main beats.

Everything else is held to the same samples by `tests/audio/legacy.spec.ts`.

## Links and tabs

A shared link carries the new parts of a song. A page of version 4 that is still in somebody's browser cache opens such a link without them and does not say so; version 4 cannot be changed from here. A page of version 4 that is still open in another tab does not overwrite a song that version 5 has changed.

## Going back

If version 5 had to be withdrawn, songs without new parts would open in version 4 at once. For the others there is the kept version, and the copy, which has to be made while version 5 is there.
