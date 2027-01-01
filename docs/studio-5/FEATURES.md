# Feature list

Every feature that was asked for, with its state. 140 features: 101 verified, 35 partly implemented, 1 deferred, 3 blocked.

- **Verified**: built, and covered by automated tests in this repository that pass. Sound is measured, not listened to.
- **Implemented**: built and tried, without an automated test of its own.
- **Partly implemented**: works, with the gap that the notes name.
- **Deferred**: left out on purpose. **Blocked**: cannot be done or proven from here.

Nothing in this list was tried by real users, in Safari or Firefox, on a real phone, or with a real microphone.

Whether a browser can do it, how large it is, its value and what was advised is in [FINDINGS.md](FINDINGS.md). Dependencies
and licences are in [LICENCES.md](LICENCES.md).

## Creative freedom (section 2)

| Feature | State | Notes |
| --- | --- | --- |
| Delete any track: chords, melody, drums, bass, vocal, guitar, instrument, audio | Verified | Every ordinary channel, also the parts of the band. Only the master stays |
| Delete every track, down to an empty project | Verified |  |
| New empty project | Verified |  |
| Deleted generated tracks never come back by themselves | Verified |  |
| Turn a generated part into an editable track | Verified | "Turn into a track" writes chords, melody, bass or drums out as notes |
| Undo and redo of a deletion, with effects, routes and automation | Verified | Effects, sends, sidechains and automation come back with it |
| Safe clean-up of sidechains, buses and automation | Verified |  |
| Duplicate, reorder, rename and colour tracks | Partly implemented | By mouse, keyboard and menu. Dragging a track by finger is not built; the menu moves it |
| Track icons | Verified |  |
| Hide tracks | Verified |  |
| Select and delete several tracks | Verified |  |
| Track folders | Verified | One level; no folders inside folders. On a phone, solo of a folder is in its menu |
| Generated arrangement only on request | Verified |  |

## Recording (section 3)

| Feature | State | Notes |
| --- | --- | --- |
| Microphone recording | Partly implemented | Tested with a generated signal, down to the sample. No real microphone was tried |
| USB microphone and interface input choice | Partly implemented | Choice, format, level and refusal are tested with simulated devices. No real interface was tried |
| Several inputs at once | Partly implemented | Two inputs of one interface onto two tracks, in one step. Browsers do not promise more; two devices at once would drift |
| Guitar and bass input with amp | Partly implemented | Amp and cabinet are measured; no real guitar was plugged in |
| MIDI keyboard recording | Partly implemented | Notes, pedals, bend and wheels, tested with simulated messages. No real keyboard was tried. iPhones have no MIDI in the browser |
| Computer keyboard and on-screen keyboard recording | Verified | Also a playing surface for fingers: scale, piano, chords, pads |
| Arm, monitor, input meter, clip light | Verified |  |
| Metronome and adjustable count-in | Verified | Beat grouping, four levels, count-in inside the bar |
| Loop recording | Verified |  |
| Punch recording | Verified | Also while playing, when the track is armed already |
| Several takes and take folders | Verified |  |
| Comping | Verified | Swipe over takes, drag the joints, flatten. A comp of looped takes is not possible |
| Delay calibration and compensation | Partly implemented | Kept for each input, output, rate and buffer. The measurement was tested in a simulated loop, not over the air |
| Recovery of an interrupted recording | Verified | Takes of the open song are put back in place; those of other songs are kept in My Sounds |
| Permission handling and explanation | Verified |  |
| Recordings stay on the device | Verified |  |

## Audio editing (section 4)

| Feature | State | Notes |
| --- | --- | --- |
| Split, merge, duplicate, gain, fades | Verified |  |
| Automatic crossfades | Verified |  |
| Reverse, normalise, silence trim | Verified |  |
| Transient detection and editing | Verified |  |
| Audio quantise | Verified |  |
| Stretch, pitch and tempo match | Partly implemented | Keep formants works up to about A3 and gains little above it |
| Warp | Verified |  |
| Snap and grid | Verified |  |
| Ripple editing | Verified |  |
| Slip editing | Verified |  |
| Clip looping | Verified |  |
| Spectral view | Partly implemented | To look at, with a readout. Editing inside the spectrum is deferred |
| Audio to MIDI | Partly implemented | One voice at a time. Chords cannot be turned into notes |
| The original can always be brought back | Verified |  |

## Instruments (section 5)

