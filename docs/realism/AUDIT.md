# Audit of instrument realism

Branch `feat/instrument-realism`. This audit is from reading the code and the sample files. Nobody listened to the sounds. Line numbers are those of commit 4e6accf. The exception is `src/state/format.ts` and `src/state/schema.ts`: they had uncommitted changes during the audit, and their line numbers can move.

The verdicts are:

- **REPLACE**: the sound stands for a real instrument. It should be played from recordings. Some of these sounds reuse the recordings of another one and add effects.
- **IMPROVE**: keep the source and improve the synthesis or the way it is played.
- **KEEP**: the sound is electronic on purpose.

The verdicts are a judgement. The faults and the counts of files come from the code.

## Summary

| Part | REPLACE | IMPROVE | KEEP | All |
|---|---|---|---|---|
| Built-in instruments | 12 | 1 | 3 | 16 |
| Recorded sets | 1 | 1 | 0 | 2 |
| Keyboards | 37 | 7 | 22 | 66 |
| Guitars | 34 | 0 | 0 | 34 |
| Bass | 13 | 1 | 51 | 65 |
| Orchestral | 61 | 1 | 8 | 70 |
| Modern Synths | 1 | 2 | 109 | 112 |
| Percussion presets | 27 | 1 | 10 | 38 |
| Drum kits | 10 | 1 | 17 | 28 |
| **All** | 196 | 15 | 220 | 431 |

Main findings:

1. The built-in piano has 5 recordings for 88 keys. The top key is stretched by 24 semitones. The built-in electric guitars have 3 recordings each, and the bass has 3.
2. No built-in instrument has more than one loudness layer. A soft note is a loud note through a lowpass filter.
3. Nothing takes turns between recordings. The same note at the same loudness is the same sound each time. Band drums pick at random, and the same one can come twice.
4. No instrument has a sound for releasing a key or a string.
5. The generator cannot choose a recorded set or a recorded kit.
6. The recorded files may weigh 5,000,000 bytes at most, by a test. They weigh 4,944,716 bytes. About 55 kB is left. No new instrument fits until this limit changes.
7. Two tests require exactly one recording for each key and loudness. Round robin needs a change to the tests and to the data type.
8. 125 sounds with the verdict REPLACE have "Modelled" or "Synth" in their name. These names are honest now. They are wrong once the sound is recorded.

## Faults

The codes are used in the tables.

| Code | Fault | Where |
|---|---|---|
| F1 | One loudness layer or one timbre. Velocity changes level, and for some sounds a filter or the FM brightness. | `src/audio/voices.ts:338-345`, `src/audio/instruments/synth/index.ts:204`, `:314`, `:344` |
| F2 | No round robin. A repeated note is identical. | `src/audio/samples.ts:48-56`, `:78-83`, `src/audio/instruments/synth/index.ts:253-256` |
| F3 | The wave is static. Vibrato and tremolo are an LFO of fixed speed. | `src/audio/voices.ts:200-204`, `:229-246`, `src/audio/instruments/synth/index.ts:136-180` |
| F4 | No release sound: no damper, key-up or string noise. The note fades by a fixed time. | `src/audio/voices.ts:317`, `src/audio/instruments/sets.ts:142` |
| F5 | Fixed envelope for every sampled built-in: 4 ms attack, full sustain, release 0.09 s (bass), 0.28 s (piano) or 0.35 s. | `src/audio/voices.ts:337` |
| F6 | Short recordings without a loop. Piano, guitar and bass files last 3.16 s, and the ukulele files 1.1 to 3.25 s. A note 24 semitones up lasts about 0.8 s. A long held note stops early. | `src/audio/voices.ts:332-335` |
| F7 | Band drums pick a recording at random, not by loudness. High, middle and low tom are one list, so a fill plays them in random order. The ride lasts 0.84 s. | `src/audio/player.ts:141`, `src/audio/samples.ts:86-88`, `src/audio/presets.ts:148-156` |
| F8 | Hard switch between loudness layers, no blend, no round robin. | `src/audio/instruments/sets.ts:134-137` |
| F9 | Recorded hits are chosen by velocity only. Most hits have one recording. Toms, crash, ride, ride bell, tambourine and cowbell of the recorded kit are synthesised. | `src/audio/instruments/hits.ts:40-44`, `:52`, `:65` |
| F10 | Synthesised cymbals and hats are six square waves and noise. | `src/audio/instruments/drums.ts:41-45`, `:86-98` |
| F11 | Each synthesised drum is rendered once, in mono, with a fixed seed. Every hit is identical. Velocity changes level only. | `src/audio/instruments/drums.ts:138-150`, `src/audio/instruments/pads.ts:41` |
| F12 | Bowed, blown and struck sounds come from oscillators. No bow or tongue attack, no legato, no change of articulation. | `src/audio/voices.ts:155`, `:214-221`, `:229-246`, `src/audio/instruments/synth/index.ts:136-180` |
| F13 | The string model has a seed fixed by key and no fret, finger or release noise. All keys are levelled alike. | `src/audio/instruments/synth/pluck.ts:45`, `:71-77`, `:100` |
| F14 | The modal model is a sum of decaying sine partials with a seed fixed by key. It lasts 7 s at most. Strings do not excite each other. | `src/audio/instruments/synth/modal.ts:64-94` |

### Faults in how the band plays

These faults remain with better recordings.

| Fault | Where |
|---|---|
| A strum always goes string by string with a gap of 16 ms (3 ms for keys). The gap does not follow tempo or loudness. | `src/audio/arrange.ts:172` |
| Every string of a strum has the same velocity. An up stroke plays all strings in reverse order. | `src/audio/arrange.ts:183` |
| One fixed strum pattern for 4/4. | `src/audio/arrange.ts:98` |
| The guitar shape is the first one found, and is the same for clean and distorted guitars. | `src/audio/arrange.ts:65-70` |
| Arpeggio notes have velocity 0.6, and walking bass notes 0.75. | `src/audio/arrange.ts:221`, `:261` |
| The band bass is always the built-in `bass`, unless the channel has a patch. | `src/audio/arrange.ts:230` |
| A crash plays at every pass of a section. The fill is always the same. Drum velocities are 1 or 0.78. | `src/audio/arrange.ts:282`, `:287`, `:290` |
| Humanize is plain random: up to 7 ms early or late, and 85 to 100 % of the velocity, so never louder. It has no memory from note to note. Each string of a chord moves alone. | `src/audio/player.ts:153-155` |
| Humanize works only for chords, bass and drums. Written tracks are not changed. | `src/audio/player.ts:153` |

What already works: a closed hat stops an open one in the band (`src/audio/player.ts:139-140`), and kits have choke groups.

## What to record

| Group | Real instrument | Recordings needed | Sounds |
|---|---|---|---|
| piano | Acoustic grand piano | sustain at 4 or more loudnesses, one recording every 3 semitones, release and pedal noise | `band-piano`, `piano-concert`, `piano-warm`, `piano-staccato`, `piano-tape`, `piano-dust`, `piano-night`, `piano-dance`, `bass-piano` |
| upright | Upright piano | sustain at 3 loudnesses, release noise | `piano-upright` |
| felt | Upright piano with felt | soft sustain at 2 to 3 loudnesses, key and hammer noise | `piano-felt` |
| tack | Tack or saloon piano | sustain at 2 loudnesses, slightly detuned. An upright with effects is an acceptable stand-in | `piano-honky`, `piano-tack` |
| tine | Tine electric piano | use the bundled jRhodes3d set (up to 5 loudnesses); add key-up noise | `band-epiano`, `ep-tine`, `ep-bark`, `ep-mellow`, `ep-wah`, `ep-lofi`, `ep-phase`, `ep-dust`, `bass-tines` |
| reed | Reed electric piano (Wurlitzer type) | sustain at 3 loudnesses, key-up noise | `ep-reed` |
| harpsi | Harpsichord | 8-foot stop, lute stop, two stops coupled, key-up noise | `harpsi-single`, `harpsi-lute`, `harpsi-double` |
| clav | Clavinet | sustain at 3 loudnesses, muted, key-up noise | `clav-funk`, `clav-wah`, `clav-dirty` |
| clavichord | Clavichord | sustain at 2 to 3 loudnesses | `clavichord` |
| celesta | Celesta | strike at 2 to 3 loudnesses | `celesta` |
| musicbox | Music box | single pluck with 2 to 3 takes | `music-box`, `music-box-old` |
| toypiano | Toy piano | strike at 2 loudnesses, key noise | `toy-piano` |
| pipeorgan | Pipe organ | looped sustain per stop (principal, flute, reed, full), release with room | `organ-pipe`, `organ-cathedral`, `organ-flutes`, `organ-reeds` |
| reedorgan | Harmonium, accordion and melodica | looped sustain for each instrument, 2 loudnesses, bellows and key noise | `harmonium`, `accordion`, `melodica` |
| nylon | Classical (nylon) guitar | finger pluck at 3 loudnesses with 2 or more takes, near the bridge, muted, slide and fret noise | `band-guitar-nylon`, `gtr-nylon`, `gtr-nylon-bright`, `gtr-dust` |
| steel | Steel-string acoustic guitar | pick and finger at 3 loudnesses with 2 or more takes, muted, strum down and up, fret noise | `gtr-steel`, `gtr-steel-soft`, `gtr-parlour` |
| twelve | Twelve-string guitar | pick at 2 to 3 loudnesses, strum down and up | `gtr-twelve` |
| ukulele | Ukulele | pluck at 2 to 3 loudnesses, strum down and up, muted | `band-ukulele`, `ukulele` |
| folkpluck | Mandolin, banjo and resonator guitar | pluck at 2 to 3 loudnesses with 2 takes; tremolo for mandolin; slide for resonator | `mandolin`, `banjo`, `gtr-resonator` |
| egtr | Electric guitar | direct signal for neck and bridge pickup at 3 loudnesses with 2 takes, palm mute, dead note, harmonics, slide; amplifier and effects are added in the app | `band-guitar-clean`, `recorded-guitar`, `gtr-clean`, `gtr-neck`, `gtr-twang`, `gtr-funk`, `gtr-palm`, `gtr-harmonics`, `gtr-baritone`, `band-guitar-overdrive`, `band-guitar-distortion`, `gtr-crunch`, `gtr-lead`, `gtr-heavy`, `gtr-tremolo`, `gtr-chorus`, `gtr-wah`, `gtr-fuzz`, `gtr-swell` |
| jazzgtr | Hollow-body jazz guitar | neck pickup at 3 loudnesses with 2 takes, muted | `band-guitar-jazz`, `gtr-jazzbox` |
| worldpluck | Sitar, koto, shamisen, oud, lute, pipa and bouzouki | pluck at 2 to 3 loudnesses for each instrument; drone strings for sitar; tremolo for pipa and bouzouki | `sitar`, `koto`, `shamisen`, `oud`, `lute`, `pipa`, `bouzouki` |
| ebass | Electric bass guitar | finger, pick, slap and pop, palm mute, fretless; 3 loudnesses with 2 takes, dead notes, release noise | `band-bass`, `bass-finger`, `bass-pick`, `bass-slap`, `bass-mute`, `bass-fretless`, `bass-fuzz`, `bass-metal`, `bass-dust` |
| acbassgtr | Acoustic bass guitar | finger pluck at 3 loudnesses | `bass-acoustic-gtr` |
| upbass | Double bass, plucked | pizzicato at 3 loudnesses with 2 takes, slap, release noise | `bass-upright`, `bass-upright-slap` |
| ensstr | String section | looped sustain at 2 to 3 loudnesses, legato, staccato, spiccato, marcato, pizzicato, tremolo, muted; short notes with 2 or more takes | `band-strings`, `strings-ensemble`, `strings-warm`, `strings-bright`, `strings-short`, `strings-pluck`, `strings-tremolo`, `strings-muted`, `strings-low`, `strings-spiccato`, `strings-marcato`, `strings-octaves`, `strings-swell`, `strings-dust`, `strings-night` |
| solostr | Solo violin, viola, cello and double bass | sustain with and without vibrato at 2 to 3 loudnesses, legato, staccato, pizzicato | `violin`, `viola`, `cello`, `contrabass` |
| folkstr | Fiddle and erhu | sustain with vibrato, slide, short bow | `fiddle`, `erhu` |
| brass | Trumpet, trombone, French horn and tuba | sustain at 3 loudnesses, staccato with 2 takes, muted trumpet | `trumpet`, `trumpet-muted`, `trombone`, `horn`, `tuba` |
| brassens | Brass section | sustain at 3 loudnesses, staccato with 2 takes, swell, fall, low film brass | `brass-section`, `brass-stab`, `brass-film`, `brass-swell`, `brass-fall`, `brass-dust` |
| wood | Flute, alto flute, piccolo, oboe, cor anglais, clarinet, bass clarinet and bassoon | sustain with and without vibrato at 2 to 3 loudnesses, staccato, legato | `flute`, `flute-alto`, `piccolo`, `oboe`, `cor-anglais`, `clarinet`, `clarinet-bass`, `bassoon`, `flute-dust` |
| sax | Tenor and soprano saxophone | sustain at 3 loudnesses, legato, staccato, growl or fall | `sax-tenor`, `sax-soprano` |
| folkwind | Recorder, pan flute, shakuhachi, ocarina, tin whistle and bagpipe | sustain with breath attack, short note; drones for bagpipe | `recorder`, `pan-flute`, `shakuhachi`, `ocarina`, `whistle`, `bagpipe` |
| choir | Choir | looped ah, oo and ee for women, men and children, 2 loudnesses, short ah | `choir-ah`, `choir-oo`, `choir-ee`, `choir-boys`, `choir-low`, `choir-stab`, `choir-night` |
| voice | Solo singer | ah and oo with vibrato, legato | `voice-solo` |
| harp | Concert harp, lever harp and psaltery | pluck at 2 to 3 loudnesses, glissando for concert harp | `harp`, `harp-celtic`, `psaltery` |
| timpani | Timpani | hit at 3 to 4 loudnesses with 2 takes, soft and hard mallet, roll | `timpani`, `timpani-hard` |
| marimba | Marimba and bass marimba | soft and hard mallet at 3 loudnesses, 2 takes | `marimba`, `marimba-hard`, `marimba-bass` |
| vibes | Vibraphone | strike at 3 loudnesses with the motor off, bowed, damper noise; the motor is added in the app | `band-vibraphone`, `vibraphone`, `vibraphone-dry`, `vibraphone-bowed` |
| xylo | Xylophone and glockenspiel | strike at 2 to 3 loudnesses, 2 takes | `xylophone`, `glockenspiel` |
| kalimba | Kalimba | thumb pluck at 2 to 3 loudnesses, 2 takes | `kalimba`, `kalimba-buzz` |
| worldmallet | Steel pan, balafon, log drum and gamelan | strike at 2 to 3 loudnesses for each instrument; log drum means the wooden slit drum | `steel-pan`, `log-drum`, `balafon`, `gamelan`, `gamelan-low` |
| hammered | Hammered dulcimer and cimbalom | strike at 2 to 3 loudnesses, tremolo | `dulcimer`, `cimbalom` |
| handperc | Taiko, hand drums, temple blocks and bamboo | hits at 3 or more loudnesses with 3 takes | `perc-taiko`, `perc-hand-drum`, `perc-temple`, `perc-pipe` |
| bells | Tubular bells, church bell, hand bells, singing bowl and gong | strike at 2 loudnesses with the full decay; rubbed singing bowl | `tubular-bells`, `church-bell`, `hand-bells`, `singing-bowl`, `gong`, `bell-dust` |
| orchhit | Orchestra hit | short full-orchestra chord, or layers of the string, brass and timpani recordings | `stab-orchestra` |
| kitac | Acoustic drum kit | kick, snare, rim, cross stick, closed, half-open, open and pedal hat, 3 toms, ride, ride bell, 2 crashes; 4 or more loudnesses and 3 or more takes for each hit | `band-drums`, `kit-studio`, `kit-rock`, `kit-seventies`, `kit-recorded`, `kit-dusty`, `kit-boombap`, `kit-lofi` |
| kitbrush | Jazz kit with brushes | brush tap, sweep, kick, hat, ride; 3 loudnesses, 3 takes | `kit-brushes` |
| handset | Hand percussion | congas, bongos, shakers, tambourine, cabasa, triangle, wood blocks, claps; 3 loudnesses, 3 takes | `kit-hands` |
| orchperc | Concert percussion | bass drum, snare and roll, clash and suspended cymbals, triangle, tambourine; 3 or more loudnesses | `kit-orchestra` |

