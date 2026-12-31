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

## Effects

An effect is a `KernelEffect` in `src/audio/fx/kernels/` (see `fx/types.ts`): parameters and a `create(sampleRate)` that returns a `process` function on stereo blocks of up to 128 samples. It runs in the audio thread through `fx/worklet.ts` and is listed in `kernels/index.ts`. Kernels allocate nothing while processing, smooth what would click (`Smooth`), declare their exact latency in samples, and declare their tail. Effects made of browser nodes are `NativeEffect`s in `fx/native.ts`. Hosted plugins register with `addFxHost(prefix, …)`.

Effect and parameter ids are saved in songs: never rename one.

## Instruments

`startPatch(ctx, dest, patch, note)` in `src/audio/instruments/index.ts` returns the voices that answer a note, live and offline. `loadPatches` gets their sounds ready before playback.

## Tests

- `npx vitest run`: arithmetic, state, kernels on plain arrays.
- `npx playwright test -c playwright.audio.config.ts`: source modules in headless Chrome, measuring samples. Set `AUDIO_PORT` when several run at once.
- `npm run build && npx playwright test`: the built app. Set `PORT` when several run at once.
