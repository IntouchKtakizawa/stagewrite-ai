# StageWrite Studio 4: how the studio half works

## Rules every change keeps

- Songs are immutable. Edits are functions from a `Project` to a `Project`, run through `api.update(fn, { key })`. Edits with the same key become one undo step.
- A song never contains sound. It names files in the asset store (`src/state/assets.ts`) by id. Files are never changed and never deleted by themselves.
- Playback and export build the same signal path (`src/audio/desk.ts`). Nothing may be audible in one and not in the other. Whatever cannot be exported must stop the export with a message.
- Songs from version 3 must sound the same: `npx playwright test -c playwright.audio.config.ts legacy`. Never update that fixture.
- No fake controls. A control exists only when it changes the sound and a test measured that it does.
- GitHub Pages cannot send COOP and COEP headers, so there is no `SharedArrayBuffer`.

## Song data (schema version 4)

`src/state/daw.ts` holds everything the studio adds: `clips`, `buses`, `strips` (inserts, sends and output by channel id), `automation`, `tempo`, `markers`, `patterns`, `blocks` and `master`. A `Track` has a `kind` (`instrument`, `audio`, `drum`) and may have a `patch` that replaces its built-in instrument. `parseDaw` checks untrusted data; `cleanDaw` drops links to things that are gone and breaks feedback loops. A new field needs a default for old songs and a case in `src/state/daw.test.ts`.

Clip times: `start` is in song ticks. `offset`, `length` and fades are in seconds of the processed sound, after stretching. All clip edits are in `src/state/clips.ts`.

Ticks become seconds only through `TempoMap` (`src/music/tempo.ts`, `tempoOf(project)`).

## Signal path

    voices ─ entry ┐
    clips ─────────┴ input ─ effects ─┬─ line ─ fader ─ pan ─┬─ out ─ bus or master
                                      └─ pre-fader sends     └─ sends

`Desk` delays every connection until it lines up with the latest one that ends in the same place. `master.style` is `classic` (the version 3 glue and limiter) or `clean` (nothing but the master's effects). `mixLevels` applies mute and solo. Automation values are 0..1 and are scaled by the parameter's definition.

**Sidechain.** `Insert.side` names the channel that moves an effect. It is tapped after that channel's effects and before its fader, and goes into the second input of the effect. The moved channel waits when the other one is late. `wouldFeedBack` follows these links too. `withKeys` in `mix.ts` keeps a silent channel at work while it moves something that is heard: use it wherever a part of the song is rendered alone.

**Freezing.** `Project.freezes` holds recordings of channels, made after the effects and before the fader. Only playback uses them, through `liveArrangement`, `liveDesk` and `liveMix` in `src/audio/frozen.ts`. Exports, stems and bounces use `renderArrangement`, `deskOf` and `mixLevels`, which know nothing of freezes. Every edit passes `thawChanged` (`src/state/freeze.ts`). Whatever new thing shapes the sound of a channel must be added to `played` or `basis` there.

**Quality.** `src/audio/quality.ts` is read when an effect is built or the engine opens. Offline rendering ignores it. A light kernel must be exactly as late as the full one.

## Effects

An effect is a `KernelEffect` in `src/audio/fx/kernels/` (see `fx/types.ts`): parameters and a `create(sampleRate)` that returns a `process` function on stereo blocks of up to 128 samples. It runs in the audio thread through `fx/worklet.ts` and is listed in `kernels/index.ts`. Kernels allocate nothing while processing, smooth what would click (`Smooth`), declare their exact latency in samples, and declare their tail. Effects made of browser nodes are `NativeEffect`s in `fx/native.ts`. Hosted plugins register with `addFxHost(prefix, …)`.

Effect and parameter ids are saved in songs: never rename one. An effect rests after eight seconds with nothing in and nothing out.

Plugins are effects whose id begins with `wam-`. See `PLUGINS.md`.

## Automation, markers and tempo

`Project.automation` holds lanes of points in ticks, each for a channel and one of its targets (`AutomationLane` in `daw.ts`). `src/features/arrange/automation.ts` says what can be a target and draws the line; the `Desk` turns it into ramps on `AudioParam`s, the same live and in an export. Tempo changes are `Project.tempo`, and `TempoMap` is the only place that turns ticks into seconds.

A section may have its own metre (`Section.timeSig`). `sectionSig` says which one holds, and `src/music/metre.ts` turns ticks into bars. Never count bars with `Project.timeSig` alone.

## Instruments

`startPatch(ctx, dest, patch, note)` in `src/audio/instruments/index.ts` returns the voices that answer a note, live and offline. `loadPatches` gets their sounds ready before playback.

- **Synthesiser** (`synth/`): four engines (`analog`, `fm`, `string`, `modal`) behind one filter, two envelopes and one LFO. Strings and struck sounds are written out once per key and kept, up to 128 MB; `prepareNotes` does that before they are due. Controls are `ParamDef`s from `synthParams(patch)`.
- **Presets** (`presets/`): data only. A song keeps the id of the preset and what was changed, so ids are never renamed and a changed preset changes songs that use it. After changing one, run `LEVELS=1 AUDIO_PORT=… npx playwright test -c playwright.audio.config.ts presets.spec`: it measures every preset and rewrites `presets/levels.ts`, which evens out their loudness. The same test without `LEVELS` fails on silence, clipping, clicks, wrong pitch and presets that sound alike.
- **Drum kits** (`kits.ts`): recipes for `drums.ts`, on General MIDI notes.
- **Sets of recordings** (`sets.ts`): `registerSet` lists one, `installSet` fetches it into the `sounds` store with checksums. None is registered yet.
- **The user's presets** are whole patches in the `sounds` store under `preset:`. Songs copy them and never refer to them.

Drum patterns are edited with the functions in `src/state/patterns.ts`. A pattern swings by itself; `writeToNotes` takes the swing of the song out of its notes, because the notes of a section get it added.

## Tests

- `npx vitest run`: arithmetic, state, kernels on plain arrays.
- `npx playwright test -c playwright.audio.config.ts`: source modules in headless Chrome, measuring samples. Set `AUDIO_PORT` when several run at once.
- `npm run build && npx playwright test`: the built app. Set `PORT` when several run at once.
