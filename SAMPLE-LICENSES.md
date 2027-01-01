# Sample credits and licences

StageWrite bundles a deliberately small sample set so instruments can be loaded lazily and used offline after the site has loaded. No samples were taken from commercial music software.

## Piano, electric bass, and guitars

Files under `public/samples/piano`, `public/samples/bass`, and `public/samples/guitar` (including the `nylon`, `clean`, `jazz`, `overdrive`, and `distortion` preset folders) are selected notes rendered from the FluidR3 GM SoundFont by the MIDI.js Soundfonts project.

- Source: https://github.com/gleitz/midi-js-soundfonts
- SoundFont: FluidR3 GM by Frank Wen
- Licence named by the source project: Creative Commons Attribution 3.0 United States (CC BY 3.0 US)
- Licence text: https://creativecommons.org/licenses/by/3.0/us/
- A second statement disagrees: Frank Wen released FluidR3 under the MIT licence, as recorded at https://ftp.osuosl.org/pub/musescore/soundfont/MuseScore_General/MuseScore_General_License.md

Until that is settled, StageWrite treats the files as CC BY 3.0 US, which is the more careful reading, and suggests a credit.

## Ukulele

Files under `public/samples/ukulele` (re-encoded from FLAC to AAC) are selected recordings from FreePats `ukulele1`, recorded by Mateusz Dąbrowski from a Flight Fireball tenor ukulele.

- Source: https://github.com/freepats/ukulele1
- Licence: CC0 1.0 Universal
- Licence text: https://creativecommons.org/publicdomain/zero/1.0/

## Drum kit

Files under `public/samples/drums`, including the added snare and hi-hat articulations, come from the `@teropa/drumkit` Web Audio sample set. Its README attributes the kick, snare, and closed hi-hat to DWSD's Deep House Drum Kit under Creative Commons Attribution, and the remaining cymbal/tom samples to CC0 sources. Which file comes from which sound was not checked one by one.

- Source: https://github.com/teropa/drumkit
- Detailed sample credits: https://github.com/teropa/drumkit#license
- DWSD's pack: https://freesound.org/people/DWSD/packs/11575/ (the sounds opened there are under CC BY 3.0, https://creativecommons.org/licenses/by/3.0/)
- Code licence: MIT
- Sample licences: CC BY and CC0 as listed by the source project

## Credits in released songs

These are facts about the recordings, not legal advice. CC BY asks for a credit where the recordings are shared, and the sources above do not say how that applies to a finished song that plays them. The export window lists the recordings that a song uses and suggests these lines:

- Piano, electric bass and guitars: `Contains sounds from FluidR3 GM by Frank Wen, CC BY 3.0 US, https://creativecommons.org/licenses/by/3.0/us/`
- Kick, snare and closed hi-hat of the recorded drum kit: `Contains drum sounds by DWSD (Deep House Drum Kit), CC BY 3.0, https://freesound.org/people/DWSD/packs/11575/`
- Ukulele, and the remaining cymbals and toms: CC0, which asks for no credit.

All other instruments, kits and starter sounds are made by the app's own code. The list in the app is in `src/features/io/credits.ts`; change both together.

These assets may be redistributed under their respective terms. Keep this file with redistributed copies of StageWrite AI.

## Recorded electric piano

Samples are from jRhodes3d - https://github.com/sfzinstruments/jlearman.jRhodes3d

The 65 files under `public/samples/epiano` are the mono files of jRhodes3c, the smaller edition of the same recordings of a 1977 electric piano, by Jeffrey Learman.