| Feature | State | Notes |
| --- | --- | --- |
| Piano, electric piano, organ, strings, brass, woodwind, choir | Partly implemented | Recorded piano and electric piano, plus synthesised brass, woodwind and choir. There are no recorded orchestral samples |
| Synth lead, pad, bass, 808, plucked, bells, mallets | Verified |  |
| Drum kits, percussion, guitar, world, effects | Verified |  |
| Envelope, filter, velocity, polyphony, modulation | Partly implemented | Synths have all of it; sampler and SoundFont instruments have no LFO |
| Pitch bend and sustain | Partly implemented | Synths, piano and sampler keys. Samplers in pads mode ignore them |
| Own samples as instruments | Verified |  |
| SoundFont import | Partly implemented | SF2 with zones, loops, envelopes. Its LFOs, filter envelopes and modulators are not played; SF3 is refused. Only made-up test files were tried |

## MIDI (section 6)

| Feature | State | Notes |
| --- | --- | --- |
| Piano roll, several notes, velocity | Verified |  |
| Quantise, humanise, swing | Verified |  |
| Groove templates | Partly implemented | Up to 24, kept on this device, not in the song. Not from recordings |
| Chord detection, scale highlight and snap | Verified |  |
| Arpeggiator | Verified |  |
| Controller automation (CC) | Verified |  |
| MIDI learn | Partly implemented | Faders, pan, sends, blend, continuous effect settings and instrument knobs. Not switches or choices |
| MIDI import and export | Verified | As a new song. Import into the open song is deferred |
| Drum patterns and step sequencer | Verified | Rolls, shift, pitch, pan, triplets, swing for a lane |
| Chords made for you stay optional | Verified |  |

## Mixer (section 7)

| Feature | State | Notes |
| --- | --- | --- |
| Channel strips, pan, mute, solo | Verified |  |
| Peak, RMS and stereo meters | Verified |  |
| Inserts, sends before and after the fader | Verified |  |
| Aux, groups, master | Verified |  |
| Sidechain | Verified |  |
| Gain staging and phase invert | Verified | On narrow strips only shown, not edited |
| Mono check | Verified |  |
| Spectrum and correlation | Verified |  |
| LUFS | Verified |  |
| Peak hold and clip history | Verified | Kept while the mixer or the meters are open |

## Effects (section 8)

| Feature | State | Notes |
| --- | --- | --- |
| EQ and graphic EQ | Verified |  |
| Dynamic EQ | Verified |  |
| Compressor, limiter, gate, expander, multiband | Verified |  |
| Reverb and convolution reverb | Verified |  |
| Delay, chorus, flanger, phaser, tremolo, auto-pan | Verified |  |
| Distortion, saturation, bitcrusher | Verified |  |
| Stereo width, transient shaper, de-esser | Verified |  |
| Noise reduction | Partly implemented | Learns a profile on a track, not on a bus or the master |
| Pitch correction | Verified | Tested on synthetic voices only |
| Vocal doubling | Verified |  |
| Amp and cabinet | Verified |  |
| Presets, bypass and displays | Partly implemented | Every effect has presets and bypass; reverb, delay and filter have no picture |

## Vocal suite (section 9)

| Feature | State | Notes |
| --- | --- | --- |
| Vocal chain presets | Verified | Tested on synthetic voices only |
| Note by note pitch editing | Verified | Tested on synthetic voices only |
| Breath control | Partly implemented | Turns down found breaths; finds them in synthetic sound only so far |
| Alignment of doubles | Partly implemented | Tested on synthetic voices only |
| Harmonies | Partly implemented | Tested on synthetic voices only |

## Sampling and beats (section 10)

| Feature | State | Notes |
| --- | --- | --- |
| Chop by hits, grid or hand | Verified |  |
| Mapping to keys and pads | Verified |  |
| Own kits | Verified |  |
| Library search | Verified |  |
| Tempo match of samples | Verified | The matched copy keeps its tempo when the song changes later |
| Record over an instrumental | Verified | Workflow B |
| Pattern arrangement | Verified |  |
| Starter library of loops | Partly implemented | 42 loops and 14 single sounds, made by the app itself, no files. In 3/4 or 6/8 they are cut to fit |

## Arrangement (section 11)

| Feature | State | Notes |
| --- | --- | --- |
| Markers and sections | Verified |  |
| Tempo automation | Verified |  |
| Mixed metres everywhere | Partly implemented | Band, click, score and files follow. Band patterns are not written for each metre |
| Key changes | Partly implemented | For each section. Harmonic minor comes back from MIDI and MusicXML as minor |
| Transpose of the song | Verified |  |
| Chord track, optional accompaniment | Verified |  |
| Lyrics | Verified |  |
| Score, printed score and MusicXML | Partly implemented | Drums and lyrics are not in the MusicXML file |
| Project notes | Verified |  |
| Region and pattern arrangement | Partly implemented | Copied and moved regions leave their automation behind; cutting or inserting time takes it along |
| Automation curves | Partly implemented | Lines, steps, slow and fast curves; the bend cannot be adjusted |
| Automation recording | Verified | Volume, pan, sends, mute, effect settings with bypass and blend, and instrument knobs. Not drum pads, choices and voices |

