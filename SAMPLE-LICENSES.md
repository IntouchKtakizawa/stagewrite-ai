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

The notice of the MIT licence, so that both readings are met:

FluidR3, Copyright (c) 2000-02 Frank Wen

Permission is hereby granted, free of charge, to any person obtaining a copy of this software and associated documentation files (the "Software"), to deal in the Software without restriction, including without limitation the rights to use, copy, modify, merge, publish, distribute, sublicense, and/or sell copies of the Software, and to permit persons to whom the Software is furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM, OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE SOFTWARE.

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
- Changes: They are the files of the `@teropa/drumkit` package, where they are stored as MP3; StageWrite did not change them further.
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
| Fingered bass | `bass-finger@1` | 236 | 12.9 MB | [Black And Blue Basses](https://github.com/sfzinstruments/karoryfer.black-and-blue-basses) | Karoryfer Lecolds | CC0-1.0 | `6e7d674cdb41` |
| Picked bass | `bass-pick@1` | 84 | 8.9 MB | [Black And Blue Basses](https://github.com/sfzinstruments/karoryfer.black-and-blue-basses) | Karoryfer Lecolds | CC0-1.0 | `6e7d674cdb41` |
| Upright bass | `bass-upright@1` | 169 | 8.6 MB | [Meatbass](https://github.com/sfzinstruments/karoryfer.meatbass) | Karoryfer Lecolds, played by D. Smolken, recorded by Ludwik Zamenhof | CC0-1.0 | `ac9e859564bd` |
| Bassoon | `bassoon@1` | 53 | 3.5 MB | [VSCO 2 Community Edition](https://github.com/sgossner/VSCO-2-CE) | Versilian Studios, recorded by Sam Gossner and Simon Dalzell | CC0-1.0 | `52ceb8232052` |
| Celesta | `celesta@1` | 25 | 4.8 MB | [Celeste Samples (Freesound pack 6166)](https://freesound.org/people/stamperadam/packs/6166/) | stamperadam | CC0-1.0 | `6166` |
| Solo cello | `cello@1` | 133 | 9.6 MB | [Bigcat cello](https://github.com/sfzinstruments/karoryfer-bigcat.cello) | Karoryfer Samples and bigcat, played by Kamila Borowiak | CC0-1.0 | `6fd75fbfc1db` |
| Clarinet | `clarinet@1` | 55 | 6.7 MB | [VSCO 2 Community Edition](https://github.com/sgossner/VSCO-2-CE) | Versilian Studios, recorded by Sam Gossner and Simon Dalzell | CC0-1.0 | `52ceb8232052` |
| Double bass, bowed | `contrabass@1` | 82 | 5.1 MB | [VSCO 2 Community Edition](https://github.com/sgossner/VSCO-2-CE) | Versilian Studios, recorded by Sam Gossner and Simon Dalzell | CC0-1.0 | `52ceb8232052` |
| Crotales | `crotales@1` | 18 | 3.6 MB | [University of Iowa Musical Instrument Samples: Crotales](https://theremin.music.uiowa.edu/MIS.html) | Lawrence Fritts, Electronic Music Studios, University of Iowa | Iowa MIS | `pre-2012` |
| Flute | `flute@1` | 45 | 2.8 MB | [VSCO 2 Community Edition](https://github.com/sgossner/VSCO-2-CE) | Versilian Studios, recorded by Sam Gossner and Simon Dalzell | CC0-1.0 | `52ceb8232052` |
| French horn | `french-horn@1` | 47 | 3.1 MB | [VSCO 2 Community Edition](https://github.com/sgossner/VSCO-2-CE) | Versilian Studios, recorded by Sam Gossner and Simon Dalzell | CC0-1.0 | `52ceb8232052` |
| Glockenspiel | `glockenspiel@1` | 42 | 6.4 MB | [University of Iowa Musical Instrument Samples: Bells, plastic mallets](https://theremin.music.uiowa.edu/MIS.html) | Lawrence Fritts, Electronic Music Studios, University of Iowa | Iowa MIS | `pre-2012` |
| Concert grand | `grand-salamander@1` | 198 | 33.1 MB | [Salamander Grand Piano V3](https://rytmenpinne.wordpress.com/sounds-and-such/salamander-grandpiano/) | Alexander Holm | Public domain | `3382bf9496bb` |
| Hollowbody electric guitar | `guitar-electric@1` | 215 | 12.9 MB | [Black And Green Guitars](https://github.com/sfzinstruments/karoryfer.black-and-green-guitars) | Karoryfer Lecolds | CC0-1.0 | `b3b3249d37dc` |
| Flat-top steel guitar | `guitar-flattop@1` | 13 | 1.0 MB | [Martin HD28 of the Discord SFZ GM Bank](https://github.com/sfzinstruments/Discord-SFZ-GM-Bank) | Jeff Learman | CC0-1.0 | `7a9c478fe331` |
| Jazz guitar | `guitar-jazz@1` | 184 | 9.1 MB | [Shinyguitar](https://github.com/sfzinstruments/karoryfer.shinyguitar) | Karoryfer Lecolds, played by D. Smolken | CC0-1.0 | `57243cca8527` |
| Classical guitar | `guitar-nylon@1` | 90 | 8.8 MB | [University of Iowa Musical Instrument Samples: guitar](https://theremin.music.uiowa.edu/MISguitar.html) | Lawrence Fritts, played by Brian Penkrot | Iowa MIS | `2011-12-11` |
| Steel-string archtop | `guitar-steel@1` | 184 | 14.0 MB | [Shinyguitar](https://github.com/sfzinstruments/karoryfer.shinyguitar) | Karoryfer Lecolds, played by D. Smolken | CC0-1.0 | `57243cca8527` |
| Hand chimes | `hand-chimes@1` | 19 | 3.7 MB | [Versilian Community Sample Library: Hand Chimes](https://github.com/sgossner/VCSL) | Versilian Studios | CC0-1.0 | `7f9e4b50cf48` |
| Concert harp | `harp@1` | 45 | 8.5 MB | [Versilian Community Sample Library: Concert Harp](https://github.com/sgossner/VCSL) | Versilian Studios | CC0-1.0 | `7f9e4b50cf48` |
| Harpsichord | `harpsichord@1` | 57 | 7.1 MB | [Versilian Community Sample Library: Harpsichord, English](https://github.com/sgossner/VCSL) | Versilian Studios | CC0-1.0 | `7f9e4b50cf48` |
| Kalimba | `kalimba@1` | 18 | 2.0 MB | [Versilian Community Sample Library: Kalimba, Tanzania](https://github.com/sgossner/VCSL) | Versilian Studios | CC0-1.0 | `7f9e4b50cf48` |
| Brush kit | `kit-brush@1` | 96 | 8.4 MB | [Big Rusty Drums](https://github.com/sfzinstruments/karoryfer.big-rusty-drums) | Karoryfer Samples | CC0-1.0 | `f07ce00df34a` |
| Studio kit | `kit-virtuosity@1` | 171 | 16.1 MB | [Virtuosity Drums](https://github.com/sfzinstruments/virtuosity_drums) | Austin McMahon, Virtuosity Musical Instruments | CC0-1.0 | `9f04cf9a7345` |
| Marimba | `marimba@1` | 63 | 2.6 MB | [University of Iowa Musical Instrument Samples: Marimba, yarn mallets](https://theremin.music.uiowa.edu/MIS.html) | Lawrence Fritts, Electronic Music Studios, University of Iowa | Iowa MIS | `pre-2012` |
| Oboe | `oboe@1` | 53 | 3.8 MB | [VSCO 2 Community Edition](https://github.com/sgossner/VSCO-2-CE) | Versilian Studios, recorded by Sam Gossner and Simon Dalzell | CC0-1.0 | `52ceb8232052` |
| Drawbar organ (emulated) | `organ-drawbar@1` | 16 | 2.0 MB | [FreePats Drawbar Organ Emulation](https://freepats.zenvoid.org/Organ/electric-organ.html) | Roberto, for the FreePats project | CC0-1.0 | `2019-07-12` |
| Pipe organ | `organ-pipe@1` | 42 | 8.0 MB | [Versilian Community Sample Library: Pipe Organ](https://github.com/sgossner/VCSL) | Simon Dalzell and Versilian Studios | CC0-1.0 | `7f9e4b50cf48` |
| Hand percussion | `percussion@1` | 135 | 5.4 MB | [Virtuosity Drums](https://github.com/sfzinstruments/virtuosity_drums) | Virtuosity Musical Instruments | CC0-1.0 | `9f04cf9a7345` |
| Soft piano | `piano-soft@1` | 23 | 4.0 MB | [Osiris Piano](https://github.com/sfzinstruments/Osiris_Piano) | Versilian Studios and Karoryfer Lecolds | CC0-1.0 | `18c6afccb60c` |
| Upright piano | `piano-upright@1` | 72 | 11.1 MB | [Versilian Community Sample Library: Upright Piano, Knight](https://github.com/sgossner/VCSL) | Simon Dalzell and Versilian Studios | CC0-1.0 | `7f9e4b50cf48` |
| Alto saxophone | `sax-alto@1` | 44 | 8.0 MB | [Weresax](https://github.com/sfzinstruments/karoryfer.weresax) | Karoryfer Samples | CC0-1.0 | `a4d756b21d2a` |
| String section | `string-section@1` | 173 | 19.1 MB | [VSCO 2 Community Edition](https://github.com/sgossner/VSCO-2-CE) | Versilian Studios, recorded by Sam Gossner and Simon Dalzell | CC0-1.0 | `52ceb8232052` |
| Timpani | `timpani@1` | 35 | 2.9 MB | [Versilian Community Sample Library](https://github.com/sgossner/VCSL) | Versilian Studios | CC0-1.0 | `7f9e4b50cf48` |
| Trombone | `trombone@1` | 59 | 5.0 MB | [VSCO 2 Community Edition](https://github.com/sgossner/VSCO-2-CE) | Versilian Studios, recorded by Sam Gossner and Simon Dalzell | CC0-1.0 | `52ceb8232052` |
| Trumpet | `trumpet@1` | 66 | 3.8 MB | [VSCO 2 Community Edition](https://github.com/sgossner/VSCO-2-CE) | Versilian Studios, recorded by Sam Gossner and Simon Dalzell | CC0-1.0 | `52ceb8232052` |
| Tuba | `tuba@1` | 39 | 2.2 MB | [VSCO 2 Community Edition](https://github.com/sgossner/VSCO-2-CE) | Versilian Studios, recorded by Sam Gossner and Simon Dalzell | CC0-1.0 | `52ceb8232052` |
| Tubular bells | `tubular-bells@1` | 22 | 5.3 MB | [Versilian Community Sample Library: Tubular Bells 2](https://github.com/sgossner/VCSL) | Versilian Studios | CC0-1.0 | `7f9e4b50cf48` |
| Tenor ukulele | `ukulele@1` | 14 | 1.1 MB | [FreePats Ukulele 1](https://github.com/freepats/ukulele1) | Mateusz Dąbrowski | CC0-1.0 | `86d345f6f7b7` |
| Vibraphone | `vibraphone@1` | 31 | 3.9 MB | [University of Iowa Musical Instrument Samples: Vibraphone, sustained](https://theremin.music.uiowa.edu/MIS.html) | Lawrence Fritts, Electronic Music Studios, University of Iowa | Iowa MIS | `pre-2012` |
| Viola section | `viola-section@1` | 72 | 4.8 MB | [VSCO 2 Community Edition](https://github.com/sgossner/VSCO-2-CE) | Versilian Studios, recorded by Sam Gossner and Simon Dalzell | CC0-1.0 | `52ceb8232052` |
| Solo violin | `violin@1` | 128 | 11.0 MB | [VSCO 2 Community Edition](https://github.com/sgossner/VSCO-2-CE) | Versilian Studios, recorded by Sam Gossner and Simon Dalzell | CC0-1.0 | `52ceb8232052` |
| Wurlitzer EP203W | `wurly-ep200@1` | 43 | 4.7 MB | [Wurlitzer EP200 Electric Piano v1.1](https://github.com/sfzinstruments/GregSullivan.E-Pianos) | Greg Sullivan | [CC-BY-3.0](https://creativecommons.org/licenses/by/3.0/) | `8c3e581acda3` |
| Xylophone | `xylophone@1` | 45 | 1.8 MB | [University of Iowa Musical Instrument Samples: Xylophone, hard rubber mallets](https://theremin.music.uiowa.edu/MIS.html) | Lawrence Fritts, Electronic Music Studios, University of Iowa | Iowa MIS | `pre-2012` |

What was changed, and the credit that goes with a song:

- Fingered bass: The black bass at every third key, two of four takes, tuned, shortened, evened out and stored as 16-bit FLAC.
- Picked bass: The blue bass at every third key, up to four takes, tuned, shortened, evened out and stored as 16-bit FLAC.
- Upright bass: The plucked notes, up to four takes, tuned, shortened, evened out and stored as 16-bit FLAC.
- Bassoon: One of two microphones. Shortened, tuned and evened out. Long notes are blended into themselves so that they can be held. Stored as FLAC with 14 bits. Credit: `VSCO 2 Community Edition by Versilian Studios`
- Celesta: Tuned, evened out and stored as 16-bit FLAC. Credit: `Celesta by stamperadam on Freesound`
- Solo cello: Down bows in three of four loudnesses. Shortened, tuned and evened out. Long notes are blended into themselves so that they can be held. Stored as FLAC with 14 bits. Credit: `Bigcat cello by Karoryfer Samples and bigcat`
- Clarinet: One of two microphones. Shortened, tuned and evened out. Long notes are blended into themselves so that they can be held. Stored as FLAC with 14 bits. Credit: `VSCO 2 Community Edition by Versilian Studios`
- Double bass, bowed: The stronger of two microphones. Shortened, tuned and evened out. Long notes are blended into themselves so that they can be held. Stored as FLAC with 14 bits. Credit: `VSCO 2 Community Edition by Versilian Studios`
- Crotales: Every third key, tuned, cut after nine seconds, in mono, evened out and stored as 16-bit FLAC. Credit: `Crotales from the University of Iowa Electronic Music Studios`
- Flute: One of two microphones. Shortened, tuned and evened out. Long notes are blended into themselves so that they can be held. Stored as FLAC with 14 bits. Credit: `VSCO 2 Community Edition by Versilian Studios`
- French horn: One of two microphones. Shortened, tuned and evened out. Long notes are blended into themselves so that they can be held. Stored as FLAC with 14 bits. Credit: `VSCO 2 Community Edition by Versilian Studios`
- Glockenspiel: Every third key cut out of runs, tuned, cut after five seconds, in mono, evened out and stored as 16-bit FLAC. Credit: `Orchestra bells from the University of Iowa Electronic Music Studios`
- Concert grand: Five of sixteen loudnesses, shortened, evened out and stored as 16-bit FLAC. The files come from the copy at github.com/sfzinstruments/SalamanderGrandPiano, which still carries the older CC BY 3.0 text; the maker declared the recordings public domain on 4 March 2022. Credit: `Salamander Grand Piano by Alexander Holm`
- Hollowbody electric guitar: The black guitar at every third key, up to four takes, tuned, evened out and stored as 16-bit FLAC.
- Flat-top steel guitar: Tuned, evened out, faded at the end in place of a loop, and stored as 16-bit FLAC.
- Jazz guitar: The sound of the pickup: three of four loudnesses and up to three of four takes, tuned, shortened, evened out and stored as 16-bit FLAC.
- Classical guitar: Single notes cut from longer takes, every second fret, tuned, shortened, evened out and stored as 16-bit FLAC. Credit: `University of Iowa Electronic Music Studios`
- Steel-string archtop: The sound of the microphone: three of four loudnesses and up to three of four takes, tuned, shortened, evened out and stored as 16-bit FLAC.
- Hand chimes: Tuned, shortened, evened out and stored as 16-bit FLAC. Credit: `Hand chimes from the Versilian Community Sample Library`
- Concert harp: Tuned, shortened, evened out and stored as 16-bit FLAC. Credit: `Concert harp from the Versilian Community Sample Library`
- Harpsichord: Tuned, shortened, evened out and stored as 16-bit FLAC. Credit: `Harpsichord from the Versilian Community Sample Library`
- Kalimba: Tuned to equal temperament, evened out and stored as 16-bit FLAC. Credit: `Kalimba from the Versilian Community Sample Library`
- Brush kit: The brushes from the pair of microphones above the kit. Shortened, evened out and stored as FLAC with 14 bits. Credit: `Big Rusty Drums by Karoryfer Samples`
- Studio kit: The middle pair of microphones. Strokes grouped by loudness, shortened, evened out and stored as FLAC with 14 bits. Credit: `Virtuosity Drums, played by Austin McMahon`
- Marimba: Every third key cut out of runs, tuned, evened out and stored as 16-bit FLAC. Credit: `Marimba from the University of Iowa Electronic Music Studios`
- Oboe: The stronger of two microphones. Shortened, tuned and evened out. Long notes are blended into themselves so that they can be held. Stored as FLAC with 14 bits. Credit: `VSCO 2 Community Edition by Versilian Studios`
- Drawbar organ (emulated): Evened out and stored as 16-bit FLAC. Credit: `Drawbar organ emulation by Roberto for FreePats, made with setBfree`
- Pipe organ: Looped, evened out and stored as 16-bit FLAC. Credit: `Pipe organ sampled by Simon Dalzell of Ivy Audio for Versilian Studios`
- Hand percussion: The middle pair of microphones, and the pair above the kit for the timbales, wood blocks and cuica. Shortened, evened out and stored as FLAC with 14 bits. Credit: `Percussion of Virtuosity Drums`
- Soft piano: One of three pairs of microphones, the harder of two strengths and half of the white keys, shortened, evened out and stored as 16-bit FLAC. Credit: `Osiris Piano by Versilian Studios and Karoryfer Lecolds`
- Upright piano: Every other recorded key, shortened, evened out and stored as 16-bit FLAC. Credit: `Upright piano sampled by Simon Dalzell for Versilian Studios`
- Alto saxophone: The condenser microphone of the alto, every third key. Shortened, tuned and evened out. Long notes are blended into themselves so that they can be held. Stored as FLAC with 14 bits. Credit: `Weresax by Karoryfer Samples`
- String section: Four instruments put together on one keyboard. Shortened, tuned and evened out. Long notes are blended into themselves so that they can be held. Stored as FLAC with 14 bits. Credit: `VSCO 2 Community Edition by Versilian Studios`
- Timpani: The first set of timpani. Shortened, tuned and evened out. Rolls are blended into themselves so that they can be held. Stored as FLAC with 14 bits. Credit: `Versilian Community Sample Library`
- Trombone: The stronger of two microphones. Shortened, tuned and evened out. Long notes are blended into themselves so that they can be held. Stored as FLAC with 14 bits. Credit: `VSCO 2 Community Edition by Versilian Studios`
- Trumpet: One of two microphones. Shortened, tuned and evened out. Long notes are blended into themselves so that they can be held. Stored as FLAC with 14 bits. Credit: `VSCO 2 Community Edition by Versilian Studios`
- Tuba: The stronger of two microphones. Shortened, tuned and evened out. Long notes are blended into themselves so that they can be held. Stored as FLAC with 14 bits. Credit: `VSCO 2 Community Edition by Versilian Studios`
- Tubular bells: Tuned by their strike note, cut after ten seconds, in mono, evened out and stored as 16-bit FLAC. Credit: `Tubular bells from the Versilian Community Sample Library`
- Tenor ukulele: Tuned, evened out and stored as 16-bit FLAC at 44.1 kHz.
- Vibraphone: Every fourth key cut out of runs, tuned, cut after five and a half seconds, in mono, evened out and stored as 16-bit FLAC. Credit: `Vibraphone from the University of Iowa Electronic Music Studios`
- Viola section: One of two microphones. Shortened, tuned and evened out. Long notes are blended into themselves so that they can be held. Stored as FLAC with 14 bits. Credit: `VSCO 2 Community Edition by Versilian Studios`
- Solo violin: One of two microphones. Shortened, tuned and evened out. Long notes are blended into themselves so that they can be held. Stored as FLAC with 14 bits. Credit: `VSCO 2 Community Edition by Versilian Studios`
- Wurlitzer EP203W: Tuned, evened out, and its endings drawn from the loops of its maker, falling as the recordings fall. Stored as 16-bit FLAC. Credit: `Wurlitzer EP203W by Greg Sullivan (sullivang.net), CC BY 3.0`
- Xylophone: Every third key cut out of runs, tuned, evened out and stored as 16-bit FLAC. Credit: `Xylophone from the University of Iowa Electronic Music Studios`

<!-- library:end -->
