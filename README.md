# StageWrite Studio 6

A music studio that runs in the browser. Write chords, melodies, drums and lyrics, record and import sound, cut it up, mix it, master it, and export audio, stems, MIDI or MusicXML.

How to use it: [user guide](docs/studio-5/USER-GUIDE.md) and [keyboard shortcuts](docs/studio-5/SHORTCUTS.md).

Version 6 is a beta. [What its instruments are, and what they still lack](docs/realism/AFTER.md). It builds on versions 4 and 5. [What worked in version 4, what did not and what was never tried](docs/studio-4/STATUS.md)

**[Open the app](https://stagewrite.is-local.org/)**

It can be installed: on iPhone use *Share, Add to Home Screen*; in Chrome use *Install app*. After the first visit it works offline, with the sounds that have been used. To have an instrument offline before it is used, save it in Settings.

## What it does

- **Arrange.** Sections and tracks on one timeline. Move, copy, repeat and transpose sections, loop a region, and set level, pan, mute and solo per track.
- **Record.** Choose a microphone or interface, set the level, count in, punch in and out, and keep every take. Lateness is measured and corrected.
- **Beat Generator.** Describe a beat in words or choose style, mood, tempo and key. It writes a whole song of editable tracks by rules, on your device, and can write any one part anew.
- **Import.** WAV, MP3, FLAC, AIFF, M4A, AAC and OGG, several at once, onto tracks of their own.
- **Audio editor.** Split, trim, fade, stretch, change the pitch, move single sung notes, reverse, and fit to the beat, always without touching the original.
- **Sampler.** Cut a recording into slices, play them on 16 pads or across the keys, record what you play, and keep it as an instrument.
- **Mixer.** Effects, sends, buses, groups, sidechain, freezing, automation on the timeline, and mastering with loudness and true peak. 46 effects, among them pitch correction, a vocoder and guitar amplifiers.
- **Piano roll.** Draw, move, resize and copy notes, edit velocity, quantise, transpose, and record from the computer keyboard or a MIDI keyboard.
- **Score.** Engraved notation that can be edited with the mouse, the keyboard or a thumb, with triplets, ties, accidentals and chord symbols, and a print view.
- **Chords.** Type them (`F#m7b5`, `G/B`), pick them by function, swap them for suggested alternatives, and see them on guitar, ukulele or piano.
- **Compose.** Ideas for chords, melodies, harmonies, bass, backing and variations. Each idea can be heard in the song before it is applied, locked chords stay, and applying is one undo step.
- **Recorded instruments.** 44 of them, among them a concert grand, guitars, basses, strings, winds, mallets and kits. They are played as people play them, with strums, pedals, bows and breaths, and the written notes stay as they are.
- **Band.** Sampled and synthesised instruments with 385 synthesiser presets, 27 drum kits, a recorded electric piano and guitar, a step sequencer for drums, chord rhythms, bass styles, swing and a mixer.
- **Lyrics.** Line numbers, syllable estimates, and a reading view with the chords.
- **Projects.** Search, folders, favourites, templates, versions that can be restored, and a bin.
- **Learn and Tuner.** What each chord does in the song, and a microphone tuner for guitar, bass and ukulele.

- **Three levels.** Simple, Studio and Advanced show few, more or all controls. The level never changes the music.
- **Help.** Step by step guides for ten pieces of work stay beside the song, and each step shows its place in the app.

Press `?` for the keyboard shortcuts, where every key can be changed, or `Ctrl`/`Cmd`+`K` to find any command.

## Without a mouse, and other ways to see it

Every page, every editor and the main dialogs are checked with axe in the light and the dark theme, on a desktop and a phone screen. Tests also record, edit and export a song with the keyboard alone, and check 200% zoom, reduced motion and high contrast colours. It has not been tried with a screen reader by a person who uses one.

## Your songs and your privacy

Songs are saved as you work, in this browser's own storage (IndexedDB). There are no accounts and no server, so songs do not follow you to another device: use *Back up all* in Projects, a share link, or an export. Clearing the browser's data for the site removes them.

Compose uses music theory rules that run on your device. No AI service is involved. Microphone sound is measured on the device and never leaves it.

Songs from versions 2 and 3 open in version 5. Songs of version 2 are copied, and the originals are left as they were. A song saved by version 4 does not open in version 3.

## Import and export

| Format | In | Out |
| --- | --- | --- |
| MIDI (`.mid`) | Up to 24 tracks; the first tempo is kept | All tracks, chords, bass and drums |
| MusicXML | `.musicxml`, `.xml`, `.mxl` | `.musicxml` |
| Audio | WAV, MP3, FLAC, AIFF, M4A, AAC, OGG | WAV at 16, 24 or 32 bit, FLAC, MP3, and AAC or Opus where the browser makes them, whole, as an instrumental, as vocals or as stems |
| Package (`.stagewrite`) | Yes | A song with every sound in it |
| Backup (`.json`) | Yes | Yes, without recordings, old versions and deleted songs |
| Share link | Yes | Yes, without recordings |

## Develop

```sh
npm install
npm run dev        # http://localhost:5173
npm run lint       # oxlint
npm test           # unit tests (Vitest)
npm run build      # strict type check and production build in dist/
npm run shortcuts  # write the list of keys and the steps of the user guide again, after a change to commands or help
npm run test:e2e   # headless browser tests (Playwright, needs Chrome); run the build first
```

The browser tests run against `dist/` with the same security headers as production. One of them presses the visible buttons on a desktop and a phone screen and fails if one has no effect.

Pushing to `main` runs lint, unit tests and the build, and then deploys to GitHub Pages (`.github/workflows/deploy.yml`). `public/_headers` sets security and caching headers on Cloudflare; GitHub Pages ignores it.

## Code guide

| Path | What it does |
| --- | --- |
| `src/state/schema.ts` | Song data model, and validation of every song that enters the app |
| `src/state/library.ts`, `db.ts` | Song storage, crash journal, clashes between tabs, versions, and the copy from version 2 |
| `src/state/project.ts`, `history.ts` | The open song: edits, undo and autosave |
| `src/music/` | Notes, chords, spelling, measures and timing |
| `src/music/compose/` | The rules behind Compose |
| `src/audio/` | Playback, mixing, sound export, and MIDI files |
| `src/features/` | One folder per editor or dialog |
| `src/app/` | Window layout, menus, transport, commands and shortcuts |
| `src/features/help/` | The list of keys, the step by step help, and the text of both for the docs |
| `src/views/` | Learn and Tuner |
| `src/styles/` | Design tokens and shared controls |
| `public/sw.js` | Offline use |

Changes are listed in [CHANGELOG.md](CHANGELOG.md). Earlier versions are on the [`v1` branch](https://github.com/IntouchKtakizawa/stagewrite-ai/tree/v1) and the [`v1.6` tag](https://github.com/IntouchKtakizawa/stagewrite-ai/releases/tag/v1.6).

## License and audio credits

Code: [MIT](LICENSE). Bundled instrument samples have their own terms; see [SAMPLE-LICENSES.md](SAMPLE-LICENSES.md).

Licences of the libraries and fonts in the app are in [`public/licences.txt`](public/licences.txt).