## Modes (section 12)

| Feature | State | Notes |
| --- | --- | --- |
| Simple mode | Verified | Start screen, one big record button, a few knobs, three export formats |
| Studio mode | Verified |  |
| Advanced mode | Verified | Not every feature of the last weeks was weighed one by one for its level |
| Switching keeps all data | Verified | Workflow I. The same stored song, the same history, the same sound |

## Interface (section 13)

| Feature | State | Notes |
| --- | --- | --- |
| Resizable panels and collapsible inspectors | Verified |  |
| Editors side by side | Verified | Two, in Advanced |
| Zoom, context menus, drag and drop | Verified |  |
| Shortcuts and searchable commands | Verified | Search finds everyday words. The list of shortcuts is written from the running app |
| Accessibility | Partly implemented | Keyboard, names, contrast and focus are tested. No screen reader was tried |
| Phone and tablet | Partly implemented | Simulated fingers in Chrome at five sizes. No real device. A few targets are under 44 px |

## Performance (section 14)

| Feature | State | Notes |
| --- | --- | --- |
| Waveform analysis in a worker | Verified |  |
| Only visible tracks drawn | Partly implemented | Regions yes. Track heads and mixer strips are all drawn; the song limit is 64 tracks |
| Lazy loading | Verified |  |
| Memory clean-up | Partly implemented | Long plain recordings play from the disk; stretched, looped or reversed ones are held whole |
| Load monitor and dropout detection | Partly implemented | Finds dropouts and offers a cure. Browsers do not tell the audio load |
| Adaptive quality | Partly implemented | One button after dropouts: lighter playback, then freezing. Never by itself |
| Freeze and offline render | Verified |  |
| Crash recovery and autosave | Verified |  |
| Benchmarks | Verified | See BENCHMARKS.md |

## Projects and export (section 15)

| Feature | State | Notes |
| --- | --- | --- |
| Templates, recent, duplicate | Verified |  |
| Snapshots and version history | Verified |  |
| Packages and missing media | Verified |  |
| WAV with rate and depth | Verified |  |
| FLAC | Verified | 16 and 24 bit, by an encoder of our own, checked sample by sample |
| MP3 | Verified | 128 to 320 kbps, by LAME in WebAssembly, fetched when first used. Tested in Chrome only |
| MIDI, MusicXML | Verified |  |
| Stems, master, chosen region | Verified | A ringing note runs into the next section's file |
| Migration from version 4 with a kept copy | Verified | Workflow H |
| Save a copy for version 4 | Verified |  |

## Beat generation and production (version 5.1)

| Part | State | Notes |
| --- | --- | --- |
| Beat Generator workspace | Verified | 14 styles, 10 moods, tempo, key, scale, length, energy, complexity, swing, bass, drum variation, melody, instruments and their sounds |
| Request in words | Verified | Shows what each phrase did, and which words had no effect. English only |
| Whole arrangements | Verified | Intro, verses, hooks or drops, breakdowns and outro, with each part on its own track, and effects, sends and automation |
| One part or one section anew | Verified | Other tracks stay the same, and a part changed by hand is asked about first |
| Vocoder, pitch and formant shifter, tape delay | Verified | Measured, not listened to |
| Vocal and instrument chains | Verified | 57 chains, each within 2 LU of its input |
| Blend for every effect | Verified | The dry sound is delayed by the latency of the effect |
| Echo times as notes | Verified | Worked out at the tempo of the song when they are chosen |
| Any effect on any source | Verified | 12 kinds of source, buses and the master among them |
| Kits, sounds and loops | Verified | 11 kits, 78 sounds, 37 loops and 14 single sounds more, all synthesised |
| Recorded electric piano, clean guitar, drum kit, claps and shaker | Verified | Part of the app, credited in `SAMPLE-LICENSES.md` |
| Mastering workspace | Verified | New starting points for rap, trap and hip-hop. No preset has a target loudness |
| Instrumental and vocals only | Verified | Their sum is the mix where the master does not compress |
| Checks and credits in the export | Verified | Missing files, clipping, and where the sounds are from |
| Generation by a trained model | Not built | No model with cleared training data and a licence for commercial use was found. See `docs/beat-studio/RESEARCH-GENERATION.md` |

## Known problems (section 18)

| Feature | State | Notes |
| --- | --- | --- |
| Cloudflare preview builds | Blocked | A likely cause is fixed. Only a pushed branch can prove it, which needs approval |
| Unexplained browser closures | Partly implemented | Not reproduced in the full runs of this version. The cause was not proven |
| Safari and Firefox | Blocked | Not tested. Their test browsers are a download that needs approval, and WebKit is not Safari |
| Real microphone and listening tests | Blocked | Needs a person with a microphone, an instrument and ears |
