# Beat and production upgrade: audit and plan

Branch `feat/beat-studio`, on top of version 5.0.0-beta.1. Target version 5.1.0-beta.1.

## Audit: what was there already

| Asked for | State before this work |
| --- | --- |
| Pitch correction, manual pitch editing, harmoniser, doubler, de-esser, gate, noise reduction, EQs, compressor, multiband, limiter, saturation, distortion, chorus, flanger, phaser, width, slapback, ping-pong | There, tested by measurement |
| Plate, hall and room reverb | There, as rooms of the convolution reverb |
| Effects on every kind of track, reordering, several of one kind, bypass, presets, chain presets, effect automation, sends, sidechains, undo | There. No test covered every kind of source |
| Gain, pan, peak, RMS, LUFS, spectrum, clip lights, buses, groups, stereo image, true-peak limiter, reference track, master chain | There |
| WAV and FLAC, 16 and 24 bit, 44.1 and 48 kHz, stems, MIDI, package | There |
| Sampler: chop, pitch, stretch, reverse, mapping. Import of own files | There |
| 322 synth sounds and 15 drum kits, made by the app | There |
| Plugin, sample and preset browser, drum sequencer | There, as tabs of the browser and as an editor |

## Gaps, which this work fills

| Stream | Work | Files it owns |
| --- | --- | --- |
| Generator | 14 styles, whole arrangements, text request, one part written anew, recipe kept in the song | `src/music/generate`, `src/state/generated.ts` |
| Generator workspace | Editor tab, parts list, request field | `src/features/generate` |
| Effects | Vocoder, pitch and formant shifter, tape delay, missing vocal and instrument chains, test over every source | `src/audio/fx` |
| Signal path | Wet/dry for every effect (parallel processing), automation of instrument knobs | `src/audio/desk.ts`, `src/audio/engine.ts`, `src/audio/instruments/synth`, `src/state/daw.ts`, automation UI |
| Mastering and export | Master presets by genre, mastering workspace, instrumental and vocal export, MP3, licence and clipping checks | `src/features/mixer/Mastering.tsx`, `masterPresets.ts`, `src/features/io`, `src/audio/encode` |
| Sounds | Kits and synth sounds for trap, drill, boom bap and lo-fi; risers, textures | `src/audio/instruments/kits.ts`, `presets` |

## Rules

- No control without a measured effect on the sound or the notes.
- Old songs sound the same. New saved fields go through `format.ts`, `MIGRATION` and `format.test.ts`.
- The generator writes notes, patterns, automation and effects, never finished audio. It uses only sounds that the app makes itself, so that a generated song needs no credit.
- The text request is read by rules. The interface says what was understood and what was not, and does not call it AI.
