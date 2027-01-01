# Known limits

What a browser cannot do, what was left out, and what was never tried. The state of each single feature is in [FEATURES.md](FEATURES.md).

## Set by browsers

- **Plugins**: VST3, AU and AAX cannot run in a web page. The effects and instruments are the app's own, and it takes Web Audio Modules only as [PLUGINS.md](../studio-4/PLUGINS.md) describes.
- **Delay while monitoring**: a browser adds delay of its own, which differs between computers. The app measures it and shifts recordings back, but it cannot take it away from what is heard. Direct monitoring on the interface is better.
- **Inputs**: one device at a time, two inputs of it at most.
- **Load**: browsers do not say how busy the sound engine is. The app only notices that playback skipped.
- **iPhone and iPad**: no MIDI keyboards, and the system may stop the sound when the screen locks.
- **Storage**: songs live in the browser. Clearing the site's data deletes them, and a browser may do so itself when the disk is full. Packages and the copy in a folder are the backup. There is no cloud copy.

## Left out

- MP3 export. No browser makes MP3, and an encoder would be a new dependency. FLAC, WAV, AAC and Opus are there, where the browser can make them.
- Exchange with other studios as a DAWproject file, compressed SoundFonts (SF3), folders in folders, parallel effect chains.
- A generated drummer that follows a song, a launcher for loops, and stutter effects to perform with.
- Editing inside the spectrum, and turning recorded chords into notes.
- Automation of mute, bypass and instrument knobs. For a filter sweep the automation list offers a Filter effect.
- Parts for transposing instruments (horn, trumpet, clarinet) and the alto and tenor clefs.
- MIDI brought into the open song. It opens as a new one.

## Worth knowing

- The microphone stays open after a recording stops, so that the next take begins at once. The browser shows its sign until R on the track is switched off, another song is opened, or the page is closed. Nothing is kept or sent in the meantime, except that "Keep what was just played", where it is switched on, holds the last seconds in memory.
- "Follow the kick" on a compressor listens to the low end of the whole kit. The chip kit has none, so nothing ducks. It was measured in exports only.
- Pulling the bars or repeats of a middle section down and up again in one drag can leave later recordings at the end of that section. Undo puts them back.
- MIDI and MusicXML files were read back only by the app itself, not by other programs.
- A synth's own cutoff and envelope cannot be automated, only a Filter effect after it.
- A song holds up to 64 tracks. How many play without skipping depends on the computer and on their effects, see [BENCHMARKS.md](BENCHMARKS.md). Freezing tracks helps.
- Copied and moved regions leave their automation behind. Cutting out or inserting time takes it along.
- "Keep formants" helps up to about A3.
- Grooves, starter favourites, the reference track and the state of automation recording stay on the device and are no part of a song.
- The starter loops are written in 4/4 and are cut to fit other metres.
- Noise reduction learns a noise on tracks only, not on buses or the master.
- Of a SoundFont, vibrato, filter envelopes and modulators are not played.
- When takes were cut short by a crash, they return to their place only in the song that is open at the start. The others are in My Sounds.
- **Instrumental and vocals.** The app guesses which tracks are voices from names, effects and recordings, and the export window lets the user correct it. A voice and a guitar on one track cannot be taken apart. With the classic master, or effects on the master that answer to loudness, the two files added together are not exactly the full mix.
- **Limiter between the samples.** The limiter reads the wave at four times the rate with a short filter. On a beat whose peaks reach −6 dB it was measured up to 0.1 dB over its ceiling with the mastering presets as they are, and up to 0.2 dB when driven 6 dB harder or when the beat reaches −2 dB (0.5 dB with the voice preset). Raw white noise, which hardly occurs in music, went up to 1 dB over. At the usual ceiling of −1 dB nothing reached full level.
- **Mastering presets.** Beside an 808 whose peaks reach −6 dB, a steady tone moves by less than 3 dB in Acoustic, Balanced, Pop, Rap, Trap and Hip-Hop, and by less than 4 dB in Electronic. Indie Rock (8 dB) and Podcast/Voice (10 dB) hold the whole mix with one compressor and are not made for beats. A mix that already reaches −2 dB makes the limiter work much harder: then it is about 3 dB in Acoustic and Balanced, 5 to 6 dB in Pop, Rap, Trap and Hip-Hop, and 8 dB in Electronic. Less drive helps.
- **Licences of files.** The app knows where its own recordings come from. It cannot check imported files and SoundFonts, or what is inside a track that was mixed down.

## Never tried

Everything was tested in headless Chrome on one Apple computer, with generated sound. Not with a real microphone, guitar or interface, a real MIDI keyboard, Safari, Firefox, a real phone or tablet, or a slow computer. Nobody has listened to the result. [MANUAL-TESTS.md](MANUAL-TESTS.md) lists what a person should try.
