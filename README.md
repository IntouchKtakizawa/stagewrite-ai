# StageWrite Studio 3

A songwriting and arranging studio that runs in the browser. Write chords, melodies, drums and lyrics, arrange them on a timeline, edit them as notes or as notation, and export MIDI, MusicXML or audio.

**[Open the app](https://stagewrite.is-local.org/)**

It can be installed: on iPhone use *Share, Add to Home Screen*; in Chrome use *Install app*. After the first visit it works offline. To have every instrument offline, open Settings and save all sounds.

## What it does

- **Arrange.** Sections and tracks on one timeline. Move, copy, repeat and transpose sections, loop a region, and set level, pan, mute and solo per track.
- **Piano roll.** Draw, move, resize and copy notes, edit velocity, quantise, transpose, and record from the computer keyboard or a MIDI keyboard.
- **Score.** Engraved notation that can be edited with the mouse, the keyboard or a thumb, with triplets, ties, accidentals and chord symbols, and a print view.
- **Chords.** Type them (`F#m7b5`, `G/B`), pick them by function, swap them for suggested alternatives, and see them on guitar, ukulele or piano.
- **Compose.** Ideas for chords, melodies, harmonies, bass, backing and variations. Each idea can be heard in the song before it is applied, locked chords stay, and applying is one undo step.
- **Band.** Sampled instruments, a step sequencer for drums, chord rhythms, bass styles, swing and a mixer.
- **Lyrics.** Line numbers, syllable estimates, and a reading view with the chords.
- **Projects.** Search, folders, favourites, templates, versions that can be restored, and a bin.
- **Learn and Tuner.** What each chord does in the song, and a microphone tuner for guitar, bass and ukulele.

Press `?` in the app for the keyboard shortcuts, or `Ctrl`/`Cmd`+`K` to find any command.

## Your songs and your privacy

Songs are saved as you work, in this browser's own storage (IndexedDB). There are no accounts and no server, so songs do not follow you to another device: use *Back up all* in Projects, a share link, or an export. Clearing the browser's data for the site removes them.

Compose uses music theory rules that run on your device. No AI service is involved. Microphone sound is measured on the device and never leaves it.

Songs made with version 2 are copied into the new library the first time version 3 opens. The originals are left as they were.

## Import and export

| Format | In | Out |
| --- | --- | --- |
| MIDI (`.mid`) | Up to 24 tracks; the first tempo is kept | All tracks, chords, bass and drums |
| MusicXML | `.musicxml`, `.xml`, `.mxl` | `.musicxml` |
| Audio | | WAV, up to 20 minutes |
| Backup (`.json`) | Yes | Yes, without old versions and deleted songs |
| Share link | Yes | Yes |

## Develop

```sh
npm install
npm run dev        # http://localhost:5173
npm run lint       # oxlint
npm test           # unit tests (Vitest)
npm run build      # strict type check and production build in dist/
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
| `src/views/` | Learn and Tuner |
| `src/styles/` | Design tokens and shared controls |
| `public/sw.js` | Offline use |

Changes are listed in [CHANGELOG.md](CHANGELOG.md). Earlier versions are on the [`v1` branch](https://github.com/IntouchKtakizawa/stagewrite-ai/tree/v1) and the [`v1.6` tag](https://github.com/IntouchKtakizawa/stagewrite-ai/releases/tag/v1.6).

## License and audio credits

Code: [MIT](LICENSE). Bundled instrument samples have their own terms; see [SAMPLE-LICENSES.md](SAMPLE-LICENSES.md).

Licences of the libraries and fonts in the app are in [`public/licences.txt`](public/licences.txt).
