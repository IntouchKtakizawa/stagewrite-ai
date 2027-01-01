# Instruments before the overhaul: measurements

41 phrases, rendered on 1 January 2027 from commit c363cf3, whose sounds are those of the live app. These are numbers only. Nobody has judged by ear what is written here, and nothing here says how the instruments sound.

## How to repeat it

```
REALISM_OUT=<folder> npx playwright test -c playwright.realism.config.ts
node scripts/realism-metrics.mjs <folder> --out <name>
node scripts/realism-metrics.mjs <folder before> <folder after> --out <name>
```

`REALISM_ONLY=<id>,<id>` renders some of the phrases. `REALISM_UPGRADE=1` applies the `upgrade` that a phrase in `tests/realism/phrases.ts` may have; none has one yet. The files are WAV, 48 kHz, 24 bits, with nothing turned up or down, and each has its score beside it as JSON. They are not kept in git. Two renders of a phrase can differ in the last bits (-104 dB at most in five phrases rendered three times), because the browser adds voices in no fixed order.

## What the columns mean

- **RMS and crest** leave out silence at both ends. **LUFS** is integrated loudness after ITU-R BS.1770; four files were checked against ffmpeg and agree to 0.1.
- **Onset range** is the distance between the 5th and 95th percentiles of the level of the strokes, over their first 120 ms.
- **Centroid** is the middle of the spectrum over the first 200 ms of each stroke (median). **Hard/soft centroid** divides that of the hardest stroke by that of the softest on the same key. 1.00 means that only the level changes.
- **Repeat similarity** is the correlation of a stroke with the one before it on the same key at the same velocity, over 150 ms at most, whatever their levels are (median over **Pairs**). 1.000 means the same waveform again. Other notes that still sound lower it. **Best of three** takes the closest of the last three, and shows sounds that only take turns.
- **Lag** is the time from where a stroke is written to where it has risen by a fifth of its level (median), so a slow attack is a lag. **Lag spread** is the median distance from that, which is the deviation in timing.
- **Ring T60** is the decay while the last note is held, and **release T60** after it is let go. Both continue the slope that was measured to 60 dB.
- **Clicks** are sudden jumps in the waveform. Those **away from notes** are not within about 10 ms of the start of a note. They are candidates to listen to, and not proven faults.
- **DC** is the worst mean of a channel, where 1 is full scale. **Clipped** counts samples that were over full scale before the file was written.
- `-` means that it could not be measured: there was no such pair, or the sound did not fall by at least 10 dB in the time there was.

Parts that the band plays (the two strums, the band drums, and the band in two arrangements) are loosened in time and level by the app, as in an export. Written tracks are played exactly as written. This sets the two apart in the similarity and lag columns more than the instruments do. No phrase uses effects.

## Measurements