Ids that start with `band-` are built-in instruments. `vibraphone` and `ukulele` exist twice: once as a built-in and once as a preset.

## All sounds

"Claims a real instrument" has three values. "yes": the name is that of a real instrument, acoustic or electric, without a hint that it is made. "labelled": the name says "Modelled", "Synth" or "Digital". "no": it does not claim one.

"Generator": "style" means that the id is in the sound lists of the styles (`src/music/generate/styles.ts`). "text" means that it is in `src/music/generate/request.ts` or `sound.ts`. This is a plain text match, and ids of kits are searched without `kit-`, so a short kit name such as `house` can also match the name of a style. "band" marks the built-ins. The generator uses them only as the instrument behind a preset.

### Built-in instruments

| Id | Name shown | How it is made | Claims a real instrument | Faults | Generator | Verdict | Real instrument, or what to do |
|---|---|---|---|---|---|---|---|
| `piano` | Grand piano | Keys. 5 recordings, 1 loudness; stretch +24 / -15 (6 between) | yes | F1 F2 F4 F5 F6 | band | REPLACE | Acoustic grand piano (group piano) |
| `epiano` | Electric piano | Keys. 2 FM pairs | yes | F1 F3 F4 F12 | band | REPLACE | Tine electric piano (group tine) |
| `organ` | Organ | Keys. drawbar wave, percussion, 5.9 Hz LFO | yes | F1 F3 F4 F12 | band | IMPROVE | Model the tonewheels, key click, percussion and a rotary speaker with two speeds and ramp time. |
| `vibraphone` | Vibraphone | Mallets. 3 sine partials (1, 4, 10), 5 Hz tremolo | yes | F1 F3 F4 F12 | band | REPLACE | Vibraphone (group vibes) |
| `guitar-clean` | Clean electric guitar | Guitars. 3 recordings, 1 loudness; stretch +14 / -8 | yes | F1 F2 F4 F5 F6 | band | REPLACE | Electric guitar (group egtr) |
| `guitar-nylon` | Nylon guitar | Guitars. 3 recordings, 1 loudness; stretch +11 / -8 | yes | F1 F2 F4 F5 F6 | band | REPLACE | Classical (nylon) guitar (group nylon) |
| `guitar-jazz` | Jazz guitar | Guitars. 3 recordings, 1 loudness; stretch +14 / -8 | yes | F1 F2 F4 F5 F6 | band | REPLACE | Hollow-body jazz guitar (group jazzgtr) |
| `guitar-overdrive` | Overdriven guitar | Guitars. 3 recordings, 1 loudness; stretch +14 / -8 | yes | F1 F2 F4 F5 F6 | band | REPLACE | Same recordings, then effects in the app. Electric guitar (group egtr) |
| `guitar-distortion` | Distorted guitar | Guitars. 3 recordings, 1 loudness; stretch +14 / -8 | yes | F1 F2 F4 F5 F6 | band | REPLACE | Same recordings, then effects in the app. Electric guitar (group egtr) |
| `ukulele` | Ukulele | Guitars. 5 recordings, 1 loudness; stretch 7 between, +4 at the top | yes | F1 F2 F4 F5 F6 | band | REPLACE | Ukulele (group ukulele) |
| `strings` | String ensemble | Strings. 4 detuned saws and a lowpass | yes | F1 F3 F4 F12 | band | REPLACE | String section (group ensstr) |
| `pad` | Synth pad | Synths. oscillators | no | - | band | KEEP | Electronic on purpose. |
| `lead` | Synth lead | Synths. oscillators | no | - | band | KEEP | Electronic on purpose. |
| `bass` | Electric bass | Bass. 3 recordings, 1 loudness; stretch +19 at the top, 6 between | yes | F1 F2 F4 F5 F6 | band | REPLACE | Electric bass guitar (group ebass) |
| `synthbass` | Synth bass | Bass. oscillators | no | - | band | KEEP | Electronic on purpose. |
| `DRUM_FILES` | Band drums | Drums. 11 recordings: snare 2, hat 2, tom 3, the rest 1; 1 loudness | yes | F1 F7 | - | REPLACE | Acoustic drum kit (group kitac) |

### Recorded sets

| Id | Name shown | How it is made | Claims a real instrument | Faults | Generator | Verdict | Real instrument, or what to do |
|---|---|---|---|---|---|---|---|
| `recorded-epiano` | Recorded electric piano | Keyboards. 65 recordings, up to 5 loudnesses; stretch about 3, +7 at key 103 | yes | F4 F8 | - | IMPROVE | Recordings stay. Add key-up sounds, blending between loudness layers, and fill the top keys. |
| `recorded-guitar` | Recorded clean guitar | Guitars. 13 recordings, 1 loudness; stretch 3, no limit above key 85 | yes | F1 F2 F4 F8 | - | REPLACE | Electric guitar (group egtr) |

### Keyboards

