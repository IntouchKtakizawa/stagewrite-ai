# Changelog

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
