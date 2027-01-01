# Sound libraries, plugins and MP3 encoders looked at

Read on 1 January 2027 from repositories, licence files and the npm registry. Nothing was installed or measured. This is not legal advice.

## MP3 encoders

Every serious encoder is under the LGPL. That does not change the licence of the app, but it asks for a notice, the licence text, the source of the library beside the app, and a library file that can be replaced. The patents on MP3 [had expired by April 2017](https://lame.sourceforge.io/links.php).

| Package | Licence | Commercial use | Size | Last release | Decision |
| --- | --- | --- | --- | --- | --- |
| [wasm-media-encoders 0.7.0](https://unpkg.com/wasm-media-encoders@0.7.0/README.md) | Wrapper MIT, [LAME 3.100](https://lame.sourceforge.io/license.txt) LGPL | Yes | 133 KB, 66 KB zipped; 2.96 MB unpacked | 2024-05 | **First choice, if the owner accepts the LGPL.** 44.1 and 48 kHz, up to 320 kbps |
| [@toots/shine.js 2.0.1](https://github.com/toots/shine) | LGPL 2.0 or later | Yes | 302 KB | 2026-12 | Second choice. Its new encoder is very young |
| [@mediabunny/mp3-encoder](https://unpkg.com/@mediabunny/mp3-encoder@1.66.8/LICENSE) | MPL 2.0 and LGPL | Yes | 387 KB and a 12 MB framework | 2026-12 | Rejected: size |
| [lamejs](https://github.com/zhuker/lamejs/blob/master/LICENSE), [its fork](https://unpkg.com/@breezystack/lamejs@1.2.7/LICENSE) | LGPL | Yes | 156 to 169 KB | 2021, 2023 | Rejected: old, 16-bit input |

What to mind when it is built in: give the encoder its own file by address (the `data:` way is blocked by the page's security policy), run it in a worker, set the output rate, copy each block before the next call, and add the LAME notice by hand, because the package says only "MIT".

## Effects and instruments

| Project | Licence | Commercial use | In a browser | Last activity | Decision |
| --- | --- | --- | --- | --- | --- |
| [Signalsmith Stretch](https://github.com/Signalsmith-Audio/signalsmith-stretch/blob/main/LICENSE.txt) | MIT | Yes | Yes | 2025-06 | In use, stays |
| [Web Audio Modules](https://www.npmjs.com/package/@webaudiomodules/sdk) | MIT | Yes | Yes | 2024-07 | In use, stays |
| [burns-audio-wam](https://www.npmjs.com/package/burns-audio-wam), [wam-community](https://github.com/boourns/wam-community) | MIT by its package; none stated | Probably; **not cleared** | Yes, 109 and 195 MB | 2024-03 | Rejected: licences, overlap |
| [Faust](https://github.com/grame-cncm/faust/blob/master-dev/COPYING.txt) | LGPL 2.1 or later; its libraries differ by function | Yes | Yes, 35 MB | 2027-01 | Rejected at run time. Nothing missing that the app's own kernels could not do |
| [Tone.js](https://github.com/Tonejs/Tone.js) | MIT | Yes | Yes | 2026-12 | Rejected: a second sequencer |
| [Rubber Band](https://github.com/breakfastquay/rubberband#licence) | GPL or paid | Not in an MIT app | Yes | 2024-12 | Rejected: licence |
| [SoundTouchJS](https://github.com/cutterbl/SoundTouchJS/blob/master/LICENSE) | MPL 2.0 | Yes | Yes | 2026-08 | Rejected: same work as Signalsmith |
| [RNNoise](https://github.com/xiph/rnnoise/blob/main/COPYING) | BSD 3 | Yes | Yes, 126 KB, 48 kHz mono only | 2024-04 | Not now: made for speech. Could become a "clean speech" action on a recording |
| [DeepFilterNet](https://github.com/Rikorose/DeepFilterNet#license) | MIT or Apache 2.0 | Yes | Loads its model from a third party | 2026-06 | Rejected |
| [LV2](https://github.com/lv2/lv2), [wadspa](https://github.com/wadspa/wadspa) | ISC; each plugin its own | Differs | Early ports | 2026-06 | Rejected: every plugin would have to be cleared |
| [Surge XT](https://github.com/surge-synthesizer/surge/blob/main/LICENSE), [Dexed](https://github.com/asb2m10/dexed) | GPL 3 | Not in an MIT app | No usable port | 2026-12, 2026-11 | Rejected: licence |
| [FluidSynth](https://github.com/FluidSynth/fluidsynth/blob/master/LICENSE), [spessasynth](https://github.com/spessasus/spessasynth_core#license) | LGPL 2.1; Apache 2.0 | Yes | Yes, 5 to 7 MB | 2026-12 | Not needed: the app reads SoundFonts itself |

The vocoder, the shifter and the tape delay are the app's own kernels. No code was copied.