| Id | Name shown | How it is made | Claims a real instrument | Faults | Generator | Verdict | Real instrument, or what to do |
|---|---|---|---|---|---|---|---|
| `piano-concert` | Modelled concert piano | modal: sum of decaying sines, 1 render per key | labelled | F1 F2 F4 F14 | text | REPLACE | Acoustic grand piano (group piano) |
| `piano-warm` | Modelled warm piano | modal: sum of decaying sines, 1 render per key | labelled | F1 F2 F4 F14 | style, text | REPLACE | Acoustic grand piano (group piano) |
| `piano-upright` | Modelled upright piano | modal: sum of decaying sines, 1 render per key | labelled | F1 F2 F4 F14 | style, text | REPLACE | Upright piano (group upright) |
| `piano-felt` | Modelled felt piano | modal: sum of decaying sines, 1 render per key | labelled | F1 F2 F4 F14 | style, text | REPLACE | Upright piano with felt (group felt) |
| `piano-honky` | Modelled saloon piano | modal: sum of decaying sines, 1 render per key | labelled | F1 F2 F4 F14 | - | REPLACE | Tack or saloon piano (group tack) |
| `piano-tack` | Modelled tack piano | modal: sum of decaying sines, 1 render per key | labelled | F1 F2 F4 F14 | - | REPLACE | Tack or saloon piano (group tack) |
| `piano-staccato` | Modelled muted piano | modal: sum of decaying sines, 1 render per key | labelled | F1 F2 F4 F14 | style | REPLACE | Acoustic grand piano (group piano) |
| `piano-glassy` | Glassy hybrid piano | modal: sum of decaying sines, 1 render per key | yes | F1 F2 F4 F14 | style, text | IMPROVE | A hybrid on purpose. Add variation between notes and real hammer noise. |
| `piano-tape` | Wobbling tape piano | modal: sum of decaying sines, 1 render per key | yes | F1 F2 F4 F14 | text | REPLACE | Same recordings, then effects in the app. Acoustic grand piano (group piano) |
| `piano-drone` | Bowed piano | modal: sum of decaying sines, 1 render per key | yes | F1 F2 F4 F14 | style, text | IMPROVE | Bowed piano. Add bow noise and slow beating. |
| `piano-dust` | Worn modelled piano | modal: sum of decaying sines, 1 render per key | labelled | F1 F2 F4 F14 | style | REPLACE | Same recordings, then effects in the app. Acoustic grand piano (group piano) |
| `piano-night` | Dark modelled piano | modal: sum of decaying sines, 1 render per key | labelled | F1 F2 F4 F14 | style | REPLACE | Same recordings, then effects in the app. Acoustic grand piano (group piano) |
| `piano-dance` | Dance piano | modal: sum of decaying sines, 1 render per key | yes | F1 F2 F4 F14 | style | REPLACE | Same recordings, then effects in the app. Acoustic grand piano (group piano) |
| `ep-tine` | Tine electric piano | FM: 4 operators | yes | F1 F3 F4 F12 | style, text | REPLACE | Tine electric piano (group tine) |
| `ep-bark` | Barking electric piano | FM: 4 operators | yes | F1 F3 F4 F12 | style | REPLACE | Tine electric piano (group tine) |
| `ep-mellow` | Mellow electric piano | FM: 4 operators | yes | F1 F3 F4 F12 | style | REPLACE | Tine electric piano (group tine) |
| `ep-reed` | Reed electric piano | FM: 4 operators | yes | F1 F3 F4 F12 | style | REPLACE | Reed electric piano (Wurlitzer type) (group reed) |
| `ep-glass` | Glass electric piano | FM: 4 operators | no | - | style | KEEP | Electronic on purpose. |
| `ep-ballad` | Power ballad keys | FM: 4 operators | no | - | style | KEEP | Electronic on purpose. |
| `ep-hollow` | Hollow electric keys | FM: 4 operators | no | - | style | KEEP | Electronic on purpose. |
| `ep-bell-keys` | Bell keys | FM: 4 operators | no | - | style, text | KEEP | Electronic on purpose. |
| `ep-wah` | Wah electric piano | FM: 4 operators | yes | F1 F3 F4 F12 | - | REPLACE | Same recordings, then effects in the app. Tine electric piano (group tine) |
| `ep-lofi` | Worn electric piano | FM: 4 operators | yes | F1 F3 F4 F12 | style | REPLACE | Same recordings, then effects in the app. Tine electric piano (group tine) |
| `ep-phase` | Swirling electric piano | FM: 4 operators | yes | F1 F3 F4 F12 | style | REPLACE | Same recordings, then effects in the app. Tine electric piano (group tine) |
| `ep-toy` | Pocket keyboard piano | FM: 4 operators | no | - | style | KEEP | Electronic on purpose. |
| `ep-dust` | Detuned electric piano | FM: 4 operators | yes | F1 F3 F4 F12 | style | REPLACE | Same recordings, then effects in the app. Tine electric piano (group tine) |
| `ep-silk` | Silky electric piano | FM: 4 operators | no | - | style | KEEP | Electronic on purpose. |
| `ep-velvet` | Dark velvet keys | FM: 4 operators | no | - | style | KEEP | Electronic on purpose. |
| `harpsi-single` | Modelled harpsichord | modal: sum of decaying sines, 1 render per key | labelled | F1 F2 F4 F14 | style | REPLACE | Harpsichord (group harpsi) |
| `harpsi-lute` | Harpsichord with lute stop | modal: sum of decaying sines, 1 render per key | yes | F1 F2 F4 F14 | - | REPLACE | Harpsichord (group harpsi) |
| `harpsi-double` | Double harpsichord | modal: sum of decaying sines, 1 render per key | yes | F1 F2 F4 F14 | - | REPLACE | Harpsichord (group harpsi) |
| `clav-funk` | Modelled electric clav | modal: sum of decaying sines, 1 render per key | labelled | F1 F2 F4 F14 | style | REPLACE | Clavinet (group clav) |
| `clav-wah` | Electric clav through a wah | modal: sum of decaying sines, 1 render per key | yes | F1 F2 F4 F14 | - | REPLACE | Same recordings, then effects in the app. Clavinet (group clav) |
| `clav-dirty` | Overdriven electric clav | modal: sum of decaying sines, 1 render per key | yes | F1 F2 F4 F14 | - | REPLACE | Same recordings, then effects in the app. Clavinet (group clav) |
| `clavichord` | Modelled clavichord | modal: sum of decaying sines, 1 render per key | labelled | F1 F2 F4 F14 | - | REPLACE | Clavichord (group clavichord) |
| `celesta` | Modelled celesta | modal: sum of decaying sines, 1 render per key | labelled | F1 F2 F4 F14 | style | REPLACE | Celesta (group celesta) |
| `music-box` | Modelled music box | modal: sum of decaying sines, 1 render per key | labelled | F1 F2 F4 F14 | style, text | REPLACE | Music box (group musicbox) |
| `music-box-old` | Broken music box | modal: sum of decaying sines, 1 render per key | yes | F1 F2 F4 F14 | - | REPLACE | Same recordings, then effects in the app. Music box (group musicbox) |
| `toy-piano` | Modelled toy piano | modal: sum of decaying sines, 1 render per key | labelled | F1 F2 F4 F14 | - | REPLACE | Toy piano (group toypiano) |
| `tine-bells` | Tine bells | modal: sum of decaying sines, 1 render per key | no | - | text | KEEP | Electronic on purpose. |
| `organ-full` | Full drawbar organ | analog: oscillators and filter | yes | F1 F3 F4 F12 | - | IMPROVE | Rotary speaker with ramp, tonewheel leakage, key click. |
| `organ-jazz` | Jazz drawbar organ | analog: oscillators and filter | yes | F1 F3 F4 F12 | style, text | IMPROVE | Same as the full drawbar organ. |
| `organ-perc` | Percussive drawbar organ | analog: oscillators and filter | yes | F1 F3 F4 F12 | - | IMPROVE | Percussion must sound only on the first key of a phrase. |
| `organ-dirty` | Overdriven organ | analog: oscillators and filter | yes | F1 F3 F4 F12 | - | IMPROVE | Drive that reacts to the number of held keys, and a rotary speaker. |
| `organ-combo` | Combo organ | analog: oscillators and filter | no | - | - | KEEP | Electronic on purpose. |
| `organ-combo-thin` | Thin combo organ | analog: oscillators and filter | no | - | - | KEEP | Electronic on purpose. |
| `organ-pipe` | Synth pipe organ | analog: oscillators and filter | labelled | F1 F3 F4 F12 | - | REPLACE | Pipe organ (group pipeorgan) |
| `organ-cathedral` | Synth cathedral organ | analog: oscillators and filter | labelled | F1 F3 F4 F12 | - | REPLACE | Pipe organ (group pipeorgan) |
| `organ-flutes` | Synth flute stops | analog: oscillators and filter | labelled | F1 F3 F4 F12 | style, text | REPLACE | Pipe organ (group pipeorgan) |
| `organ-reeds` | Synth reed stops | analog: oscillators and filter | labelled | F1 F3 F4 F12 | - | REPLACE | Pipe organ (group pipeorgan) |
| `organ-theatre` | Theatre organ | analog: oscillators and filter | yes | F1 F3 F4 F12 | - | IMPROVE | Separate tremulant for each rank. Recordings of a theatre organ are rare. |
| `organ-house` | House organ | analog: oscillators and filter | no | - | style | KEEP | Electronic on purpose. |
| `organ-nineties` | Nineties dance organ | analog: oscillators and filter | no | - | style | KEEP | Electronic on purpose. |
| `harmonium` | Synth harmonium | analog: oscillators and filter | labelled | F1 F3 F4 F12 | - | REPLACE | Harmonium, accordion and melodica (group reedorgan) |
| `accordion` | Synth accordion | analog: oscillators and filter | labelled | F1 F3 F4 F12 | - | REPLACE | Harmonium, accordion and melodica (group reedorgan) |
| `melodica` | Synth melodica | analog: oscillators and filter | labelled | F1 F3 F4 F12 | - | REPLACE | Harmonium, accordion and melodica (group reedorgan) |
| `keys-poly` | Analogue poly keys | analog: oscillators and filter | no | - | style, text | KEEP | Electronic on purpose. |
| `keys-square` | Soft square keys | analog: oscillators and filter | no | - | style | KEEP | Electronic on purpose. |
| `keys-digital` | Early digital keys | analog: oscillators and filter | no | - | style | KEEP | Electronic on purpose. |
| `keys-house-stab` | House stab keys | analog: oscillators and filter | no | - | style | KEEP | Electronic on purpose. |
| `keys-choir-piano` | Voice keys | analog: oscillators and filter | no | - | - | KEEP | Electronic on purpose. |
| `keys-chip` | Chip keys | analog: oscillators and filter | no | - | style | KEEP | Electronic on purpose. |
| `chords-future` | Future bass chords | analog: oscillators and filter | no | - | - | KEEP | Electronic on purpose. |
| `chords-future-soft` | Soft future chords | analog: oscillators and filter | no | - | style | KEEP | Electronic on purpose. |
| `chords-deep` | Deep house chord keys | analog: oscillators and filter | no | - | style | KEEP | Electronic on purpose. |
| `chords-neon` | Synthwave chord keys | analog: oscillators and filter | no | - | style | KEEP | Electronic on purpose. |

### Guitars

| Id | Name shown | How it is made | Claims a real instrument | Faults | Generator | Verdict | Real instrument, or what to do |
|---|---|---|---|---|---|---|---|
| `gtr-nylon` | Modelled nylon guitar | string model (Karplus-Strong), 1 render per key | labelled | F1 F2 F4 F13 | style, text | REPLACE | Classical (nylon) guitar (group nylon) |
| `gtr-nylon-bright` | Nylon guitar near the bridge | string model (Karplus-Strong), 1 render per key | yes | F1 F2 F4 F13 | - | REPLACE | Classical (nylon) guitar (group nylon) |
| `gtr-steel` | Modelled steel guitar | string model (Karplus-Strong), 1 render per key | labelled | F1 F2 F4 F13 | - | REPLACE | Steel-string acoustic guitar (group steel) |
| `gtr-steel-soft` | Fingered steel guitar | string model (Karplus-Strong), 1 render per key | yes | F1 F2 F4 F13 | - | REPLACE | Steel-string acoustic guitar (group steel) |
| `gtr-twelve` | Modelled twelve-string | string model (Karplus-Strong), 1 render per key | labelled | F1 F2 F4 F13 | - | REPLACE | Twelve-string guitar (group twelve) |
| `gtr-parlour` | Modelled parlour guitar | string model (Karplus-Strong), 1 render per key | labelled | F1 F2 F4 F13 | - | REPLACE | Steel-string acoustic guitar (group steel) |
| `ukulele` | Modelled ukulele | string model (Karplus-Strong), 1 render per key | labelled | F1 F2 F4 F13 | - | REPLACE | Ukulele (group ukulele) |
| `mandolin` | Modelled mandolin | string model (Karplus-Strong), 1 render per key | labelled | F1 F2 F4 F13 | - | REPLACE | Mandolin, banjo and resonator guitar (group folkpluck) |
| `banjo` | Modelled banjo | string model (Karplus-Strong), 1 render per key | labelled | F1 F2 F4 F13 | - | REPLACE | Mandolin, banjo and resonator guitar (group folkpluck) |
| `gtr-resonator` | Modelled resonator guitar | string model (Karplus-Strong), 1 render per key | labelled | F1 F2 F4 F13 | - | REPLACE | Mandolin, banjo and resonator guitar (group folkpluck) |
| `gtr-dust` | Worn nylon guitar | string model (Karplus-Strong), 1 render per key | yes | F1 F2 F4 F13 | style | REPLACE | Same recordings, then effects in the app. Classical (nylon) guitar (group nylon) |
| `gtr-clean` | Modelled clean electric | string model (Karplus-Strong), 1 render per key | labelled | F1 F2 F4 F13 | style, text | REPLACE | Electric guitar (group egtr) |
| `gtr-neck` | Neck pickup electric | string model (Karplus-Strong), 1 render per key | yes | F1 F2 F4 F13 | style | REPLACE | Electric guitar (group egtr) |
| `gtr-twang` | Bridge pickup twang | string model (Karplus-Strong), 1 render per key | yes | F1 F2 F4 F13 | - | REPLACE | Electric guitar (group egtr) |
| `gtr-jazzbox` | Modelled jazz guitar | string model (Karplus-Strong), 1 render per key | labelled | F1 F2 F4 F13 | style | REPLACE | Hollow-body jazz guitar (group jazzgtr) |
| `gtr-funk` | Muted funk guitar | string model (Karplus-Strong), 1 render per key | yes | F1 F2 F4 F13 | style | REPLACE | Electric guitar (group egtr) |
| `gtr-palm` | Palm-muted guitar | string model (Karplus-Strong), 1 render per key | yes | F1 F2 F4 F13 | - | REPLACE | Electric guitar (group egtr) |
| `gtr-tremolo` | Tremolo guitar | string model (Karplus-Strong), 1 render per key | yes | F1 F2 F4 F13 | - | REPLACE | Same recordings, then effects in the app. Electric guitar (group egtr) |
| `gtr-chorus` | Doubled clean guitar | string model (Karplus-Strong), 1 render per key | yes | F1 F2 F4 F13 | - | REPLACE | Same recordings, then effects in the app. Electric guitar (group egtr) |
| `gtr-wah` | Wah guitar | string model (Karplus-Strong), 1 render per key | yes | F1 F2 F4 F13 | - | REPLACE | Same recordings, then effects in the app. Electric guitar (group egtr) |
| `gtr-crunch` | Crunch guitar | string model (Karplus-Strong), 1 render per key | yes | F1 F2 F4 F13 | - | REPLACE | Same recordings, then effects in the app. Electric guitar (group egtr) |
| `gtr-lead` | Singing lead guitar | string model (Karplus-Strong), 1 render per key | yes | F1 F2 F4 F13 | - | REPLACE | Same recordings, then effects in the app. Electric guitar (group egtr) |
| `gtr-heavy` | Heavy distorted guitar | string model (Karplus-Strong), 1 render per key | yes | F1 F2 F4 F13 | - | REPLACE | Same recordings, then effects in the app. Electric guitar (group egtr) |
| `gtr-fuzz` | Fuzz guitar | string model (Karplus-Strong), 1 render per key | yes | F1 F2 F4 F13 | - | REPLACE | Same recordings, then effects in the app. Electric guitar (group egtr) |
| `gtr-swell` | Swelling guitar | string model (Karplus-Strong), 1 render per key | yes | F1 F2 F4 F13 | - | REPLACE | Same recordings, then effects in the app. Electric guitar (group egtr) |
| `gtr-harmonics` | Guitar harmonics | string model (Karplus-Strong), 1 render per key | yes | F1 F2 F4 F13 | style | REPLACE | Electric guitar (group egtr) |
| `gtr-baritone` | Baritone guitar | string model (Karplus-Strong), 1 render per key | yes | F1 F2 F4 F13 | - | REPLACE | Electric guitar (group egtr) |
| `sitar` | Synth sitar | string model (Karplus-Strong), 1 render per key | labelled | F1 F2 F4 F13 | text | REPLACE | Sitar, koto, shamisen, oud, lute, pipa and bouzouki (group worldpluck) |
| `koto` | Modelled koto | string model (Karplus-Strong), 1 render per key | labelled | F1 F2 F4 F13 | text | REPLACE | Sitar, koto, shamisen, oud, lute, pipa and bouzouki (group worldpluck) |
| `shamisen` | Modelled shamisen | string model (Karplus-Strong), 1 render per key | labelled | F1 F2 F4 F13 | - | REPLACE | Sitar, koto, shamisen, oud, lute, pipa and bouzouki (group worldpluck) |
| `oud` | Modelled oud | string model (Karplus-Strong), 1 render per key | labelled | F1 F2 F4 F13 | - | REPLACE | Sitar, koto, shamisen, oud, lute, pipa and bouzouki (group worldpluck) |
| `lute` | Modelled lute | string model (Karplus-Strong), 1 render per key | labelled | F1 F2 F4 F13 | - | REPLACE | Sitar, koto, shamisen, oud, lute, pipa and bouzouki (group worldpluck) |
| `pipa` | Modelled pipa | string model (Karplus-Strong), 1 render per key | labelled | F1 F2 F4 F13 | - | REPLACE | Sitar, koto, shamisen, oud, lute, pipa and bouzouki (group worldpluck) |
| `bouzouki` | Modelled bouzouki | string model (Karplus-Strong), 1 render per key | labelled | F1 F2 F4 F13 | - | REPLACE | Sitar, koto, shamisen, oud, lute, pipa and bouzouki (group worldpluck) |