| File | Peak dB | RMS dB | LUFS | Crest dB | Onset range dB | Centroid Hz | Hard/soft centroid | Repeat similarity | Pairs | Best of three | Lag ms | Lag spread ms | Ring T60 s | Release T60 s | Clicks | Away from notes | Clipped | DC |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| bass-funk | -12.3 | -32.5 | -29.3 | 20.3 | 7.4 | 777 | 1.48 | 1.000 | 3 | 1.000 | 1.3 | 0.3 | 7.80 | - | 0 | 0 | 0 | -0.00003 |
| bass-line | -13.7 | -28.0 | -26.5 | 14.2 | 4.5 | 193 | 1.00 | 1.000 | 3 | 1.000 | 25.7 | 0.0 | - | - | 0 | 0 | 0 | 0.00002 |
| brass-section | -10.2 | -29.7 | -25.3 | 19.5 | 11.1 | 1881 | 2.01 | 1.000 | 3 | 1.000 | 11.9 | 1.2 | - | - | 0 | 0 | 0 | 0.00000 |
| cello-solo | -17.7 | -30.2 | -28.2 | 12.5 | 4.3 | 529 | 1.43 | 1.000 | 3 | 1.000 | 26.4 | 0.0 | - | 0.21 | 0 | 0 | 0 | 0.00000 |
| clarinet-solo | -22.7 | -30.5 | -27.8 | 7.8 | 3.0 | 1113 | 1.50 | 1.000 | 5 | 1.000 | 10.3 | 0.1 | - | - | 0 | 0 | 0 | 0.00000 |
| control-bass | -19.6 | -29.8 | -29.9 | 10.2 | 4.5 | 301 | 1.47 | 1.000 | 4 | 1.000 | 1.2 | 0.1 | - | - | 0 | 0 | 0 | 0.00022 |
| control-lead | -20.2 | -30.2 | -26.8 | 10.1 | 2.8 | 1832 | 1.41 | 0.956 | 8 | 1.000 | 1.0 | 0.0 | - | 0.11 | 0 | 0 | 0 | 0.00000 |
| control-pad | -12.1 | -29.3 | -25.1 | 17.1 | 10.8 | 400 | 1.27 | 0.999 | 3 | 0.999 | 39.9 | 1.6 | - | 1.63 | 0 | 0 | 0 | 0.00000 |
| drums-band | -3.8 | -19.6 | -17.8 | 15.8 | 20.2 | 5781 | 0.80 | 0.490 | 21 | 0.902 | -1.6 | 2.8 | - | 0.65 | 3 | 0 | 0 | 0.00000 |
| drums-recorded-kit | -3.6 | -21.7 | -19.7 | 18.1 | 19.8 | 3544 | 1.02 | 0.986 | 19 | 1.000 | 1.5 | 0.6 | - | 1.00 | 0 | 0 | 0 | -0.00032 |
| epiano-builtin | -13.6 | -28.7 | -27.0 | 15.2 | 10.1 | 481 | 1.39 | 0.952 | 3 | 1.000 | 0.5 | 0.4 | - | 0.22 | 0 | 0 | 0 | -0.00683 |
| epiano-recorded | -12.8 | -28.8 | -26.5 | 16.1 | 8.1 | 485 | 1.56 | 1.000 | 3 | 1.000 | 0.3 | 0.1 | - | 0.25 | 0 | 0 | 0 | -0.00002 |
| flute-solo | -21.6 | -30.5 | -27.7 | 8.9 | 3.0 | 2702 | 1.67 | 1.000 | 5 | 1.000 | 11.0 | 0.0 | - | - | 0 | 0 | 0 | -0.00001 |
| glockenspiel | -16.3 | -33.1 | -28.2 | 16.8 | 4.6 | 2314 | 1.08 | 1.000 | 4 | 1.000 | 0.8 | 0.4 | 2.34 | - | 0 | 0 | 0 | -0.00001 |
| guitar-finger-nylon | -16.6 | -32.3 | -29.4 | 15.6 | 6.9 | 1254 | 1.37 | 0.763 | 7 | 1.000 | 10.5 | 0.8 | 3.04 | 0.34 | 0 | 0 | 0 | -0.00001 |
| guitar-finger-steel | -13.0 | -35.3 | -29.1 | 22.3 | 3.9 | 3505 | 1.29 | 1.000 | 5 | 1.000 | 1.9 | 0.3 | 4.24 | - | 0 | 0 | 0 | 0.00000 |
| guitar-lead | -23.0 | -36.7 | -30.9 | 13.7 | 6.8 | 2334 | 1.27 | 1.000 | 4 | 1.000 | 25.1 | 0.1 | - | 0.33 | 0 | 0 | 0 | -0.00001 |
| guitar-rhythm-rock | -14.7 | -31.4 | -26.8 | 16.7 | 8.7 | 2759 | 1.56 | 1.000 | 5 | 1.000 | 7.6 | 0.0 | - | 0.35 | 0 | 0 | 0 | -0.00001 |
| guitar-strum-clean | -8.4 | -25.2 | -21.8 | 16.8 | 7.1 | 1842 | 0.99 | 0.505 | 5 | 0.562 | 9.4 | 4.4 | - | 0.35 | 0 | 0 | 0 | -0.00008 |
| guitar-strum-nylon | -7.5 | -23.7 | -21.4 | 16.2 | 5.8 | 1026 | 1.05 | 0.691 | 5 | 0.664 | 12.3 | 6.0 | - | 0.33 | 0 | 0 | 0 | -0.00006 |
| harp-arpeggio | -11.4 | -30.3 | -26.6 | 18.8 | 3.5 | 1404 | 1.08 | 0.950 | 6 | 0.930 | 2.2 | 1.7 | 3.58 | 0.70 | 0 | 0 | 0 | -0.00002 |
| marimba | -19.4 | -33.6 | -30.7 | 14.2 | 5.0 | 335 | 1.02 | 1.000 | 4 | 1.000 | 1.3 | 0.5 | 1.70 | - | 0 | 0 | 0 | -0.00009 |
| music-box | -17.5 | -32.6 | -28.8 | 15.2 | 2.2 | 1602 | 1.03 | 1.000 | 6 | 1.000 | 0.6 | 0.3 | 1.63 | - | 0 | 0 | 0 | -0.00002 |
| organ-chords | -13.9 | -30.9 | -28.3 | 17.0 | 13.2 | 495 | 1.00 | 1.000 | 5 | 1.000 | 3.3 | 0.0 | - | - | 0 | 0 | 0 | 0.00000 |
| percussion-hands | -5.0 | -27.1 | -24.5 | 22.1 | 20.5 | 9515 | 1.00 | 1.000 | 15 | 1.000 | -0.8 | 0.1 | - | - | 0 | 0 | 0 | 0.00000 |
| piano-chords | -8.9 | -29.1 | -26.4 | 20.3 | 7.9 | 1683 | - | 0.794 | 1 | - | 6.3 | 1.1 | 6.21 | 0.28 | 0 | 0 | 0 | -0.00011 |
| piano-felt | -22.3 | -36.4 | -33.3 | 14.1 | 5.4 | 467 | 1.37 | 1.000 | 5 | 1.000 | 2.3 | 0.6 | 3.69 | 0.19 | 0 | 0 | 0 | -0.00001 |
| piano-repeat | -12.8 | -31.3 | -27.6 | 18.5 | 6.2 | 1776 | - | 1.000 | 18 | 1.000 | 4.6 | 0.4 | 4.28 | 0.27 | 0 | 0 | 0 | -0.00003 |
| piano-upright | -12.2 | -35.2 | -31.8 | 23.0 | 7.8 | 1546 | 1.24 | 1.000 | 3 | 1.000 | 1.7 | 0.0 | 5.10 | 0.18 | 0 | 0 | 0 | -0.00004 |
| piano-velocity | -11.4 | -31.6 | -28.2 | 20.2 | 17.9 | 1465 | 1.62 | - | 0 | - | 4.5 | 0.1 | 8.62 | 0.27 | 0 | 0 | 0 | -0.00003 |
| song-cinematic | -6.4 | -23.2 | -21.0 | 16.8 | 5.2 | 1483 | - | 0.451 | 8 | 0.423 | 11.8 | 16.2 | - | 0.25 | 0 | 0 | 0 | -0.00012 |
| song-indie-folk | -3.2 | -19.0 | -16.9 | 15.8 | 7.7 | 4126 | - | 0.297 | 5 | 0.351 | 2.8 | 3.1 | - | 1.45 | 0 | 0 | 0 | -0.00006 |
| song-neo-soul | -3.2 | -19.7 | -17.9 | 16.5 | 12.6 | 3377 | 0.43 | 0.410 | 17 | 0.404 | 1.0 | 5.3 | - | 0.80 | 4 | 0 | 0 | -0.00007 |
| strings-ensemble-builtin | -15.0 | -31.3 | -28.1 | 16.3 | 11.7 | 1906 | 1.71 | 1.000 | 3 | 1.000 | 15.9 | 0.7 | - | 0.38 | 0 | 0 | 0 | 0.00000 |
| strings-ensemble-preset | -12.8 | -30.0 | -26.8 | 17.2 | 11.5 | 1183 | 1.71 | 1.000 | 3 | 1.000 | 46.8 | 0.4 | - | 0.30 | 0 | 0 | 0 | 0.00000 |
| strings-pizzicato | -14.9 | -31.8 | -28.9 | 16.9 | 3.0 | 586 | 1.45 | 1.000 | 3 | 1.000 | 0.3 | 0.0 | 0.79 | - | 0 | 0 | 0 | -0.00005 |
| trumpet-solo | -17.5 | -32.2 | -26.7 | 14.7 | 6.1 | 2706 | 1.88 | 1.000 | 4 | 1.000 | 9.0 | 1.2 | - | - | 0 | 0 | 0 | 0.00000 |
| tubular-bells | -16.7 | -32.9 | -29.5 | 16.2 | 6.4 | 915 | 0.98 | 0.997 | 4 | 1.000 | 1.7 | 0.0 | 5.95 | 1.35 | 0 | 0 | 0 | -0.00002 |
| vibraphone | -15.8 | -31.9 | -29.3 | 16.1 | 9.0 | 558 | 1.28 | 1.000 | 3 | 1.000 | 0.2 | 0.3 | - | 0.48 | 0 | 0 | 0 | 0.00000 |
| violin-solo | -17.2 | -32.1 | -28.1 | 14.9 | 4.5 | 4387 | 1.00 | 1.000 | 5 | 1.000 | 15.7 | 0.0 | - | 0.14 | 0 | 0 | 0 | 0.00000 |
| xylophone | -10.3 | -30.7 | -26.5 | 20.4 | 3.5 | 1390 | 1.11 | 1.000 | 9 | 1.000 | 0.3 | 0.1 | 0.48 | - | 0 | 0 | 0 | -0.00007 |

