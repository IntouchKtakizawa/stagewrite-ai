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
| Pitch correction and harmoniser | Partial | One voice at a time, 39 ms late |
| Notes of a recording: move, split, join, snap to the scale, drift, vibrato | Tested | One voice at a time. Measured on made-up voices, not on a real singer |
| Effects: 40, plus one plugin, with 22 chains | Tested | |
| Sidechain: another channel moves a compressor, gate or expander | Tested | Not for the multiband compressor, the de-esser or plugins. The click cannot be a source |
| Guitar amplifiers, pedals, cabinets, impulse responses | Tested | Not compared with real amplifiers |
| Instruments: 291 presets | Tested | Synthesised. **No recorded sample packs**; loading one is built, none is listed |
| Drum studio: 15 kits, step editor | Tested | |
| Sampler: keys, pads, slices, performance | Tested | No real MIDI hardware was tried |
| My Sounds | Tested | |
| Mixer: inserts, sends, buses, groups of channels, master | Tested | Tracks cannot be folded together on the timeline. A bounce cuts tails at the end of the song |
| Freezing a channel | Tested | Not for buses. When a loop jumps back, the tail of a frozen reverb stops instead of ringing on. Files of old freezes stay until unused files are cleaned up |
| Automation | Tested | Not for the settings of instruments, or the size of the convolution reverb |
| Markers and tempo changes | Tested | |
| Time signature changes inside a song | Partial | Sound, timeline, MIDI, MusicXML, the score on screen and on paper, the click and the count-in, punching in across a change, the lyrics screen and a phone 375 px wide are tested with mixed time signatures. Snapping is tested as a calculation only, not by dragging in the browser, and the drum screen was not tried. A section can also have its own key. A change comes at the start of a section, not inside one. The song has one drum pattern, which is cut or repeated to fit a section in another metre |
| Mastering, loudness, true peak, matched before and after | Tested | The export dialog shows sample peaks, not true peaks |
| Export: WAV at 16, 24, 32 bit, ranges, stems, buses | Partial | No MP3 or FLAC. Stems leave out the master's effects |
| Packages with every sound | Tested | Share links and song files carry no recordings: only packages do |
| Recovery of a recording after a crash | Partial | Tested below the interface, not the question at the start |
| Songs of version 3 | Tested | |
| Plugins in the browser (Web Audio Modules 2) | Partial | Only reviewed, built-in ones. One is included. Evening out the lateness of a plugin was never tried, because that one is not late. See `PLUGINS.md` |
| VST3, Audio Unit, CLAP | Blocked | Needs a desktop version or a helper program |
| Separating a song into parts | Planned | See `LICENCES.md` |
| Quality settings for slow computers | Partial | Light playback calculates distortion at twice the sample rate instead of four times, and plays at most 32 notes at once. Never tried on a slow computer |

Not tried at all: Safari, Firefox, a laptop with 8 GB of memory, an iPad with a microphone, and long listening by a person. Presets were set by measurement. Someone has to listen to them.

## Reviewed

Three reviewers read the storage, the audio engine and recording, and the interface. What they found was fixed. They did not read everything: stems, the inside of undo, many effects and synthesisers, and much of the score, piano roll and mixer were left out.

Fixed after reading, without a test of their own: opening a sound in the sampler while another song is opened, deleting a sound while another tab is open, the count of missing files in a backup, an input that goes away while a recording is being saved, and the lateness of plugins.

## Songs and versions

A song that was saved by version 4 does not open in version 3. Once version 4 is live, going back to version 3 would leave such songs unreadable until version 4 returns.

## Speed

`node scripts/benchmark.mjs`, on the Mac this was made on, with the page slowed down four times for loading and drawing:

| Tracks | Regions | Effects | Load | One frame, typical / slowest 5% | Export |
| --- | --- | --- | --- | --- | --- |
| 4 | 32 | 8 | 0.4 s | 17 / 17 ms | 17 times real time |
| 16 | 256 | 48 | 0.5 s | 33 / 33 ms | 3.2 times |
| 24 | 768 | 96 | 0.6 s | 33 / 50 ms | 1.4 times |

Export uses the same graph as playback, so 1.4 means that playback needs about 70% of what one core can do. About a hundred effects is the limit here, and a slow laptop reaches it much earlier. Freezing a track sets its effects free.

With light playback, the distortions and the guitar amplifier take about 30% to 70% of the work they take otherwise, measured one effect at a time on the same Mac. Other effects cost the same.

## Limits that come from the browser

- All sound is calculated on one core.
- Delay through the computer is longer than in a native program, and the browser reports it only roughly. Measure it in the recording settings, or listen to an interface directly.
- A tab in the background may be slowed down. Keep it in front while recording.
- Sounds live in the storage of the browser. It may clear them when the disk is full, unless it granted lasting storage. Keep packages as backups.
- An export holds the whole song in memory: 20 minutes at most.