### Bass

| Id | Name shown | How it is made | Claims a real instrument | Faults | Generator | Verdict | Real instrument, or what to do |
|---|---|---|---|---|---|---|---|
| `bass-finger` | Modelled finger bass | string model (Karplus-Strong), 1 render per key | labelled | F1 F2 F4 F13 | style, text | REPLACE | Electric bass guitar (group ebass) |
| `bass-pick` | Modelled picked bass | string model (Karplus-Strong), 1 render per key | labelled | F1 F2 F4 F13 | - | REPLACE | Electric bass guitar (group ebass) |
| `bass-slap` | Modelled slap bass | string model (Karplus-Strong), 1 render per key | labelled | F1 F2 F4 F13 | text | REPLACE | Electric bass guitar (group ebass) |
| `bass-mute` | Muted flatwound bass | string model (Karplus-Strong), 1 render per key | yes | F1 F2 F4 F13 | style | REPLACE | Electric bass guitar (group ebass) |
| `bass-fretless` | Fretless bass | string model (Karplus-Strong), 1 render per key | yes | F1 F2 F4 F13 | style, text | REPLACE | Electric bass guitar (group ebass) |
| `bass-upright` | Modelled upright bass | string model (Karplus-Strong), 1 render per key | labelled | F1 F2 F4 F13 | style, text | REPLACE | Double bass, plucked (group upbass) |
| `bass-upright-slap` | Slapped upright bass | string model (Karplus-Strong), 1 render per key | yes | F1 F2 F4 F13 | - | REPLACE | Double bass, plucked (group upbass) |
| `bass-fuzz` | Fuzz bass | string model (Karplus-Strong), 1 render per key | yes | F1 F2 F4 F13 | - | REPLACE | Same recordings, then effects in the app. Electric bass guitar (group ebass) |
| `bass-metal` | Clanking metal bass | string model (Karplus-Strong), 1 render per key | yes | F1 F2 F4 F13 | - | REPLACE | Same recordings, then effects in the app. Electric bass guitar (group ebass) |
| `bass-acoustic-gtr` | Acoustic bass guitar | string model (Karplus-Strong), 1 render per key | yes | F1 F2 F4 F13 | - | REPLACE | Acoustic bass guitar (group acbassgtr) |
| `bass-dust` | Worn modelled bass | string model (Karplus-Strong), 1 render per key | labelled | F1 F2 F4 F13 | style | REPLACE | Same recordings, then effects in the app. Electric bass guitar (group ebass) |
| `bass-sub` | Pure sub | analog: oscillators and filter | no | - | - | KEEP | Electronic on purpose. |
| `bass-sub-warm` | Warm sub | analog: oscillators and filter | no | - | style, text | KEEP | Electronic on purpose. |
| `bass-boom` | Long boom bass | analog: oscillators and filter | no | - | style, text | KEEP | Electronic on purpose. |
| `bass-boom-dirty` | Distorted boom bass | analog: oscillators and filter | no | - | text | KEEP | Electronic on purpose. |
| `bass-boom-deep` | Deep soft boom bass | analog: oscillators and filter | no | - | style, text | KEEP | Electronic on purpose. |
| `bass-boom-short` | Short punchy boom bass | analog: oscillators and filter | no | - | style, text | KEEP | Electronic on purpose. |
| `bass-boom-bright` | Boom bass for small speakers | analog: oscillators and filter | no | - | text | KEEP | Electronic on purpose. |
| `bass-boom-slide` | Sliding boom bass | analog: oscillators and filter | no | - | style, text | KEEP | Electronic on purpose. |
| `bass-boom-clean` | Clean long boom bass | analog: oscillators and filter | no | - | style, text | KEEP | Electronic on purpose. |
| `bass-boom-punch` | Punching boom bass | analog: oscillators and filter | no | - | style, text | KEEP | Electronic on purpose. |
| `bass-boom-knock` | Boom bass with a knock | analog: oscillators and filter | no | - | style | KEEP | Electronic on purpose. |
| `bass-boom-fuzz` | Fuzzed boom bass | analog: oscillators and filter | no | - | style, text | KEEP | Electronic on purpose. |
| `bass-boom-tear` | Tearing boom bass | analog: oscillators and filter | no | - | style | KEEP | Electronic on purpose. |
| `bass-boom-hold` | Held gliding boom bass | analog: oscillators and filter | no | - | style | KEEP | Electronic on purpose. |
| `bass-boom-stub` | Clipped boom bass | analog: oscillators and filter | no | - | - | KEEP | Electronic on purpose. |
| `bass-boom-warm` | Warm boom bass with overtones | analog: oscillators and filter | no | - | style, text | KEEP | Electronic on purpose. |
| `bass-sub-octave` | Sub with its octave | analog: oscillators and filter | no | - | - | KEEP | Electronic on purpose. |
| `bass-sub-short` | Short round sub | analog: oscillators and filter | no | - | style | KEEP | Electronic on purpose. |
| `bass-deep` | Rounded house bass | analog: oscillators and filter | no | - | style | KEEP | Electronic on purpose. |
| `bass-rumble` | Rumbling techno bass | analog: oscillators and filter | no | - | - | KEEP | Electronic on purpose. |
| `bass-hard` | Hard techno bass | analog: oscillators and filter | no | - | style | KEEP | Electronic on purpose. |
| `bass-neon` | Running synthwave bass | analog: oscillators and filter | no | - | style | KEEP | Electronic on purpose. |
| `bass-silk` | Silky gliding bass | analog: oscillators and filter | no | - | style | KEEP | Electronic on purpose. |
| `bass-round` | Round analogue bass | analog: oscillators and filter | no | - | style, text | KEEP | Electronic on purpose. |
| `bass-funk-synth` | Funk synth bass | analog: oscillators and filter | no | - | style | KEEP | Electronic on purpose. |
| `bass-acid-saw` | Squelching saw bass | analog: oscillators and filter | no | - | style, text | KEEP | Electronic on purpose. |
| `bass-acid-square` | Squelching square bass | analog: oscillators and filter | no | - | - | KEEP | Electronic on purpose. |
| `bass-pulse` | Eighties pulse bass | analog: oscillators and filter | no | - | style | KEEP | Electronic on purpose. |
| `bass-wide` | Wide detuned bass | analog: oscillators and filter | no | - | style | KEEP | Electronic on purpose. |
| `bass-reese` | Slow beating bass | analog: oscillators and filter | no | - | text | KEEP | Electronic on purpose. |
| `bass-reese-notch` | Phasing dark bass | analog: oscillators and filter | no | - | style | KEEP | Electronic on purpose. |
| `bass-wobble` | Wobble bass | analog: oscillators and filter | no | - | - | KEEP | Electronic on purpose. |
| `bass-growl` | Growling vowel bass | analog: oscillators and filter | no | - | style | KEEP | Electronic on purpose. |
| `bass-grit` | Digital grit bass | analog: oscillators and filter | no | - | - | KEEP | Electronic on purpose. |
| `bass-house` | House pluck bass | analog: oscillators and filter | no | - | style | KEEP | Electronic on purpose. |
| `bass-garage` | Garage organ bass | analog: oscillators and filter | no | - | style | KEEP | Electronic on purpose. |
| `bass-techno` | Rolling techno bass | analog: oscillators and filter | no | - | style | KEEP | Electronic on purpose. |
| `bass-trance` | Trance offbeat bass | analog: oscillators and filter | no | - | style | KEEP | Electronic on purpose. |
| `bass-chip` | Chip bass | analog: oscillators and filter | no | - | - | KEEP | Electronic on purpose. |
| `bass-pwm` | Moving pulse bass | analog: oscillators and filter | no | - | style | KEEP | Electronic on purpose. |
| `bass-noise` | Breathing noise bass | analog: oscillators and filter | no | - | style | KEEP | Electronic on purpose. |
| `bass-three-osc` | Thick three-oscillator bass | analog: oscillators and filter | no | - | style | KEEP | Electronic on purpose. |
| `bass-rubber` | Rubber bass | analog: oscillators and filter | no | - | style | KEEP | Electronic on purpose. |
| `bass-rave` | Falling rave bass | analog: oscillators and filter | no | - | - | KEEP | Electronic on purpose. |
| `bass-fm-solid` | Solid digital bass | FM: 4 operators | no | - | style | KEEP | Electronic on purpose. |
| `bass-fm-slap` | Digital slap bass | FM: 4 operators | no | - | - | KEEP | Electronic on purpose. |
| `bass-fm-wood` | Digital wood bass | FM: 4 operators | labelled | - | - | KEEP | Electronic on purpose. |
| `bass-fm-metal` | Metallic digital bass | FM: 4 operators | no | - | - | KEEP | Electronic on purpose. |
| `bass-fm-growl` | Growling digital bass | FM: 4 operators | no | - | - | KEEP | Electronic on purpose. |
| `bass-fm-hollow` | Hollow digital bass | FM: 4 operators | no | - | - | KEEP | Electronic on purpose. |
| `bass-fm-donk` | Knocking bass | FM: 4 operators | no | - | - | KEEP | Electronic on purpose. |
| `bass-piano` | Modelled piano bass | modal: sum of decaying sines, 1 render per key | labelled | F1 F2 F4 F14 | - | REPLACE | Same recordings, then effects in the app. Acoustic grand piano (group piano) |
| `bass-tines` | Tine keyboard bass | modal: sum of decaying sines, 1 render per key | yes | F1 F2 F4 F14 | - | REPLACE | Same recordings, then effects in the app. Tine electric piano (group tine) |
| `bass-log` | Hollow log bass | modal: sum of decaying sines, 1 render per key | yes | F1 F2 F4 F14 | style | IMPROVE | Add variation between notes and a softer attack at low velocity. |