## By family

Across all files nothing clipped, and no jump was found away from the start of a note. In the solo phrases, a repeated note at one velocity is nearly always the same waveform again.

### Acoustic guitar

The built-in nylon guitar uses samples, and the steel guitar is synthesised. In the studies, a repeated note finds an earlier stroke that matches it at 1.000 for both. The lower median of the picked nylon phrase (0.763) comes from its music, where other notes still ring under the repeated ones. The strum matches at 0.691, because the band moves each string by up to 7 ms at random; that says nothing about the samples. From the softest to the hardest stroke the centroid rises by 37 % (nylon) and 29 % (steel), and by 5 % in the strum, whose strokes differ less in velocity.

### Electric guitar

All three use samples. Repeated notes in the rhythm and lead phrases match at 1.000. The clean strum matches at 0.505, again with each string moved at random. The centroid rises by 56 % (distorted) and 27 % (overdriven) from soft to hard, and does not move in the strum. The overdriven notes reach a fifth of their level 25 ms after they are written, the distorted ones after 8 ms. No held note fell far enough to give a ring time.

### Grand piano

The built-in piano uses samples. Eighteen pairs of repeated notes and chords match at 1.000, the lowest at 0.994. Across velocities from 10 to 127 the level of the strokes spans 17.9 dB between the 5th and 95th percentiles, and the centroid is 62 % higher for the hardest stroke than for the softest. Notes are heard 4 to 6 ms after they are written, with a spread of about 1 ms or less. The ring times of 4 to 9 s are continued from a fall of much less than 60 dB. The one pair in the chord phrase is under the pedal, so its 0.794 includes the other notes.