- Source: https://github.com/sfzinstruments/jlearman.jRhodes3c, folder `jRhodes3c-looped-flac-sfz`
- Commit: `a61459a0cbf9c8f20d269b68693c656ff352de78`
- Licence: Creative Commons Attribution 4.0 International (CC BY 4.0), https://creativecommons.org/licenses/by/4.0/
- Songs: the author lets artists use the sounds in their works in any way, as with a real instrument. The credit belongs to StageWrite, which passes the samples on, and not to a song that is played with them. It is shown in the app under Settings, About, and in `public/licences.txt`.
- Changed: silence before the first sound cut off, resampled from 44.1 to 32 kHz, reduced from 16 to 14 bits, encoded as FLAC again. The dying away up to the loop was taken out of the files, and the app gives it back while it plays. The author's loops were replaced by longer ones, blended at the seam. Low notes that sink in pitch as they die were evened out. A high note without a loop ends with a fade. Tuning and level are corrected by the app. The key and velocity ranges are those of the author's `_jRhodes-mono-looped.sfz`.

## Recorded clean guitar

The 13 files under `public/samples/guitar-electric` are from "Electric Guitar FSBS (clean)" of the FreePats project, bridge pickup, small edition of 2026-08-07.

- Source: https://freepats.zenvoid.org/ElectricGuitar/clean-electric-guitar.html
- Archive: `EGuitarFSBS-clean bridge small SFZ+FLAC-20260807.7z`, SHA-256 `07c8cdf94dc9b4875ff6c43e51440d84f939a45530060c0761093a56d4a1f032`. FreePats publishes this archive and no commit.
- Licence: CC0 1.0 Universal, https://creativecommons.org/publicdomain/zero/1.0/
- Changed: shortened to five seconds or less, with new loops or a fade at the end, low notes that sink in pitch as they die evened out, resampled from 44.1 to 32 kHz, reduced from 16 to 14 bits, encoded as FLAC again. The dying away up to the loop is given back by the app. Tuning and level are corrected by the app.

## Recorded acoustic kit

The 16 files under `public/samples/drums-acoustic` are from Virtuosity Drums, played by Austin McMahon and recorded at Virtuosity Musical Instruments, Boston.

- Source: https://github.com/sfzinstruments/virtuosity_drums, folders `Samples/mid/kick`, `snare` and `hh`
- Commit: `9f04cf9a734527edfbb0a4eee1f674e45bbf71bc`
- Licence: CC0 1.0 Universal
- Changed: silence before the hit and after the sound cut off, ends faded, reduced from 24 to 16 bits (single hits to 14), the kick also to mono and 32 kHz, encoded as FLAC again. The recordings of one drum keep their levels against each other in the files.

Toms, cymbals, tambourine and cowbell of this kit are made by the app's own code and are not recordings.

## Recorded claps and shaker

The 20 files under `public/samples/percussion` are from the Versilian Community Sample Library (VCSL) by Versilian Studios.

- Source: https://github.com/sgossner/VCSL, folders `Idiophones/Struck Idiophones/Claps` and `Shaker, Small`
- Commit: `7f9e4b50cf48d03092cbcb8091c77bc67cd81409`
- Licence: CC0 1.0 Universal
- Changed: silence cut off, ends faded, raised in level, reduced from 16 to 14 bits, encoded as FLAC.

All files of these four instruments were made by `scripts/make-recorded.mjs`, which can be run again on the files of their authors.

<!-- library:start -->
## Instrument library

Written by `scripts/library/credits.mjs` from `src/audio/library/sets`. The exact files that were taken, with their SHA-256, are in `scripts/library/sources`. Every recording was cut, evened out in loudness and stored as 16-bit FLAC by `scripts/library/build.mjs`.

| Instrument | Folder in `public/samples/lib` | Recordings | Size | Source | Author | Licence | Version |
| --- | --- | --- | --- | --- | --- | --- | --- |
| Concert grand | `grand-salamander@1` | 198 | 33.1 MB | [Salamander Grand Piano V3](https://rytmenpinne.wordpress.com/sounds-and-such/salamander-grandpiano/) | Alexander Holm | Public domain | `3382bf9496bb` |

What was changed, and the credit that goes with a song:

- Concert grand: Five of sixteen loudnesses, shortened, evened out and stored as 16-bit FLAC. Credit: `Salamander Grand Piano by Alexander Holm`

<!-- library:end -->