### Orchestral

| Id | Name shown | How it is made | Claims a real instrument | Faults | Generator | Verdict | Real instrument, or what to do |
|---|---|---|---|---|---|---|---|
| `strings-ensemble` | Synth string ensemble | analog: oscillators and filter | labelled | F1 F3 F4 F12 | style, text | REPLACE | String section (group ensstr) |
| `strings-warm` | Synth warm strings | analog: oscillators and filter | labelled | F1 F3 F4 F12 | style, text | REPLACE | String section (group ensstr) |
| `strings-bright` | Synth bright strings | analog: oscillators and filter | labelled | F1 F3 F4 F12 | - | REPLACE | String section (group ensstr) |
| `strings-short` | Synth short strings | analog: oscillators and filter | labelled | F1 F3 F4 F12 | - | REPLACE | String section (group ensstr) |
| `strings-pluck` | Synth pizzicato strings | analog: oscillators and filter | labelled | F1 F3 F4 F12 | style, text | REPLACE | String section (group ensstr) |
| `strings-tremolo` | Synth tremolo strings | analog: oscillators and filter | labelled | F1 F3 F4 F12 | - | REPLACE | String section (group ensstr) |
| `strings-muted` | Synth muted strings | analog: oscillators and filter | labelled | F1 F3 F4 F12 | style | REPLACE | String section (group ensstr) |
| `strings-machine` | Seventies string machine | analog: oscillators and filter | no | - | style | KEEP | Electronic on purpose. |
| `strings-swell` | Swelling strings | analog: oscillators and filter | yes | F1 F3 F4 F12 | - | REPLACE | String section (group ensstr) |
| `strings-low` | Synth low strings | analog: oscillators and filter | labelled | F1 F3 F4 F12 | style | REPLACE | String section (group ensstr) |
| `strings-spiccato` | Synth bouncing strings | analog: oscillators and filter | labelled | F1 F3 F4 F12 | style | REPLACE | String section (group ensstr) |
| `strings-octaves` | Synth strings in octaves | analog: oscillators and filter | labelled | F1 F3 F4 F12 | style, text | REPLACE | String section (group ensstr) |
| `strings-marcato` | Synth marcato strings | analog: oscillators and filter | labelled | F1 F3 F4 F12 | style | REPLACE | String section (group ensstr) |
| `strings-dust` | Worn synth strings | analog: oscillators and filter | labelled | F1 F3 F4 F12 | style | REPLACE | Same recordings, then effects in the app. String section (group ensstr) |
| `strings-night` | Synth high dark strings | analog: oscillators and filter | labelled | F1 F3 F4 F12 | style | REPLACE | Same recordings, then effects in the app. String section (group ensstr) |
| `violin` | Synth solo violin | analog: oscillators and filter | labelled | F1 F3 F4 F12 | style, text | REPLACE | Solo violin, viola, cello and double bass (group solostr) |
| `viola` | Synth solo viola | analog: oscillators and filter | labelled | F1 F3 F4 F12 | - | REPLACE | Solo violin, viola, cello and double bass (group solostr) |
| `cello` | Synth solo cello | analog: oscillators and filter | labelled | F1 F3 F4 F12 | style, text | REPLACE | Solo violin, viola, cello and double bass (group solostr) |
| `contrabass` | Synth solo double bass | analog: oscillators and filter | labelled | F1 F3 F4 F12 | - | REPLACE | Solo violin, viola, cello and double bass (group solostr) |
| `fiddle` | Synth folk fiddle | analog: oscillators and filter | labelled | F1 F3 F4 F12 | - | REPLACE | Fiddle and erhu (group folkstr) |
| `erhu` | Synth two-string fiddle | analog: oscillators and filter | labelled | F1 F3 F4 F12 | - | REPLACE | Fiddle and erhu (group folkstr) |
| `trumpet` | Synth trumpet | analog: oscillators and filter | labelled | F1 F3 F4 F12 | text | REPLACE | Trumpet, trombone, French horn and tuba (group brass) |
| `trumpet-muted` | Synth muted trumpet | analog: oscillators and filter | labelled | F1 F3 F4 F12 | style | REPLACE | Trumpet, trombone, French horn and tuba (group brass) |
| `trombone` | Synth trombone | analog: oscillators and filter | labelled | F1 F3 F4 F12 | - | REPLACE | Trumpet, trombone, French horn and tuba (group brass) |
| `horn` | Synth French horn | analog: oscillators and filter | labelled | F1 F3 F4 F12 | style | REPLACE | Trumpet, trombone, French horn and tuba (group brass) |
| `tuba` | Synth tuba | analog: oscillators and filter | labelled | F1 F3 F4 F12 | - | REPLACE | Trumpet, trombone, French horn and tuba (group brass) |
| `brass-section` | Synth brass section | analog: oscillators and filter | labelled | F1 F3 F4 F12 | style, text | REPLACE | Brass section (group brassens) |
| `brass-stab` | Synth brass stab | analog: oscillators and filter | labelled | F1 F3 F4 F12 | text | REPLACE | Brass section (group brassens) |
| `brass-film` | Synth low film brass | analog: oscillators and filter | labelled | F1 F3 F4 F12 | - | REPLACE | Brass section (group brassens) |
| `brass-swell` | Swelling synth brass | analog: oscillators and filter | labelled | F1 F3 F4 F12 | - | REPLACE | Brass section (group brassens) |
| `brass-eighties` | Eighties poly brass | analog: oscillators and filter | no | - | style | KEEP | Electronic on purpose. |
| `brass-fall` | Brass with a fall | analog: oscillators and filter | yes | F1 F3 F4 F12 | - | REPLACE | Brass section (group brassens) |
| `brass-neon` | Wide synthwave brass | analog: oscillators and filter | no | - | style | KEEP | Electronic on purpose. |
| `brass-dust` | Worn synth horns | analog: oscillators and filter | labelled | F1 F3 F4 F12 | style | REPLACE | Same recordings, then effects in the app. Brass section (group brassens) |
| `brass-menace` | Menacing synth brass | analog: oscillators and filter | labelled | - | style | KEEP | Electronic on purpose. |
| `flute` | Synth flute | analog: oscillators and filter | labelled | F1 F3 F4 F12 | style, text | REPLACE | Flute, alto flute, piccolo, oboe, cor anglais, clarinet, bass clarinet and bassoon (group wood) |
| `flute-alto` | Synth alto flute | analog: oscillators and filter | labelled | F1 F3 F4 F12 | style | REPLACE | Flute, alto flute, piccolo, oboe, cor anglais, clarinet, bass clarinet and bassoon (group wood) |
| `piccolo` | Synth piccolo | analog: oscillators and filter | labelled | F1 F3 F4 F12 | - | REPLACE | Flute, alto flute, piccolo, oboe, cor anglais, clarinet, bass clarinet and bassoon (group wood) |
| `recorder` | Synth recorder | analog: oscillators and filter | labelled | F1 F3 F4 F12 | - | REPLACE | Recorder, pan flute, shakuhachi, ocarina, tin whistle and bagpipe (group folkwind) |
| `oboe` | Synth oboe | analog: oscillators and filter | labelled | F1 F3 F4 F12 | - | REPLACE | Flute, alto flute, piccolo, oboe, cor anglais, clarinet, bass clarinet and bassoon (group wood) |
| `cor-anglais` | Synth cor anglais | analog: oscillators and filter | labelled | F1 F3 F4 F12 | - | REPLACE | Flute, alto flute, piccolo, oboe, cor anglais, clarinet, bass clarinet and bassoon (group wood) |
| `clarinet` | Synth clarinet | analog: oscillators and filter | labelled | F1 F3 F4 F12 | style, text | REPLACE | Flute, alto flute, piccolo, oboe, cor anglais, clarinet, bass clarinet and bassoon (group wood) |
| `clarinet-bass` | Synth bass clarinet | analog: oscillators and filter | labelled | F1 F3 F4 F12 | - | REPLACE | Flute, alto flute, piccolo, oboe, cor anglais, clarinet, bass clarinet and bassoon (group wood) |
| `bassoon` | Synth bassoon | analog: oscillators and filter | labelled | F1 F3 F4 F12 | - | REPLACE | Flute, alto flute, piccolo, oboe, cor anglais, clarinet, bass clarinet and bassoon (group wood) |
| `sax-tenor` | Synth tenor saxophone | analog: oscillators and filter | labelled | F1 F3 F4 F12 | style, text | REPLACE | Tenor and soprano saxophone (group sax) |
| `sax-soprano` | Synth soprano saxophone | analog: oscillators and filter | labelled | F1 F3 F4 F12 | style | REPLACE | Tenor and soprano saxophone (group sax) |
| `pan-flute` | Synth pan flute | analog: oscillators and filter | labelled | F1 F3 F4 F12 | - | REPLACE | Recorder, pan flute, shakuhachi, ocarina, tin whistle and bagpipe (group folkwind) |
| `shakuhachi` | Synth bamboo flute | analog: oscillators and filter | labelled | F1 F3 F4 F12 | text | REPLACE | Recorder, pan flute, shakuhachi, ocarina, tin whistle and bagpipe (group folkwind) |
| `ocarina` | Synth ocarina | analog: oscillators and filter | labelled | F1 F3 F4 F12 | - | REPLACE | Recorder, pan flute, shakuhachi, ocarina, tin whistle and bagpipe (group folkwind) |
| `whistle` | Synth tin whistle | analog: oscillators and filter | labelled | F1 F3 F4 F12 | - | REPLACE | Recorder, pan flute, shakuhachi, ocarina, tin whistle and bagpipe (group folkwind) |
| `bagpipe` | Synth bagpipe | analog: oscillators and filter | labelled | F1 F3 F4 F12 | - | REPLACE | Recorder, pan flute, shakuhachi, ocarina, tin whistle and bagpipe (group folkwind) |
| `flute-dust` | Worn synth flute | analog: oscillators and filter | labelled | F1 F3 F4 F12 | style | REPLACE | Same recordings, then effects in the app. Flute, alto flute, piccolo, oboe, cor anglais, clarinet, bass clarinet and bassoon (group wood) |
| `choir-ah` | Synth choir ah | analog: oscillators and filter | labelled | F1 F3 F4 F12 | text | REPLACE | Choir (group choir) |
| `choir-oo` | Synth choir oo | analog: oscillators and filter | labelled | F1 F3 F4 F12 | style, text | REPLACE | Choir (group choir) |
| `choir-ee` | Synth choir ee | analog: oscillators and filter | labelled | F1 F3 F4 F12 | style | REPLACE | Choir (group choir) |
| `choir-change` | Choir that changes its vowel | analog: oscillators and filter | yes | F1 F3 F4 F12 | - | IMPROVE | Formants that move. Recordings cannot do this easily. Add singers with separate vibrato. |
| `choir-boys` | Synth high choir | analog: oscillators and filter | labelled | F1 F3 F4 F12 | - | REPLACE | Choir (group choir) |
| `choir-low` | Synth low choir | analog: oscillators and filter | labelled | F1 F3 F4 F12 | - | REPLACE | Choir (group choir) |
| `voice-solo` | Synth solo voice | analog: oscillators and filter | labelled | F1 F3 F4 F12 | style | REPLACE | Solo singer (group voice) |
| `choir-stab` | Short dark synth choir | analog: oscillators and filter | labelled | F1 F3 F4 F12 | style | REPLACE | Same recordings, then effects in the app. Choir (group choir) |
| `choir-night` | Distant synth choir | analog: oscillators and filter | labelled | F1 F3 F4 F12 | style | REPLACE | Same recordings, then effects in the app. Choir (group choir) |
| `voice-cut` | Chopped synth voice | analog: oscillators and filter | no | - | style | KEEP | Electronic on purpose. |
| `harp` | Modelled concert harp | string model (Karplus-Strong), 1 render per key | labelled | F1 F2 F4 F13 | style, text | REPLACE | Concert harp, lever harp and psaltery (group harp) |
| `harp-celtic` | Modelled lever harp | string model (Karplus-Strong), 1 render per key | labelled | F1 F2 F4 F13 | - | REPLACE | Concert harp, lever harp and psaltery (group harp) |
| `psaltery` | Modelled psaltery | string model (Karplus-Strong), 1 render per key | labelled | F1 F2 F4 F13 | - | REPLACE | Concert harp, lever harp and psaltery (group harp) |
| `fm-strings` | Digital strings | FM: 4 operators | labelled | - | - | KEEP | Electronic on purpose. |
| `fm-brass` | Digital brass | FM: 4 operators | labelled | - | - | KEEP | Electronic on purpose. |
| `fm-flute` | Digital flute | FM: 4 operators | labelled | - | - | KEEP | Electronic on purpose. |
| `timpani` | Modelled timpani | modal: sum of decaying sines, 1 render per key | labelled | F1 F2 F4 F14 | - | REPLACE | Timpani (group timpani) |
| `timpani-hard` | Hard-struck timpani | modal: sum of decaying sines, 1 render per key | yes | F1 F2 F4 F14 | - | REPLACE | Timpani (group timpani) |

