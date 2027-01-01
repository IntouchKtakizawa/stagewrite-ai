# Licences of version 5.1

What was added to StageWrite, under which terms, and what was left out. The [audit of version 5](../studio-5/LICENCES.md) holds for the rest. Recordings are listed file by file in [SAMPLE-LICENSES.md](../../SAMPLE-LICENSES.md).

## Added

| | wasm-media-encoders 0.7.0 |
| --- | --- |
| For | Making MP3 files |
| Repository | https://github.com/arseneyr/wasm-media-encoders |
| Licence | The wrapper is MIT. The WebAssembly file holds LAME, under the LGPL |
| Commercial use | Allowed. The app ships the notice, the licence text and the source of LAME, and the encoder is a file of its own that can be replaced |
| Browsers | Any with WebAssembly. Tested in Chrome, not in Safari or Firefox |
| Speed | Three minutes of sound in about 5 to 8 seconds |
| Maintenance | LAME itself has changed little in years. The source that is shipped was matched to the version the package was built from |
| Attribution | `public/licences.txt`, with the sources in `public/source/` |

| Recordings | Source | Licence | Credit |
| --- | --- | --- | --- |
| Electric piano | [jRhodes3c](https://github.com/sfzinstruments/jlearman.jRhodes3c) by Jeffrey Learman | CC BY 4.0 for the recordings. Its author leaves music made with them free | In the app |
| Clean guitar | [FreePats, Electric Guitar FSBS](https://freepats.zenvoid.org/ElectricGuitar/clean-electric-guitar.html) | CC0 1.0 | Not asked for |
| Drum kit | [Virtuosity Drums](https://github.com/sfzinstruments/virtuosity_drums) | CC0 1.0 | Not asked for |
| Claps and shaker | [VCSL](https://github.com/sgossner/VCSL) | CC0 1.0 | Not asked for |

The generator, the new effects, kits, synthesiser sounds and loops were written for this repository.

## Left out

Reasons are in [RESEARCH-GENERATION.md](RESEARCH-GENERATION.md), [RESEARCH-AUDIO.md](RESEARCH-AUDIO.md) and [RESEARCH-SAMPLES.md](RESEARCH-SAMPLES.md). In short: the weights of MusicGen and MIDI-GPT are for non-commercial use, other models for MIDI do not say that their training data was cleared, and Surge XT, Dexed and Rubber Band are GPL.

## Open

- **FluidR3**, the piano, bass and guitars of earlier versions: the project they were taken from names CC BY 3.0, and the author of the SoundFont released it under MIT. The export suggests the careful credit.
- Some drum recordings of earlier versions are listed as by DWSD under CC BY. They were not checked file by file.
- This is a reading of the licences by software, not legal advice.