### Electric piano

The built-in one is synthesised and the other uses recordings at several loudnesses. The recorded one matches at 1.000. The built-in one gives 0.952 from one stroke to the next and 1.000 between every second stroke: strokes 1 and 3 are the same, and so are 2 and 4. The likely cause is where a note starts within the 128-sample blocks in which the browser works. It is not variation that anyone designed. The same file has by far the largest DC offset of the set, -0.00683, which is about -43 dB. The centroid rises by 39 % (built-in) and 56 % (recorded) from soft to hard.

### Upright and felt piano

Both are synthesised. Repeated notes match at 1.000. The centroid rises by 24 % (upright) and 37 % (felt) from soft to hard. Strokes are heard about 2 ms after they are written. The level of strokes spans 7.8 dB in the upright phrase and 5.4 dB in the felt one.

### Bass

The built-in bass uses samples and the finger bass is synthesised. Repeated notes match at 1.000 in both. The centroid of the built-in bass is the same for soft and hard strokes (ratio 1.00), so velocity changes only its level there; for the finger bass it rises by 48 %. Notes of the built-in bass reach a fifth of their level 26 ms after they are written, against 1 ms for the finger bass.

### Strings

All are synthesised. Repeated notes match at 1.000 in all five files. The centroid rises by 71 % in both ensembles, 45 % in the pizzicato and 43 % in the cello, and not at all in the violin (1.00). The median lag follows the length of the attack: 16 ms for the built-in ensemble, 47 ms for the preset, 16 ms for the violin, 26 ms for the cello and under 1 ms for the pizzicato. The single large deviations are notes joined to the one before, where there is hardly a rise to find.

### Brass

Both are synthesised. Repeated notes match at 1.000. These have the largest change of centroid with velocity among the solo phrases: twice as high for the hardest stroke in the section and 88 % higher in the trumpet. Notes reach a fifth of their level 9 to 12 ms after they are written.

### Woodwind

Both are synthesised. Repeated notes match at 1.000, the lowest pair at 0.998. The centroid rises by 67 % (flute) and 50 % (clarinet). Strokes lie within about 3 dB of each other between the 5th and 95th percentiles, among the narrowest of the set, and the crest factors of 8 to 9 dB are the lowest.

### Organ

Synthesised. Repeated notes match at 1.000 and the centroid does not move with velocity (1.00). The onset range of 13.2 dB comes from chords against single notes and from the study, whose strokes do get louder.

### Harp

Synthesised. The median of the repeated notes is 0.950 and the lowest pair is 0.609. Notes ring into each other in the phrase and the study, so these pairs are not alone, and the file does not show how much a single stroke varies. The centroid rises by 8 % from soft to hard.

### Mallets and bells