### Modern Synths

| Id | Name shown | How it is made | Claims a real instrument | Faults | Generator | Verdict | Real instrument, or what to do |
|---|---|---|---|---|---|---|---|
| `lead-saw` | Plain saw lead | analog: oscillators and filter | no | - | style, text | KEEP | Electronic on purpose. |
| `lead-square` | Plain square lead | analog: oscillators and filter | no | - | style | KEEP | Electronic on purpose. |
| `lead-super` | Seven-saw lead | analog: oscillators and filter | no | - | style | KEEP | Electronic on purpose. |
| `lead-super-dark` | Dark seven-saw lead | analog: oscillators and filter | no | - | style | KEEP | Electronic on purpose. |
| `lead-solo` | Fat solo lead | analog: oscillators and filter | no | - | style | KEEP | Electronic on purpose. |
| `lead-whistle` | Whistling lead | analog: oscillators and filter | no | - | style | KEEP | Electronic on purpose. |
| `lead-saw-high` | Gliding high saw | analog: oscillators and filter | no | - | style | KEEP | Electronic on purpose. |
| `lead-chip-pulse` | Chip pulse lead | analog: oscillators and filter | no | - | - | KEEP | Electronic on purpose. |
| `lead-chip-arp` | Chip trill lead | analog: oscillators and filter | no | - | style | KEEP | Electronic on purpose. |
| `lead-resonant` | Resonant sweep lead | analog: oscillators and filter | no | - | style | KEEP | Electronic on purpose. |
| `lead-scream` | Screaming lead | analog: oscillators and filter | no | - | - | KEEP | Electronic on purpose. |
| `lead-octave` | Octave dance lead | analog: oscillators and filter | no | - | style | KEEP | Electronic on purpose. |
| `lead-fifth` | Fifth lead | analog: oscillators and filter | no | - | - | KEEP | Electronic on purpose. |
| `lead-voice` | Talking lead | analog: oscillators and filter | no | - | style | KEEP | Electronic on purpose. |
| `lead-brassy` | Brass-like lead | analog: oscillators and filter | no | - | style | KEEP | Electronic on purpose. |
| `lead-digital` | Cutting digital lead | analog: oscillators and filter | no | - | - | KEEP | Electronic on purpose. |
| `lead-sync` | Tearing lead | analog: oscillators and filter | no | - | style | KEEP | Electronic on purpose. |
| `lead-soft` | Soft triangle lead | analog: oscillators and filter | no | - | style | KEEP | Electronic on purpose. |
| `lead-rave` | Rave siren lead | analog: oscillators and filter | no | - | - | KEEP | Electronic on purpose. |
| `lead-theremin` | Gliding hand-wave lead | analog: oscillators and filter | no | - | style, text | KEEP | Electronic on purpose. |
| `lead-buzz` | Buzzing wide lead | analog: oscillators and filter | no | - | style | KEEP | Electronic on purpose. |
| `lead-neon` | Synthwave lead | analog: oscillators and filter | no | - | style | KEEP | Electronic on purpose. |
| `lead-silk` | Silky gliding lead | analog: oscillators and filter | no | - | style | KEEP | Electronic on purpose. |
| `lead-gloss` | Glossy high lead | analog: oscillators and filter | no | - | style | KEEP | Electronic on purpose. |
| `lead-future` | Vowel future lead | analog: oscillators and filter | no | - | style | KEEP | Electronic on purpose. |
| `lead-growl` | Growling rave lead | analog: oscillators and filter | no | - | style | KEEP | Electronic on purpose. |
| `lead-acid` | Squelching techno lead | analog: oscillators and filter | no | - | style | KEEP | Electronic on purpose. |
| `lead-fm-bite` | Biting digital lead | FM: 4 operators | no | - | style | KEEP | Electronic on purpose. |
| `lead-fm-clean` | Glass digital lead | FM: 4 operators | no | - | style | KEEP | Electronic on purpose. |
| `lead-fm-scream` | Screeching digital lead | FM: 4 operators | no | - | - | KEEP | Electronic on purpose. |
| `pad-warm` | Warm analogue pad | analog: oscillators and filter | no | - | style, text | KEEP | Electronic on purpose. |
| `pad-glass` | Glass pad | analog: oscillators and filter | no | - | style | KEEP | Electronic on purpose. |
| `pad-super` | Seven-saw pad | analog: oscillators and filter | no | - | style, text | KEEP | Electronic on purpose. |
| `pad-sweep` | Slow sweep pad | analog: oscillators and filter | no | - | style | KEEP | Electronic on purpose. |
| `pad-voices` | Pad of voices | analog: oscillators and filter | no | - | style | KEEP | Electronic on purpose. |
| `pad-hollow` | Hollow pad | analog: oscillators and filter | no | - | style | KEEP | Electronic on purpose. |
| `pad-air` | Breath pad | analog: oscillators and filter | no | - | style | KEEP | Electronic on purpose. |
| `pad-space` | Deep space pad | analog: oscillators and filter | no | - | style, text | KEEP | Electronic on purpose. |
| `pad-fifths` | Pad in fifths | analog: oscillators and filter | no | - | - | KEEP | Electronic on purpose. |
| `pad-pulse` | Moving pulse pad | analog: oscillators and filter | no | - | style | KEEP | Electronic on purpose. |
| `pad-polar` | Cold digital pad | analog: oscillators and filter | no | - | style | KEEP | Electronic on purpose. |
| `pad-tape` | Worn tape pad | analog: oscillators and filter | no | - | style | KEEP | Electronic on purpose. |
| `pad-dark` | Low drone pad | analog: oscillators and filter | no | - | style, text | KEEP | Electronic on purpose. |
| `pad-gate` | Chopped pad | analog: oscillators and filter | no | - | style | KEEP | Electronic on purpose. |
| `pad-notch` | Phased pad | analog: oscillators and filter | no | - | style | KEEP | Electronic on purpose. |
| `pad-tremble` | Trembling pad | analog: oscillators and filter | no | - | style | KEEP | Electronic on purpose. |
| `pad-rise` | Rising pad | analog: oscillators and filter | no | - | - | KEEP | Electronic on purpose. |
| `pad-organ` | Organ pad | analog: oscillators and filter | no | - | - | KEEP | Electronic on purpose. |
| `pad-nylon` | Wool pad | analog: oscillators and filter | no | - | - | KEEP | Electronic on purpose. |
| `pad-night` | Dark hollow pad | analog: oscillators and filter | no | - | style | KEEP | Electronic on purpose. |
| `pad-neon` | Synthwave pad | analog: oscillators and filter | no | - | style | KEEP | Electronic on purpose. |
| `pad-silk` | Silky pad | analog: oscillators and filter | no | - | style | KEEP | Electronic on purpose. |
| `pad-dust` | Dusty pad | analog: oscillators and filter | no | - | style | KEEP | Electronic on purpose. |
| `pad-haze` | House chord haze | analog: oscillators and filter | no | - | style | KEEP | Electronic on purpose. |
| `pad-gloss` | Glossy voice pad | analog: oscillators and filter | no | - | style | KEEP | Electronic on purpose. |
| `pad-fm-breathe` | Breathing digital pad | FM: 4 operators | no | - | - | KEEP | Electronic on purpose. |
| `pad-fm-metal` | Metal cloud pad | FM: 4 operators | no | - | style | KEEP | Electronic on purpose. |
| `pad-fm-bells` | Bell cloud pad | FM: 4 operators | no | - | - | KEEP | Electronic on purpose. |
| `pluck-saw` | Saw pluck | analog: oscillators and filter | no | - | style, text | KEEP | Electronic on purpose. |
| `pluck-square` | Square pluck | analog: oscillators and filter | no | - | style | KEEP | Electronic on purpose. |
| `pluck-tropical` | Tropical pluck | analog: oscillators and filter | no | - | style | KEEP | Electronic on purpose. |
| `pluck-resonant` | Water drop pluck | analog: oscillators and filter | no | - | style | KEEP | Electronic on purpose. |
| `pluck-trance` | Trance pluck | analog: oscillators and filter | no | - | style | KEEP | Electronic on purpose. |
| `pluck-glass` | Glass pluck | analog: oscillators and filter | no | - | style, text | KEEP | Electronic on purpose. |
| `pluck-chip` | Chip pluck | analog: oscillators and filter | no | - | - | KEEP | Electronic on purpose. |
| `pluck-comb` | Comb pluck | analog: oscillators and filter | no | - | style | KEEP | Electronic on purpose. |
| `pluck-reversed` | Backwards pluck | analog: oscillators and filter | no | - | style | KEEP | Electronic on purpose. |
| `pluck-wood` | Wooden synth pluck | analog: oscillators and filter | no | - | style | KEEP | Electronic on purpose. |
| `pluck-night` | Dark trap pluck | analog: oscillators and filter | no | - | style | KEEP | Electronic on purpose. |
| `pluck-drill` | Short drill pluck | analog: oscillators and filter | no | - | style | KEEP | Electronic on purpose. |
| `pluck-future` | Future bass pluck | analog: oscillators and filter | no | - | - | KEEP | Electronic on purpose. |
| `pluck-click` | Minimal click pluck | analog: oscillators and filter | no | - | - | KEEP | Electronic on purpose. |
| `arp-neon` | Running synthwave arpeggio | analog: oscillators and filter | no | - | style | KEEP | Electronic on purpose. |
| `arp-crystal` | Bright dance arpeggio | analog: oscillators and filter | no | - | style | KEEP | Electronic on purpose. |
| `arp-dark` | Dark techno sequence | analog: oscillators and filter | no | - | style | KEEP | Electronic on purpose. |
| `arp-dust` | Worn soft arpeggio | analog: oscillators and filter | no | - | style | KEEP | Electronic on purpose. |
| `arp-silk` | Gentle shimmering arpeggio | analog: oscillators and filter | no | - | style | KEEP | Electronic on purpose. |
| `pluck-fm-soft` | Soft digital pluck | FM: 4 operators | no | - | style | KEEP | Electronic on purpose. |
| `pluck-fm-ping` | Ping | FM: 4 operators | no | - | style | KEEP | Electronic on purpose. |
| `pluck-fm-kalimba` | Digital thumb piano | FM: 4 operators | no | - | - | KEEP | Electronic on purpose. |
| `pluck-fm-string` | Digital plucked string | FM: 4 operators | no | - | style | KEEP | Electronic on purpose. |
| `stab-techno` | Dub chord stab | analog: oscillators and filter | no | - | style | KEEP | Electronic on purpose. |
| `stab-rave` | Rave stab | analog: oscillators and filter | no | - | style | KEEP | Electronic on purpose. |
| `stab-synthwave` | Synthwave stab | analog: oscillators and filter | no | - | style | KEEP | Electronic on purpose. |
| `stab-minor` | Minor chord on one key | analog: oscillators and filter | no | - | - | KEEP | Electronic on purpose. |
| `stab-hard` | Hard techno stab | analog: oscillators and filter | no | - | style | KEEP | Electronic on purpose. |
| `stab-orchestra` | Synth orchestra hit | analog: oscillators and filter | labelled | F1 F3 F4 F12 | style | REPLACE | Orchestra hit (group orchhit) |
| `fx-wind` | Wind | analog: oscillators and filter | no | - | style | KEEP | Electronic on purpose. |
| `fx-riser` | Two-octave riser | analog: oscillators and filter | no | - | style | KEEP | Electronic on purpose. |
| `fx-zap` | Falling zap | analog: oscillators and filter | no | - | - | KEEP | Electronic on purpose. |
| `fx-robot` | Computer chatter | analog: oscillators and filter | no | - | style | KEEP | Electronic on purpose. |
| `fx-faller` | Two-octave faller | analog: oscillators and filter | no | - | - | KEEP | Electronic on purpose. |
| `fx-impact` | Deep impact | analog: oscillators and filter | no | - | - | KEEP | Electronic on purpose. |
| `fx-drop` | Sub drop | analog: oscillators and filter | no | - | style | KEEP | Electronic on purpose. |
| `fx-sweep` | Noise sweep up | analog: oscillators and filter | no | - | style | KEEP | Electronic on purpose. |
| `fx-siren` | Two-tone siren | analog: oscillators and filter | no | - | - | KEEP | Electronic on purpose. |
| `fx-sonar` | Sonar ping | analog: oscillators and filter | no | - | style | KEEP | Electronic on purpose. |
| `fx-surf` | Slow surf | analog: oscillators and filter | no | - | style, text | KEEP | Electronic on purpose. |
| `fx-static` | Broken radio | analog: oscillators and filter | no | - | style | KEEP | Electronic on purpose. |
| `fx-riser-noise` | Long noise riser | analog: oscillators and filter | no | - | style | KEEP | Electronic on purpose. |
| `fx-riser-pulse` | Pulsing tension riser | analog: oscillators and filter | no | - | style | KEEP | Electronic on purpose. |
| `fx-fall-noise` | Noise fall | analog: oscillators and filter | no | - | - | KEEP | Electronic on purpose. |
| `fx-tape-stop` | Tape stop | analog: oscillators and filter | no | - | - | KEEP | Electronic on purpose. |
| `fx-swell` | Reverse swell | analog: oscillators and filter | no | - | - | KEEP | Electronic on purpose. |
| `fx-hit-hard` | Distorted impact | analog: oscillators and filter | no | - | - | KEEP | Electronic on purpose. |
| `fx-hit-far` | Distant boom | analog: oscillators and filter | no | - | - | KEEP | Electronic on purpose. |
| `fx-hiss` | Tape hiss | analog: oscillators and filter | no | - | style | KEEP | Electronic on purpose. |
| `fx-room` | Humming old room | analog: oscillators and filter | no | - | style | KEEP | Electronic on purpose. |
| `fx-rain` | Steady rain | analog: oscillators and filter | no | - | style | KEEP | Electronic on purpose. |
| `fx-glitch` | Broken data | analog: oscillators and filter | no | - | - | KEEP | Electronic on purpose. |
| `bowl-drone` | Bowed bowls | modal: sum of decaying sines, 1 render per key | yes | F1 F2 F4 F14 | style | IMPROVE | Add slow beating between partials and rubbing noise. |
| `glass-harp` | Rubbed glasses | modal: sum of decaying sines, 1 render per key | yes | F1 F2 F4 F14 | style | IMPROVE | Add rubbing noise, slow attack variation and vibrato. |

