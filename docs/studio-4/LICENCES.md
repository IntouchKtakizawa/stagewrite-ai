# Licence register

What StageWrite is built from, and on what terms. The full notices are shipped in `public/licences.txt`; `src/licences.test.ts` fails when a shipped package is missing there or has a licence that was not cleared. Recordings are listed in `SAMPLE-LICENSES.md`.

StageWrite itself is MIT.

## Shipped with the app

| What | Version | Licence | Used for |
| --- | --- | --- | --- |
| React, React DOM, Scheduler | 19.3.1, 0.28.0 | MIT | Interface |
| VexFlow, with the Bravura font | 5.12.0 | MIT, font OFL 1.1 | Notation |
| structured-clone-es | 1.0.0 | ISC | Part of VexFlow |
| Signalsmith Stretch, with Signalsmith Linear | 1.3.2 | MIT | Time-stretch and pitch-shift of recordings (WebAssembly) |
| Web Audio Modules SDK | 0.0.12 | MIT; its `RingBuffer.js` is MPL 2.0 and unchanged | Plugin host and the bundled plugin |
| Fraunces, Instrument Sans, DM Mono | 5.3.0 | OFL 1.1 | Type |

Everything else that makes or changes sound (the effects, synthesisers, drum voices, pitch correction, loudness measurement, and tempo and key detection) was written for this project, from published formulas and not from other people's code. The impulse responses of the reverbs are calculated, and the instrument presets are data made for this project. No recordings were added in version 4.

## Looked at and not used

| What | Licence | Why not |
| --- | --- | --- |
| Tone.js | MIT | A second scheduler and graph beside the app's own, which already plays live and offline from one description |
| FluidSynth | LGPL 2.1 | Static linking into WebAssembly has conditions for the whole; needs a SoundFont to be of use |
| Faust | Compiler LGPL 2.1 or later, libraries mixed | Generated code can be used freely, but each library function has its own terms. Nothing needed it yet |
| Surge XT | GPL 3 | Would put the whole app under the GPL |
| Rubber Band | GPL 2 or commercial | Signalsmith Stretch does the same job under MIT |
| Demucs (separating a song into parts) | Code MIT, terms of the trained weights unclear | Hundreds of megabytes, and too slow without a graphics processor |

## Rules

- No GPL or AGPL code in the app.
- A new dependency goes into this file and `public/licences.txt` in the same commit.
- A new sample goes into `SAMPLE-LICENSES.md` with its source, author and licence. Without all three it is not added.
