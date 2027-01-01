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
| LAME, the MP3 encoder | 3.100 | LGPL 2.0 or later | MP3 export (WebAssembly, in a file of its own) |
| wasm-media-encoders | 0.7.0 | MIT; its `mp3.wasm` is LAME with a small MIT layer, and contains parts of Emscripten and musl (MIT) | Calling LAME |
| @swc/helpers | 0.5.24 | Apache 2.0 | Part of wasm-media-encoders |
| Fraunces, Instrument Sans, DM Mono | 5.3.0 | OFL 1.1 | Type |

Everything else that makes or changes sound (the effects, synthesisers, drum voices, pitch correction, loudness measurement, and tempo and key detection) was written for this project, from published formulas and not from other people's code. The impulse responses of the reverbs are calculated, and the instrument presets are data made for this project. No recordings were added in version 4.

### The MP3 encoder

LAME is the only part under the LGPL. The owner approved the package and these terms on 1 January 2027. What the licence asks for is kept in the same place as the app, and `src/licences.test.ts` fails when a piece of it is gone:

- the acknowledgement with a link, and the whole licence, in `public/licences.txt`;
- the source that it was built from, in `public/source/`: LAME at commit `98db548` as it was downloaded, and the C layer and build file of the wrapper. The app does not load these archives, and the service worker does not keep them;
- the library in a file of its own, `assets/mp3-*.wasm`, which can be replaced. It must never be put inside a script.

The build file says `--disable-decoder`, so no MP3 decoder is included. Nothing was changed in LAME. The rule below against GPL code stands: the licence of LAME is the Lesser GPL (named Library GPL in its version 2.0), which leaves the rest of the app under MIT.

| New dependency | Repository | Licence | Commercial use | Browsers | Performance | Maintenance | Attribution |
| --- | --- | --- | --- | --- | --- | --- | --- |
| LAME 3.100 | [lame.sourceforge.io](https://lame.sourceforge.io/), built from [arseneyr/lame](https://github.com/arseneyr/lame) | LGPL 2.0 or later | Yes, with the notice, licence, source and replaceable file | All with WebAssembly | 3 minutes of stereo in 5 to 8 seconds in a worker, in headless Chrome on the development Mac | Stable; last release October 2017 | Required: name and link |
| wasm-media-encoders 0.7.0 | [arseneyr/wasm-media-encoders](https://github.com/arseneyr/wasm-media-encoders) | MIT | Yes | All with WebAssembly; the tests here run in Chrome | 133 KB, 66 KB zipped, fetched at the first MP3 | One author; last release May 2024 | Notice |
| @swc/helpers 0.5.24 | [swc-project/swc](https://github.com/swc-project/swc) | Apache 2.0 | Yes | All | Three small functions are used | Active | Licence text |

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