### Percussion presets

| Id | Name shown | How it is made | Claims a real instrument | Faults | Generator | Verdict | Real instrument, or what to do |
|---|---|---|---|---|---|---|---|
| `marimba` | Modelled marimba | modal: sum of decaying sines, 1 render per key | labelled | F1 F2 F4 F14 | text | REPLACE | Marimba and bass marimba (group marimba) |
| `marimba-hard` | Marimba with hard mallets | modal: sum of decaying sines, 1 render per key | yes | F1 F2 F4 F14 | - | REPLACE | Marimba and bass marimba (group marimba) |
| `marimba-bass` | Modelled bass marimba | modal: sum of decaying sines, 1 render per key | labelled | F1 F2 F4 F14 | - | REPLACE | Marimba and bass marimba (group marimba) |
| `vibraphone` | Modelled vibraphone | modal: sum of decaying sines, 1 render per key | labelled | F1 F2 F4 F14 | style, text | REPLACE | Vibraphone (group vibes) |
| `vibraphone-dry` | Vibraphone, motor off | modal: sum of decaying sines, 1 render per key | yes | F1 F2 F4 F14 | style, text | REPLACE | Vibraphone (group vibes) |
| `vibraphone-bowed` | Bowed vibraphone | modal: sum of decaying sines, 1 render per key | yes | F1 F2 F4 F14 | - | REPLACE | Vibraphone (group vibes) |
| `xylophone` | Modelled xylophone | modal: sum of decaying sines, 1 render per key | labelled | F1 F2 F4 F14 | - | REPLACE | Xylophone and glockenspiel (group xylo) |
| `glockenspiel` | Modelled glockenspiel | modal: sum of decaying sines, 1 render per key | labelled | F1 F2 F4 F14 | style | REPLACE | Xylophone and glockenspiel (group xylo) |
| `kalimba` | Modelled kalimba | modal: sum of decaying sines, 1 render per key | labelled | F1 F2 F4 F14 | style, text | REPLACE | Kalimba (group kalimba) |
| `kalimba-buzz` | Buzzing kalimba | modal: sum of decaying sines, 1 render per key | yes | F1 F2 F4 F14 | style | REPLACE | Same recordings, then effects in the app. Kalimba (group kalimba) |
| `steel-pan` | Modelled steel pan | modal: sum of decaying sines, 1 render per key | labelled | F1 F2 F4 F14 | - | REPLACE | Steel pan, balafon, log drum and gamelan (group worldmallet) |
| `log-drum` | Modelled log drum | modal: sum of decaying sines, 1 render per key | labelled | F1 F2 F4 F14 | - | REPLACE | Steel pan, balafon, log drum and gamelan (group worldmallet) |
| `balafon` | Modelled balafon | modal: sum of decaying sines, 1 render per key | labelled | F1 F2 F4 F14 | - | REPLACE | Steel pan, balafon, log drum and gamelan (group worldmallet) |
| `gamelan` | Modelled gamelan | modal: sum of decaying sines, 1 render per key | labelled | F1 F2 F4 F14 | style | REPLACE | Steel pan, balafon, log drum and gamelan (group worldmallet) |
| `gamelan-low` | Low gamelan gong | modal: sum of decaying sines, 1 render per key | yes | F1 F2 F4 F14 | - | REPLACE | Steel pan, balafon, log drum and gamelan (group worldmallet) |
| `dulcimer` | Modelled hammered dulcimer | modal: sum of decaying sines, 1 render per key | labelled | F1 F2 F4 F14 | - | REPLACE | Hammered dulcimer and cimbalom (group hammered) |
| `cimbalom` | Modelled cimbalom | modal: sum of decaying sines, 1 render per key | labelled | F1 F2 F4 F14 | - | REPLACE | Hammered dulcimer and cimbalom (group hammered) |
| `perc-taiko` | Modelled big drum | modal: sum of decaying sines, 1 render per key | labelled | F1 F2 F4 F14 | - | REPLACE | Taiko, hand drums, temple blocks and bamboo (group handperc) |
| `perc-hand-drum` | Modelled hand drum | modal: sum of decaying sines, 1 render per key | labelled | F1 F2 F4 F14 | - | REPLACE | Taiko, hand drums, temple blocks and bamboo (group handperc) |
| `perc-temple` | Modelled temple blocks | modal: sum of decaying sines, 1 render per key | labelled | F1 F2 F4 F14 | - | REPLACE | Taiko, hand drums, temple blocks and bamboo (group handperc) |
| `perc-pipe` | Struck bamboo | modal: sum of decaying sines, 1 render per key | yes | F1 F2 F4 F14 | - | REPLACE | Taiko, hand drums, temple blocks and bamboo (group handperc) |
| `tubular-bells` | Modelled tubular bells | modal: sum of decaying sines, 1 render per key | labelled | F1 F2 F4 F14 | - | REPLACE | Tubular bells, church bell, hand bells, singing bowl and gong (group bells) |
| `church-bell` | Modelled church bell | modal: sum of decaying sines, 1 render per key | labelled | F1 F2 F4 F14 | - | REPLACE | Tubular bells, church bell, hand bells, singing bowl and gong (group bells) |
| `hand-bells` | Modelled hand bells | modal: sum of decaying sines, 1 render per key | labelled | F1 F2 F4 F14 | - | REPLACE | Tubular bells, church bell, hand bells, singing bowl and gong (group bells) |
| `singing-bowl` | Modelled singing bowl | modal: sum of decaying sines, 1 render per key | labelled | F1 F2 F4 F14 | style | REPLACE | Tubular bells, church bell, hand bells, singing bowl and gong (group bells) |
| `glass-bells` | Modelled glass bells | modal: sum of decaying sines, 1 render per key | labelled | F1 F2 F4 F14 | - | IMPROVE | Add beating partials and variation between strikes. |
| `gong` | Modelled gong | modal: sum of decaying sines, 1 render per key | labelled | F1 F2 F4 F14 | - | REPLACE | Tubular bells, church bell, hand bells, singing bowl and gong (group bells) |
| `bell-dust` | Worn modelled bell | modal: sum of decaying sines, 1 render per key | labelled | F1 F2 F4 F14 | style | REPLACE | Same recordings, then effects in the app. Tubular bells, church bell, hand bells, singing bowl and gong (group bells) |
| `bell-fm` | Digital bell | FM: 4 operators | no | - | text | KEEP | Electronic on purpose. |
| `bell-fm-ice` | Ice bells | FM: 4 operators | no | - | style, text | KEEP | Electronic on purpose. |
| `bell-fm-dark` | Dark bell | FM: 4 operators | no | - | style | KEEP | Electronic on purpose. |
| `bell-fm-alarm` | Struck pipe | FM: 4 operators | no | - | - | KEEP | Electronic on purpose. |
| `bell-night` | Dark trap bell | FM: 4 operators | no | - | style | KEEP | Electronic on purpose. |
| `bell-haunt` | Haunted detuned bell | FM: 4 operators | no | - | style | KEEP | Electronic on purpose. |
| `bell-tiny` | Tiny high bell | FM: 4 operators | no | - | style | KEEP | Electronic on purpose. |
| `bell-neon` | Wide eighties bell | FM: 4 operators | no | - | style | KEEP | Electronic on purpose. |
| `perc-fm-block` | Digital wood block | FM: 4 operators | labelled | - | - | KEEP | Electronic on purpose. |
| `perc-fm-tom` | Digital tuned drum | FM: 4 operators | no | - | - | KEEP | Electronic on purpose. |

### Drum kits

