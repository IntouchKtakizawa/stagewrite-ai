**Recommendation: (a).** Extend the native AudioBufferSourceNode sampler and add worker pre-resampling. Keep an AudioWorklet as fallback if source counts or bend quality prove inadequate.

Labels: [M] measured, [C] calculated, [D] design default to tune by ear. [M] is headless Chrome 159, offline, M1 Pro, % of real time. Allow 2-4x for ordinary laptops (assumption). Firefox and Safari were read in source, not run.

## Why
- Bend, `Led` automation, glide, freeze and export already drive native AudioParams through one code path.
- CPU [M], stereo sources with 4 gains each:

| Sources | Rate 1 | Resampled | Resampled + filter + bend |
|---|---|---|---|
| 64 | 2.6% | 4.5% | 9.8% |
| 128 | 5.2% | 9.0% | 19.8% |
| 256 | 10.8% | 18.2% | 44.1% |

- Interpolation is the weak point. [Chrome](https://github.com/chromium/chromium/blob/main/third_party/blink/renderer/modules/webaudio/audio_buffer_source_handler.cc) and [WebKit](https://github.com/WebKit/WebKit/blob/main/Source/WebCore/Modules/webaudio/AudioBufferSourceNode.cpp) are linear. [Firefox](https://github.com/mozilla-firefox/firefox/blob/main/dom/media/webaudio/AudioBufferSourceNode.cpp) uses Speex at minimum quality.
- Linear error [C]: -52 dBc at 2 kHz, -40 at 4 kHz, -27 at 8 kHz. Treble loss is 0.8 dB at 8 kHz, 3.3 dB at 16 kHz.
- At rate 1 on a whole-frame start, output was bit-exact [M]. A half-frame start lost 3 dB at 12 kHz [M], so pre-resampling needs frame-aligned starts.

## Rejected
- **Custom worklet:** rewrites voices, bend and automation, and copies samples into each context. Not benchmarked.
- **[sfizz-webaudio](https://github.com/sfztools/sfizz-webaudio)** (MIT; [core](https://github.com/sfztools/sfizz) BSD-2): 1.42 MB WASM, loads samples in full, `noteOn` has no timestamp, no offline path found.
- **FluidSynth via [js-synthesizer](https://github.com/jet2jet/js-synthesizer)** (wrapper BSD-3, engine LGPL-2.1): 572 kB, or 2.37 MB with SF3. Renders to buffers, but SoundFont-based, and LGPL adds obligations to an MIT app.
- **[SpessaSynth](https://github.com/spessasus/spessasynth_core)** (Apache-2.0): active, offline export, Hermite by default, 815 kB processor. SoundFont/DLS engine that would replace our voice path.
- **[smplr](https://github.com/danigb/smplr)** (MIT, 1.3.0): offline rendering, but same native interpolation, and round robin advances per call.
- **[WAM](https://github.com/webaudiomodules/wam-examples)** (examples MIT): a plugin standard. I verified no suitable sampler.

Per-note articulation in the three synth engines was not verified.

## Fix first (from the code)
1. `samples.ts` caches by path, not sample rate, so an export at another rate reuses a wrong-rate buffer.
2. `sounds.ts` evicts past 384 MiB, and an evicted sound becomes a silent note. Pin everything the song or export uses.
3. Live caps voices at 32/56/96, export at 256. `Player` also defaults to `Math.random` for humanize and drum takes. Promise identical note decisions and timing, not bit-identical audio.
4. `zones.ts` `together()` has no `release`. `ringOf` counts only effects, so it must include resonance.
5. `perform` drops `RenderedNote.held`, which release samples and key noise need.

## Numbers
- **Velocity layers [D]:** crossfade ±6 MIDI velocity around each boundary, one layer elsewhere. Match onsets within 1 ms. Reuse the correlation-corrected blend in `crossfadeLoop`. With 5 layers, about 1.4 sources per note on average [C], assuming evenly spread velocities.
- **Round robin:** a plain hash still repeats about 1/N of the time. In the arrangement, before mute or range filtering, number strikes `k` per (channel, pitch), sorted by tick with a fixed tie-break.
  - N=2: alternate.
  - N≥3: cycle `floor(k/N)` uses a permutation seeded by (channel, pitch, cycle). If its first take equals the previous cycle's last, swap its first two.
  - Pass the take through `perform` and `PatchNote`. Hand-played notes use a counter.
- **Release samples [D]:** start at damper time. Gain = velocity gain × 10^(-d·t/20), t = seconds since strike, d = 3 dB/s bass to 10 dB/s treble. Skip below -36 dB. Fade the main voice over 60-120 ms. Stealing and stop must cancel scheduled releases.
- **Pedal [D]:** `pedalled()` is on/off at 0.5. Instead: ≤0.25 damped, ≥0.75 held, between them release runs logarithmically from 0.2 s to 12 s. Precompute segments from pedal points.
- **Sympathetic resonance:** one convolver per pedalled channel, never per voice. 1.5 s stereo impulse response, `normalize=false`, wet -26 dB, feed ramps 30 ms down and 80 ms up [D]. It cost 2.0%, 3 s cost 3.8%, a 24-biquad bank 2.1% [M]. Avoid native combs: delay loops cannot be shorter than 128 frames, so they stop at 375 Hz at 48 kHz.
- **Note-off noise [D]:** at key-up, not damper time. -30 to -38 dB, 3 takes, off in the two lower modes.
- **Legato [D]:** choose the previous note in the arrangement, not from `glideFrom`, which depends on what has already played. Equal-power crossfade 40 ms (25-80), new sample entering 60-100 ms past its attack, glide 50 ms (30-120).
- **Loops [D]:** crossfade 50-150 ms, at most half the loop. Blend before resampling, then adjust the ratio so the loop is a whole number of frames. That costs ≤0.1 cent for loops over 9,600 frames [C].
- **Stealing [D]:** fade 8 ms, 15 ms for bass. Count sources, not notes. Take inaudible, then released, then quietest, then oldest.
- **Interpolation remedy:** a worker makes one buffer per (sample, semitone, tune, rate) used by the song. 32-tap Kaiser sinc, β≈9, 512 phases, cutoff lowered when pitching up [D]. Round start and offset to whole frames from a frame-aligned transport origin. I did not read the live transport, so check its anchor. For bent or gliding notes, a 2x-oversampled buffer gains about 12 dB for twice the memory [C]. Play the original until ready; export waits.

**Memory:** 48 kHz stereo is 0.37 MiB/s. 40 pitches × 3 layers × 3 takes × 10 s is about 1.3 GiB [C], so resample only combinations in use.

| Live mode [D] | Decoded budget | Sources | Layers / takes | Pre-resample |
|---|---|---|---|---|
| Light | 96 MiB | 32 | 1 / 1, mono | no |
| Standard | 192 MiB | 64 | 2 / 2 | sustained notes |
| High | 384 MiB | 96 | 3 / 3 | all used notes |
| Studio | 768 MiB, only if `deviceMemory` ≥ 8 | 128 | all | all, plus 2x for bends |

Modes are for live only. `quality.ts` says exports are always made in full, so export loads everything and must add sampler memory to `memoryNeeded`, which now counts only clips and output.

**Load time:** not measured. Fetch the layers and takes the song uses first, the rest when idle.

No repo files were changed and nothing was installed. Web sources, including the sfizz WASM, were fetched only to read or measure.
