# Changelog

## 6.1.0-beta.1

[How the generator writes a song](docs/beat-studio/GENERATOR.md), and [what was measured](docs/beat-studio/RESULTS.md)

### New

- The beat generator plays recorded instruments: pianos, guitars, strings, woodwinds, brass and mallets, each with the way of playing that suits it.
- Six styles: melodic rap, neo-soul, alternative R&B, indie, pop and cinematic.
- Kinds within a style, such as Guitar trap or Jazz quartet, with instruments that belong together.
- Controls for groove, for the balance of synthesisers and recorded instruments, and for the room that is left for a voice.
- Another chord progression can be written for the song or for one section. Bass, chords and melodies follow it, and the drums, sounds and mixer stay.
- Pre-choruses, and more words that a request understands.

### Changed

- Melodies come from one short idea that is repeated, answered and developed. They rest more, and verses leave room for a voice.
- Chords are written for hands: two on a keyboard, one on the neck of a guitar. Voices move by small steps.
- Generated songs are louder, by 3 dB on average, and every sound has a measured level.
- The bass of the styles with a played bass line, such as boom bap, hip-hop and R&B, rests on roots and fifths. It no longer holds a second, a flat fifth or a seventh. Drum patterns of the styles that existed are as they were.
- Songs that exist stay as they are. A new take in one of them is written by the new rules.

## 6.0.0-beta.1

[What the instruments are, and what they still lack](docs/realism/AFTER.md)

### New

- 44 recorded instruments with layers of loudness and takes that are played in turn, each with its maker and licence.
- A way of playing for every family: strumming and picking, pedalling and voicing, bowing, breathing, rolling, and a bass that plays with the kick. It is worked out from a fixed seed, so a song always sounds the same, and it never changes the notes.
- Styles, a control for how human the playing is, and articulations for single notes.
- Each instrument can be saved for use without the internet, and removed again.

### Changed

- Songs that use the recorded instruments are saved in format 6, which older versions cannot open. When an older song is changed to them, its last version from before is kept in its history.
- Songs from before version 6 sound as they did until you choose the recorded instruments.

### Fixed

- Exported files always have the name you gave them and exactly one ending, such as `My Song.wav`.
- An export waits for every sound that it needs, and lets the last notes ring out.

Versions 5.0 and 5.1 are described in [their own list](docs/studio-5/CHANGELOG.md).

## 4.0.0-beta.1

[What was tested and what is missing](docs/studio-4/STATUS.md)

### New

- Recording from a microphone or interface, with count-in, punch, loop takes, monitoring and correction of lateness.
- Import of WAV, MP3, FLAC, AIFF, M4A, AAC and OGG onto audio tracks, and an editor that never changes the original.
- Time-stretch, pitch-shift, warping, and estimates of tempo and key.
- A view of the notes in a recording of one voice, where each can be moved, split, joined, steadied and snapped to the scale.
- A sampler with slices, 16 pads and keys, and a library of your own sounds.
- 40 effects with presets and chains, among them pitch correction, guitar amplifiers and cabinets, and a convolution reverb that takes your own impulse responses.
- Buses, sends, groups, automation, markers and tempo changes.
- Sidechain: a compressor, gate or expander that is moved by another channel.
- Freezing: a channel plays a recording of itself until it is changed. Exports use the original.
- Sections can have a time signature of their own, also in MIDI and MusicXML files.
- Settings for slow computers: lighter playback and a longer sound buffer. Exports are not touched.
- Mastering with loudness and true peak, and a before and after at the same level.
- 291 instrument presets, 15 drum kits and a drum studio.
- Stems, and packages that carry a song with all its sounds.
- A host for Web Audio Modules 2 plugins, with one plugin built in.
- Templates for recording over a beat, vocals, guitar, podcasts, sampling, hip-hop and remixes.

### Changed

- Escape lets go of anything that is being dragged and leaves it as it was.
- The content security policy allows WebAssembly (`'wasm-unsafe-eval'`), which stretching sound needs. It does not allow scripts from text.

## 3.0.0

### New

- A studio layout with a timeline, editors below it, an inspector, menus, a command finder and a transport bar. It adapts to tablets and to phones held either way.
- Arrange view with sections, up to 24 tracks, loop region, and level, pan, mute and solo.
- Piano roll with drawing, velocity, quantise, copy and paste, and recording from the computer keyboard or a MIDI keyboard.
- Notation that can be edited, played and printed.
- Compose: ideas for chords, melody, harmony, bass, backing and variations, heard before they are applied.
- MIDI and MusicXML import. MusicXML and WAV export, and MIDI export of every track.
- Project browser with search, folders, favourites, templates, restorable versions and a bin.
- Recovery of unsaved edits after a crash, and a choice when the same song was changed in two tabs.
- Time signatures, more instruments, and per-track instruments.
- Lyrics editor with syllable estimates and a view with chords.

### Changed

- Songs are stored in IndexedDB. Songs from version 2 are copied over and the originals are kept.
- **Existing songs sound different.** Piano, bass and most guitars are louder, drums sit closer to the chords, and the metronome is louder.
- Space starts and stops the song after a button was clicked with the mouse. On a button reached with the keyboard it still presses the button.
- Chords are spelled from the key of the song everywhere.
- Light and dark themes, icons and type were redrawn. Reduced motion and high contrast settings are respected.

### Known limits

- MIDI import keeps the first tempo only, and reads drums only when they repeat in a one-bar pattern.
- WAV export stops at 20 minutes.
- Backups leave out old versions and deleted songs.
- Syllable counts are estimates for English.

## 2.1 and earlier

See the commit history and the `v1.6` tag.
