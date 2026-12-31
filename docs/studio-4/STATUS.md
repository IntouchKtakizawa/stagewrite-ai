# Status of StageWrite Studio 4

What is there, how it was checked, and what is missing. Checked in Chrome on one Mac, without a screen and with a stand-in microphone.

- **Tested**: works, with automated tests that measure sound, or use the built app, or both
- **Partial**: works, with a gap that is named
- **Planned**: not there
- **Blocked**: a browser cannot do it

## The five pieces of work

`tests/e2e/workflows.spec.ts` does each of these in the built app, and measures the sound of the file at the end.

| | | |
| --- | --- | --- |
| A | Import an MP3, record over it, add effects, reopen, export | Tested, with a stand-in microphone |
| B | Import, cut into 16, play the pads, record that, arrange | Tested |
| C | Several stems, match the tempo, effects, automation, export | Tested |
| D | Recording to instrument, melody, keep as a preset | Tested |
| E | Package, open on another device, same sound | Tested, in a second clean browser profile |

## Areas

| Area | State | Gaps |
| --- | --- | --- |
| Import of WAV, MP3, FLAC, AIFF, M4A, AAC, OGG | Tested | What a browser can decode decides. Chrome was tested |
| Recording: input, level, count-in, punch, loop takes, monitoring, delay correction | Partial | One track at a time. **Never tried with a real microphone** |
| Editing regions: split, trim, fades, crossfades, gain, reverse, normalise, silence, loop, stretch, pitch, warp | Tested | Moving a section does not move recordings |
| Tempo and key estimates | Partial | 41 of 60 made-up loops had exactly the right tempo. Can be corrected by hand |
| Pitch correction and harmoniser | Partial | One voice at a time, 39 ms late. No editor for single notes |
| Effects: 40, plus one plugin, with 22 chains | Tested | No sidechain |
| Guitar amplifiers, pedals, cabinets, impulse responses | Tested | Not compared with real amplifiers |
| Instruments: 291 presets | Tested | Synthesised. **No recorded sample packs**; loading one is built, none is listed |
| Drum studio: 15 kits, step editor | Tested | |
| Sampler: keys, pads, slices, performance | Tested | No real MIDI hardware was tried |
| My Sounds | Tested | |
| Mixer: inserts, sends, buses, groups, master | Tested | Bounce replaces freeze, and cuts tails at the end of the song |
| Automation | Tested | Not for the settings of instruments, or the size of the convolution reverb |
| Markers and tempo changes | Tested | |
| Time signature changes inside a song | Planned | One time signature for the whole song |
| Mastering, loudness, true peak, matched before and after | Tested | The export dialog shows sample peaks, not true peaks |
| Export: WAV at 16, 24, 32 bit, ranges, stems, buses | Partial | No MP3 or FLAC. Stems leave out the master's effects |
| Packages with every sound | Tested | |
| Recovery of a recording after a crash | Partial | Tested below the interface, not the question at the start |
| Songs of version 3 | Tested | |
| Plugins in the browser (Web Audio Modules 2) | Partial | Only reviewed, built-in ones. One is included. See `PLUGINS.md` |
| VST3, Audio Unit, CLAP | Blocked | Needs a desktop version or a helper program |
| Separating a song into parts | Planned | See `LICENCES.md` |
| Quality settings for slow computers | Planned | Effects rest while nothing goes through them |

Not tried at all: Safari, Firefox, a laptop with 8 GB of memory, an iPad with a microphone, and long listening by a person. Presets were set by measurement. Someone has to listen to them.

## Speed

`node scripts/benchmark.mjs`, on the Mac this was made on, with the page slowed down four times for loading and drawing:

| Tracks | Regions | Effects | Load | One frame, typical / slowest 5% | Export |
| --- | --- | --- | --- | --- | --- |
| 4 | 32 | 8 | 0.4 s | 17 / 17 ms | 17 times real time |
| 16 | 256 | 48 | 0.5 s | 33 / 33 ms | 3.2 times |
| 24 | 768 | 96 | 0.6 s | 33 / 50 ms | 1.4 times |

Export uses the same graph as playback, so 1.4 means that playback needs about 70% of what one core can do. About a hundred effects is the limit here, and a slow laptop reaches it much earlier. Bouncing a track sets its effects free.

## Limits that come from the browser

- All sound is calculated on one core.
- Delay through the computer is longer than in a native program, and the browser reports it only roughly. Measure it in the recording settings, or listen to an interface directly.
- A tab in the background may be slowed down. Keep it in front while recording.
- Sounds live in the storage of the browser. It may clear them when the disk is full, unless it granted lasting storage. Keep packages as backups.
- An export holds the whole song in memory: 20 minutes at most.
