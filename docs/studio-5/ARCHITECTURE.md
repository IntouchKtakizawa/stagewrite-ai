# StageWrite Studio 5: what was added and where

This goes on from [the description of version 4](../studio-4/ARCHITECTURE.md). Its rules still hold: songs are immutable, a song never contains sound, playback and export use the same signal path, old songs sound the same, and no control exists that does not change the sound.

There are no new packages. The FLAC encoder, the SoundFont reader and the analysis code are part of this repository.

## Song format

`src/state/format.ts` decides the format of a song from what it holds. Whoever adds data to a song adds a line to `newerParts` and to `forVersion4`, and a case to `format.test.ts`. See [MIGRATION.md](MIGRATION.md).

## Parts

| Part | Where |
| --- | --- |
| Band parts that can be deleted, written out as notes | `src/state/project.ts` (`band`), `src/state/writeOut.ts` |
| Levels Simple, Studio, Advanced. Kept in the browser, never in the song | `src/app/levels.ts`, `useShows` in `src/app/studio.ts` |
| Commands: one list behind menus, shortcuts and search | `src/app/commands.ts` |
| Regions: choose, copy, move, slip, cut and insert time | `src/state/regions.ts`, `src/state/time.ts`, `src/features/arrange` |
| Takes and comping | `src/state/takes.ts`, `src/features/takes` |
| Recorder: up to two tracks from one input, delay for each route | `src/app/recording.ts`, `src/audio/record` |
| Audio editing: hits, formants, breaths, spectrum | `src/audio/clips`, `src/features/audio` |
| Automation recording | `src/features/mixer/useAutomation.ts`, `src/state/automate.ts` |
| Meters, reference track, monitoring | `src/features/meters`, `src/features/band/meters.ts` |
| SoundFonts and instruments of several recordings | `src/audio/soundfont`, `src/audio/instruments` |
| Starter loops, matching the tempo, preview in time | `src/audio/loops`, `src/features/sampler` |
| Export formats | `src/audio/encode`, `src/features/io` |
| Audio health, output choice, long recordings from the disk | `src/app/health`, `src/audio/clips/long.ts` |

## Things that are easy to get wrong

- **Exports warm the master up.** `src/audio/master.ts` puts a quarter second of silence in front of the compressor in an export. `Desk.latency` counts it, and `renderAudio.ts` cuts it off. The delay has two fixed channels, or the browser empties it when the last voice ends.
- **After a stall** (`catchUp` in `src/audio/engine.ts`) what is sounding goes on. Only what was missed is started.
- **The stretcher needs a run-up** before the first sample. `stretchBuffer` adds it and cuts it off.
- **Take groups** share `takes`. Moving or deleting one part has to go through `takes.ts` or `regions.ts`, or the passage gets a hole.
- **Of two editors side by side**, the commands and keys of the one that was used last win.

## Tests

- `npx vitest run`: arithmetic, state, kernels on plain arrays.
- `npx playwright test -c playwright.audio.config.ts`: source modules in headless Chrome, measuring samples. `AUDIO_PORT` sets the port. Do not edit `src` while it runs.
- `npm run build && npx playwright test`: the built app. `PORT` sets the port. `tests/e2e/studio5.spec.ts` holds the workflows A to I.
- `npx vite build && node tests/bench/bench.mjs`: writes [BENCHMARKS.md](BENCHMARKS.md).

Each port has its own folder for results, so several runs do not disturb each other.
