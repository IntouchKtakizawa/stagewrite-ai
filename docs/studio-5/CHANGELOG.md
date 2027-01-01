# StageWrite Studio 5

## 5.1.0-beta.1

Not released yet. Everything here is on the branch `feat/beat-studio`.

### New

- **Beat Generator.** A few words or settings become a whole song: drums, percussion, bass, chords, pads, melodies and transitions, each on its own track with notes that can be edited. Single parts and sections can be written anew. It works by rules on the device, without a service.
- **Effects.** A vocoder, a pitch and formant shifter for chords, and a tape delay. Every effect can be blended with the dry sound, and echoes can be set as note lengths.
- **Chains.** 28 more, among them Modern Rap Vocal, Melodic Trap Vocal, Airy Pop Vocal, Robotic Vocal, Hard 808 and Lo-Fi Keys.
- **Sounds.** 11 drum kits, 78 synthesiser sounds, 37 loops and 14 single sounds, a recorded electric piano, a clean guitar, an acoustic drum kit, claps and a shaker.
- **Automation** of instrument knobs, bypass and mute.
- **Mastering** has a workspace of its own, with starting points for rap, trap and hip-hop.
- **Export** as MP3, as an instrumental and as vocals only, with a check for clipping and a list of where the sounds are from.

### Changed

- About a dozen effect chains were set to an even loudness, so adding one sounds a little different than before. Songs that have them already are not touched.
- "Share song" makes an MP3 in browsers that cannot make AAC. It was a FLAC.
- Mastering moved from a page of the mixer to a tab. A key of your own for it has to be set again.

## 5.0.0-beta.1

Version 5.0.0-beta.1. Not released yet. Everything here is on the branch `feat/studio-5`.

## New

- **Three levels**: Simple, Studio and Advanced over the same song. Switching changes what is shown, never the song. First visits begin in Simple on a start screen; people with songs keep everything in sight.
- **Every track can go.** Chords, melody, bass and drums can be deleted like any other track, down to an empty song, and stay deleted. A part of the band can be turned into a track with notes to edit. There are folders, icons, hidden tracks and a choice of several tracks at once.
- **Recording**: takes under their track, the best parts chosen by swiping, punching in while playing, two tracks at once from one interface, input level and clip light, delay kept for each device, monitoring with little delay, the last minute kept if wanted, and clear steps when the microphone is refused.
- **Timeline**: several regions chosen, cut, copied, moved and slipped together, snapping to more than the grid, gaps closed, time cut out or put in, fades where recordings meet.
- **Audio editing**: hits found and fitted to the beat, breaths turned down, doubles lined up, harmonies, notes from a sung or played line, a spectrum to look at.
- **Instruments**: SoundFont import, instruments made of several recordings, 808s, percussion and effects sounds, more families.
- **MIDI**: pedal, bend, wheel and pressure, knobs that learn, grooves, strum, chop, flam, humanise, chord stamps, arpeggiator, ghost notes of other tracks.
- **Beats**: rolls, timing, pitch and pan of a step, triplets, swing for a lane, note repeat, a beat for one section, chopped samples written as a pattern, a library of starter loops made by the app.
- **Effects**: graphic and dynamic equaliser, noise reduction with a learned profile, vocal chains, macro knobs, pictures of what they do.
- **Mixer**: true peak, average, loudness, correlation, scope, spectrum, a history of overs, a reference track, mono, polarity and input level. Faders, pan, sends and effect settings can be recorded as automation.
- **Music**: key changes, grouped beats and mixed metres in the click, the band, the score and the files.
- **Export**: FLAC, AAC, Opus, a file for each section, loudness targets, names and markers inside files, one step to a small file to share.
- **Projects**: notes, copies in a folder on this computer, stems imported as tracks, a copy for version 4.
- **Audio health**: says when playback skips and offers one button to make it lighter. The output device can be chosen.

## Fixed

- The first beat of an export was up to 8 dB too quiet. This is so in version 4 too.
- After the page was held up, recordings that were sounding were started a second time over themselves.
- A hit at the very start of a stretched or tuned recording was all but lost.
- With the mixer open, playback drew 15 frames a second on a computer slowed down six times, and now draws 60.
- Deleting a recording could bring a rejected take back, and singing only an opening again silenced the rest of the first take.
- Recordings in later sections stayed behind when an earlier section became longer.
- Another metre pulled the chords and the written notes of a section apart and cut its last note.
- Instruments of the library were written as a grand piano into MIDI and MusicXML files, and markers were left out.
- Space pressed the last clicked button after a dialog instead of starting the song.
- The tuner always listened to the first input, whatever was chosen for recording.
- A likely cause of the failing Cloudflare previews: `wrangler.jsonc` had no `previews`. Only a pushed branch can prove it.

## Changed

- "Normalise" in the export dialog means a true peak of -1 dB.
- 808 basses start 12 dB louder when they are chosen, so that they stand beside a kit. That includes the two of version 4. Songs that already use one sound as before.
- In a section with written notes, another metre moves only the bar lines. Sections with nothing but chords fill their bars anew.
- "Turn into a track" writes the beat as patterns for the step editor.
- "Record something" begins with a bar of count-in.
- Q and Quantise work on the whole part when no note is chosen.
- Record uses the prepared or chosen audio track instead of always adding one.

What does not work, or was not tried, is in [LIMITATIONS.md](LIMITATIONS.md) and [FEATURES.md](FEATURES.md).