| Id | Name shown | How it is made | Claims a real instrument | Faults | Generator | Verdict | Real instrument, or what to do |
|---|---|---|---|---|---|---|---|
| `kit-studio` | Dry studio kit | 18 pads, all synthesised | yes | F1 F10 F11 | style, text | REPLACE | Acoustic drum kit (group kitac) |
| `kit-rock` | Big room rock kit | 18 pads, all synthesised | yes | F1 F10 F11 | - | REPLACE | Acoustic drum kit (group kitac) |
| `kit-brushes` | Soft brushes kit | 16 pads, all synthesised | yes | F1 F10 F11 | style, text | REPLACE | Jazz kit with brushes (group kitbrush) |
| `kit-seventies` | Taped seventies kit | 17 pads, all synthesised | yes | F1 F10 F11 | style, text | REPLACE | Acoustic drum kit (group kitac) |
| `kit-deepboom` | Deep boom kit | 21 pads, all synthesised | no | - | style | KEEP | Electronic on purpose. |
| `kit-house` | House drive kit | 17 pads, all synthesised | no | - | style, text | KEEP | Electronic on purpose. |
| `kit-dusty` | Dusty loops kit | 16 pads, all synthesised | yes | F1 F10 F11 | style, text | REPLACE | Same recordings, then effects in the app. Acoustic drum kit (group kitac) |
| `kit-trap` | Trap weight kit | 18 pads, all synthesised | no | - | style, text | KEEP | Electronic on purpose. |
| `kit-techno` | Warehouse kit | 16 pads, all synthesised | no | - | style, text | KEEP | Electronic on purpose. |
| `kit-gated` | Gated eighties kit | 17 pads, all synthesised | no | - | style, text | KEEP | Electronic on purpose. |
| `kit-electro` | Electro zap kit | 16 pads, all synthesised | no | - | style, text | KEEP | Electronic on purpose. |
| `kit-chip` | Eight-bit chip kit | 14 pads, all synthesised | no | - | style, text | KEEP | Electronic on purpose. |
| `kit-industrial` | Scrap metal kit | 14 pads, all synthesised | no | - | style, text | KEEP | Electronic on purpose. |
| `kit-hands` | Hand percussion kit | 21 pads, all synthesised | yes | F1 F10 F11 | style | REPLACE | Hand percussion (group handset) |
| `kit-orchestra` | Concert percussion kit | 20 pads, all synthesised | yes | F1 F10 F11 | style, text | REPLACE | Concert percussion (group orchperc) |
| `kit-drill` | Sliding drill kit | 20 pads, all synthesised | no | - | style, text | KEEP | Electronic on purpose. |
| `kit-hardtrap` | Hard trap kit | 20 pads, all synthesised | no | - | style | KEEP | Electronic on purpose. |
| `kit-boombap` | Crunchy boom bap kit | 20 pads, all synthesised | yes | F1 F10 F11 | style, text | REPLACE | Same recordings, then effects in the app. Acoustic drum kit (group kitac) |
| `kit-lofi` | Soft dust kit | 20 pads, all synthesised | yes | F1 F10 F11 | style, text | REPLACE | Same recordings, then effects in the app. Acoustic drum kit (group kitac) |
| `kit-rnb` | Smooth R&B kit | 20 pads, all synthesised | no | - | style, text | KEEP | Electronic on purpose. |
| `kit-deephouse` | Deep minimal kit | 20 pads, all synthesised | no | - | style | KEEP | Electronic on purpose. |
| `kit-hardtechno` | Hard techno kit | 18 pads, all synthesised | no | - | style | KEEP | Electronic on purpose. |
| `kit-synthwave` | Neon drive kit | 19 pads, all synthesised | no | - | style, text | KEEP | Electronic on purpose. |
| `kit-glitch` | Glitch and gloss kit | 18 pads, all synthesised | no | - | style | KEEP | Electronic on purpose. |
| `kit-festival` | Festival drive kit | 18 pads, all synthesised | no | - | style, text | KEEP | Electronic on purpose. |
| `kit-motion` | Impacts and textures kit | 16 pads, all synthesised | no | - | - | KEEP | Electronic on purpose. |
| `kit-recorded` | Recorded acoustic kit | 20 pads. 16 recordings: kick 4 loudnesses, snare 3, closed hat 4, the rest 1; 9 pads are synthesised | yes | F9 | - | REPLACE | Acoustic drum kit (group kitac) |
| `kit-recorded-hands` | Recorded claps and shaker | 20 pads. 20 recordings, 1 loudness, 1 per key | yes | F9 | - | IMPROVE | Recordings stay. The 6 claps and 14 shakes should take turns on one key each. Now each take has its own key. |

## Generator and template songs

- `src/music/generate/sound.ts:20-23`: `kitOf` searches only `KITS`, and `canPlay` only presets and `KITS`. Recorded sets and recorded kits are never chosen.
- `src/music/generate/sound.ts:16` gives the built-in that stands behind each part. `:45` gives the home note. `:57` holds loudness offsets for quiet kits.
- `src/music/generate/styles.ts` holds the sound lists of the 14 styles: rap `:106`, trap `:124`, drill `:143`, freestyle `:161`, boombap `:180`, hiphop `:198`, lofi `:216`, edm `:234`, house `:253`, techno `:271`, electropop `:290`, synthwave `:308`, rnb `:326`, experimental `:344`.
- The same seed must give the same song. A change to these lists can change what an old seed makes.

Template songs (`src/state/templates.ts`) use built-in instruments only. They have no patch and no kit, so they gain from every better built-in at once.

| Template | Tracks | Band chords |
|---|---|---|
| pop | piano, epiano, strings | piano |
| songwriter | piano, guitar-nylon | guitar-nylon, strummed |
| blues | piano, guitar-overdrive | guitar-clean |
| jazz | vibraphone, guitar-jazz | guitar-jazz |
| waltz | strings, piano | guitar-nylon |
| lofi | vibraphone, pad | epiano |
| edm | lead, synthbass | pad |
| film | strings twice, piano | strings |
| lead | piano | genre default |
| hymn | organ four times | genre default |
| blank | piano | genre default |
| sampling | synthbass, epiano | genre default |
| hiphop | synthbass | genre default |
| remix | synthbass, lead | genre default |

The defaults of each genre are in `src/audio/presets.ts:122-133`.

## What must change with a new sound

### Decide first

1. **Old songs.** `tests/audio/legacy.spec.ts` requires that songs of version 3 and 4 sound the same, within 0.0005 in level. Its songs use the built-in piano, strings, lead, organ, epiano, the band, `ep-tine`, `piano-felt`, `ep-reed` and `drum:studio-*`. If a built-in id gets new recordings in place, this test fails and old songs change. The other way is a new id for the new sound, with new songs using it by default.
2. **File names.** The service worker keeps sample files in a cache that has no version (`public/sw.js`, `stagewrite-samples-v1`), and always answers from the cache first. A file that is replaced under the same name does not reach people who already have it. Give new recordings new names.
3. **Size.** See the 5 MB limit below. "Save all sounds for offline" fetches every file, so its size and time grow too.

### Sound data and engine

- `src/audio/presets.ts`: `INSTRUMENT_INFO` (`:26`), `SAMPLE_MAPS` (`:135`), `DRUM_FILES` (`:148`), `ALL_SAMPLE_PATHS` (`:159`), `GM_MAP`, genre defaults (`:122`). `hatOpen2.mp3` and `snare3.mp3` are in `public/samples/drums` but are not in `DRUM_FILES`.
- `src/audio/samples.ts`, `src/audio/voices.ts` (`SAMPLE_LEVEL` `:313`, `RELEASE` `:317`, `SYNTHS`), `src/audio/player.ts`, `src/audio/engine.ts:230`, `:257`, `src/audio/renderAudio.ts`. Live sound and export must choose the same recording.
- `src/audio/instruments/recorded.ts`, `recorded-files.ts` and `recorded-hashes.json` (both written by `scripts/make-recorded.mjs`), `sets.ts`, `hits.ts`, `origins.ts`, `programs.ts`, `automate.ts:25`.
- `src/audio/instruments/presets/index.ts` (the list `SOUNDS`), `kinds.ts` (groups in the browser), `types.ts`.
- `src/audio/midi.ts:133`, `src/audio/midiImport.ts:217`: General MIDI programmes.
- `src/audio/loops/starter.ts`, `src/audio/loops/write.ts:48-53`: loops that are made from kits and presets.
- `src/app/health/plan.ts:22`, `src/app/health/costs.json`, `tests/bench/costs.mjs`: processor cost of each sound.

### Loudness

- `src/audio/instruments/presets/levels.ts` holds one trim for each preset. `tests/audio/presets.spec.ts` writes it with `LEVELS=1`. Do not edit it by hand.
- Built-ins use `SAMPLE_LEVEL` in `voices.ts`. Recorded hits use `level` in `hits.ts:21-30`.

### Pickers and browsers

- `src/features/instruments/library.ts:15-24` (list of the browser, the band group, `:87`), `load.ts:20`, `PatchPanel.tsx`.
- `src/features/browser/InstrumentsTab.tsx:16`, `:98`: categories and kinds.
- `src/features/band/useChannelActions.tsx:59`, `:301`, `:316`, `:343`; `DrumEditor.tsx:161`; `DrumStudio.tsx:39`; `PadPanel.tsx:24`, `:60`; `channels.ts:30`, `:36`; `icons.tsx:54`.
- `src/features/inspector/Inspector.tsx:194`, `InstrumentOptions.tsx:3`.
- `src/features/generate/BeatGenerator.tsx:190-191`: lists only `KITS` and `PRESETS`.
- `src/music/generate/request.ts:34-49`: words of a typed request and the ids they mean. `sound.ts` and `styles.ts` as above.
- `src/features/compose/ComposePanel.tsx:257`, `src/music/compose/scale.ts:52-54`.
- `src/features/projects/TemplateDialog.tsx:93`, `projects/preview.ts`, `src/features/mixer/chains.ts:27-30`, `src/features/score/musicxml.ts:399`.
- Names with "Modelled" or "Synth" in `src/audio/instruments/presets/*.ts` once they are recorded.

### Song format

- `src/state/format.ts`: `NEW_SOUNDS` (`:22`), `NEW_KITS` (`:33`), `SPARE` (`:35`), `STAND_INS` (`:52`), `newRecording` (`:60`), `SETS_OF_5` and `since6` (`:76-78`). Each new recorded set needs a built-in in `STAND_INS`. Without one the track falls back to its own built-in.
- `src/audio/instruments/hits.ts`: each new hit needs `like`, the drum that version 4 plays.
- `src/state/schema.ts:190`, `:308`, `src/state/project.ts:25`.
- Ids are saved in songs. Never rename or remove one.

### Offline use

- `public/sw.js`: cache `stagewrite-samples-v1`, every path under `samples/`.
- `src/features/settings/SettingsPanel.tsx:99-121`: "save all sounds" uses `ALL_SAMPLE_PATHS`. With new files in the list, the button no longer says "done" for people who saved everything before.

### Credits and licences

- `src/features/io/credits.ts:60-76` sorts built-in files by folder name. A file from an unknown folder, without an entry in `origins.ts`, is counted as cymbals and toms. Add each new folder.
- `src/audio/instruments/origins.ts:17`, `SAMPLE-LICENSES.md` (one entry for each folder), `public/licences.txt`, `src/licences.test.ts`.
- `public/licences.txt` names jRhodes3d only. It does not name FluidR3, DWSD, FreePats, Virtuosity Drums or the Versilian library. It points to `SAMPLE-LICENSES.md` in the source repository. FluidR3 and DWSD ask for a credit, so check if this is enough.
- Present sources: FluidR3 GM for piano, bass and guitars (CC BY 3.0 US by one source, MIT by its author); DWSD (CC BY) and CC0 files for the band drums; FreePats (CC0) for ukulele and recorded guitar; jRhodes3d (CC BY 4.0); Virtuosity Drums and Versilian library.

### Tests that stop a change

| Test | What it requires |
|---|---|
| `src/audio/instruments/recorded.test.ts:20-31` | FLAC files only, with fixed sizes and hashes, and no other file in the folders |
| `recorded.test.ts:33` | All recorded files below 5 MB |
| `recorded.test.ts:36` | Every file is in `ALL_SAMPLE_PATHS` |
| `recorded.test.ts:46-52` | Exactly one zone for each key and velocity. This blocks round robin |
| `recorded.test.ts:79-84` | One file for each loudness step of a hit. This blocks round robin |
| `recorded.test.ts:98-100` | Which pads of the recorded kit are synthesised, and its sources |
| `recorded.test.ts:105` | No source asks a finished song for a credit. This limits which licences can be used |
| `tests/audio/recorded.spec.ts:83-86`, `:141` | -23 LUFS within 3 dB in the middle and 6 dB elsewhere; hits within 1.5 dB of their level |
| `tests/audio/presets.spec.ts:43-45` | Presets within 2.5 dB below and 0.5 dB above the target; new ones within 1.5 dB |
| `tests/audio/legacy.spec.ts` | Old songs sound the same |
| `src/audio/instruments/ids.test.ts` | Lists of ids |
| `src/audio/instruments/instruments.test.ts:60-76`, `:87-120` | Unique names, 20 or more in each category, 6 or more in each kind, loudness of kits |
| `src/state/format.test.ts:81-83`, `:125` | 291 presets of version 4, stand-ins |
| `src/audio/arrange.test.ts`, `arrange.reference.ts` | Notes, strum times and velocities of the band |
| `src/features/io/credits.test.ts:91-93`, `src/licences.test.ts` | Credits |
| `src/features/band/icons.test.ts:11`, `src/features/score/musicxml.test.ts:95`, `:231`, `src/audio/midi.test.ts:221-224`, `src/audio/instruments/programs.test.ts`, `src/state/templates.test.ts:35`, `src/audio/engine.test.ts` | Instrument lists, icons, programmes |
| `tests/audio/instruments.spec.ts`, `beat-sounds.spec.ts`, `boom.spec.ts`, `kinds.spec.ts`, `start.spec.ts`; `tests/e2e/recorded.spec.ts`, `instruments.spec.ts`, `studio5.spec.ts` | Names and levels in the browser |

None of these tests was run for this audit.