All six are synthesised. Repeated notes match at 0.997 to 1.000. The centroid changes by 11 % or less from soft to hard in five of them, and by 28 % in the vibraphone. Strokes are heard within 2 ms of where they are written. Ring times go from 0.48 s (xylophone) to 5.95 s (tubular bells). The held vibraphone note did not fall far enough to be measured.

### Drum kit

The drums of the band use samples; the other kit has recordings and some synthesised pieces. In the band the same stroke matches the one before at 0.490 and the best of three at 0.902: the engine draws a random number for each stroke, moves it by up to 7 ms, and other drums sound at the same time. In the recorded kit, whose strokes are written and not moved, they match at 0.986, and the best of three at 1.000. Three jumps were found in the band file, all where a stroke begins and none elsewhere.

### Hand percussion

Synthesised. Repeated strokes match at 1.000 in 15 pairs, the lowest at 0.999. The onset range of 20.5 dB is the widest of the set. The centroid does not move with velocity where the same stroke comes back at different velocities (1.00).

### Electronic control

These are synthesised and are meant to stay synthesised. They are here to show that a change to the other families leaves them as they are. In their studies repeated notes match an earlier one at 0.999 to 1.000. The lead gives 0.956 for its median because joined notes of the melody count too. The pad needs 40 ms to reach a fifth of its level.

### Arrangement

Many parts sound at once, so similarity (0.297 to 0.451), lag and centroid describe the mix and not one instrument. What can be compared here are the levels: -16.9 to -21.0 LUFS, peaks at or below -3.2 dB, and no clipped samples. Four jumps were found in the neo-soul file, all where a note begins.

## What plays each phrase

"Samples" began as files, and "synthesised" is calculated by the app. "Mixed" has both.

| File | Family | Sound | Made from |
| --- | --- | --- | --- |
| guitar-finger-nylon | Acoustic guitar | guitar-nylon | samples |
| guitar-finger-steel | Acoustic guitar | gtr-steel | synthesised |
| guitar-strum-nylon | Acoustic guitar | guitar-nylon | samples |
| guitar-lead | Electric guitar | guitar-overdrive | samples |
| guitar-rhythm-rock | Electric guitar | guitar-distortion | samples |
| guitar-strum-clean | Electric guitar | guitar-clean | samples |
| piano-chords | Grand piano | piano | samples |
| piano-repeat | Grand piano | piano | samples |
| piano-velocity | Grand piano | piano | samples |
| epiano-builtin | Electric piano | epiano | synthesised |
| epiano-recorded | Electric piano | recorded-epiano | samples |
| piano-felt | Upright and felt piano | piano-felt | synthesised |
| piano-upright | Upright and felt piano | piano-upright | synthesised |
| bass-funk | Bass | bass-finger | synthesised |
| bass-line | Bass | bass | samples |
| cello-solo | Strings | cello | synthesised |
| strings-ensemble-builtin | Strings | strings | synthesised |
| strings-ensemble-preset | Strings | strings-ensemble | synthesised |
| strings-pizzicato | Strings | strings-pluck | synthesised |
| violin-solo | Strings | violin | synthesised |
| brass-section | Brass | brass-section | synthesised |
| trumpet-solo | Brass | trumpet | synthesised |
| clarinet-solo | Woodwind | clarinet | synthesised |
| flute-solo | Woodwind | flute | synthesised |
| organ-chords | Organ | organ | synthesised |
| harp-arpeggio | Harp | harp | synthesised |
| glockenspiel | Mallets and bells | glockenspiel | synthesised |
| marimba | Mallets and bells | marimba | synthesised |
| music-box | Mallets and bells | music-box | synthesised |
| tubular-bells | Mallets and bells | tubular-bells | synthesised |
| vibraphone | Mallets and bells | vibraphone | synthesised |
| xylophone | Mallets and bells | xylophone | synthesised |
| drums-band | Drum kit | band drums | samples |
| drums-recorded-kit | Drum kit | kit-recorded | mixed |
| percussion-hands | Hand percussion | kit-hands | synthesised |
| control-bass | Electronic control | synthbass | synthesised |
| control-lead | Electronic control | lead-saw | synthesised |
| control-pad | Electronic control | pad-warm | synthesised |
| song-cinematic | Arrangement | strings, strings-low, piano, horn, choir-ah, harp, timpani | mixed |
| song-indie-folk | Arrangement | guitar-nylon, gtr-steel, bass, band drums, fiddle, glockenspiel | mixed |
| song-neo-soul | Arrangement | recorded-epiano, guitar-clean, bass-finger, band drums, pad-warm | mixed |
