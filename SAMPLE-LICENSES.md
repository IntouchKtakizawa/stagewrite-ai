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
