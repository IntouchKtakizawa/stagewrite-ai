# What was measured for generator 6.1

**Nobody has listened yet.** The beats were written, rendered and measured by software, and the scores were read by an automated reviewer. Numbers can show that a mix is broken. They cannot show that music is good or sounds real. That needs ears, and the beats are kept for them.

## How

32 briefs over 16 styles, each rendered for about two minutes as a WAV file through the same path as an export. The old generator (6.0) and the new one got the same style, mood, tempo, key and seed. Where 6.0 had no such style, it got the closest one. Loudness, peaks and range follow ITU-R BS.1770 and EBU R 128. The render and measuring commands are in [GENERATOR.md](GENERATOR.md).

## Averages over the 32 beats

| | 6.0 | 6.1 |
| --- | --- | --- |
| Loudness, LUFS | -19.8 | -16.4 |
| Highest true peak, dBTP (average of the beats) | -3.8 | -2.2 |
| Loudness range, LU | 5.9 | 5.6 |
| Crest factor, dB | 17.6 | 15.8 |
| Share of sub, dB | -8.7 | -9.3 |
| Share of bass, dB | -5.5 | -5.1 |
| Share of low-mids, dB | -6.7 | -6.6 |
| Share of mids, dB | -8.6 | -8.7 |
| Share of upper mids, dB | -13.2 | -14.0 |
| Share of presence, dB | -20.3 | -20.4 |
| Share of air, dB | -21.3 | -22.2 |
| Width of the mids, % | 10.8 | 11.6 |
| Width of the upper mids, % | 7.2 | 8.8 |
| Loss in mono, dB | -0.2 | -0.2 |

No beat of 6.1 goes above -1.8 dBTP. The new beats are louder, which makes them seem better in a quick comparison, so they should be compared at equal loudness. Width and balance are on average as before.

## Each beat

| Beat | LUFS 6.0 | LUFS 6.1 | Peak, dBTP | Range, LU | Low-mids, dB | Width of mids, % |
| --- | --- | --- | --- | --- | --- | --- |
| altrnb-melancholic | -19.9 | -16.8 | -2.4 | 7.5 | -10.2 | 8 |
| altrnb-mysterious | -21.4 | -16.7 | -2.1 | 6.7 | -7.7 | 10 |
| boombap-chill | -20.7 | -17.4 | -2.4 | 5.0 | -4.2 | 5 |
| boombap-dark | -21.5 | -17.7 | -2.4 | 4.8 | -2.7 | 2 |
| boombap-romantic | -21.1 | -16.8 | -2.4 | 3.8 | -4.6 | 4 |
| cinematic-cinematic | -19.7 | -16.3 | -2.3 | 6.6 | -9.7 | 21 |
| cinematic-uplifting | -20.1 | -15.8 | -2.3 | 6.8 | -10.8 | 19 |
| drill-dark | -18.9 | -15.7 | -2.0 | 9.4 | -8.2 | 12 |
| drill-melancholic | -17.6 | -14.2 | -2.1 | 7.7 | -6.6 | 24 |
| drill-mysterious | -18.3 | -14.7 | -1.9 | 2.1 | -8.2 | 15 |
| edm-energetic | -18.9 | -16.0 | -2.1 | 5.7 | -6.5 | 20 |
| hiphop-chill | -20.0 | -17.4 | -2.1 | 4.1 | -6.1 | 12 |
| hiphop-uplifting | -18.4 | -17.3 | -2.4 | 5.1 | -4.8 | 8 |
| house-uplifting | -20.4 | -17.3 | -2.3 | 4.7 | -4.8 | 13 |
| indie-dreamy | -18.8 | -16.2 | -2.4 | 5.3 | -5.0 | 10 |
| indie-melancholic | -18.7 | -16.5 | -2.4 | 6.9 | -6.4 | 8 |
| lofi-chill | -24.0 | -19.1 | -2.4 | 3.5 | -3.2 | 6 |
| lofi-melancholic | -23.0 | -18.6 | -2.9 | 4.9 | -6.3 | 24 |
| melodicrap-dreamy | -18.9 | -15.5 | -2.2 | 7.3 | -9.7 | 15 |
| melodicrap-melancholic | -19.6 | -16.2 | -2.0 | 6.7 | -8.5 | 8 |
| melodicrap-uplifting | -18.5 | -14.8 | -1.8 | 4.2 | -7.1 | 5 |
| neosoul-chill | -21.2 | -17.3 | -2.4 | 6.2 | -3.4 | 4 |
| neosoul-romantic | -21.1 | -17.8 | -2.4 | 4.8 | -3.7 | 5 |
| neosoul-uplifting | -20.9 | -15.3 | -2.3 | 3.5 | -4.4 | 4 |
| pop-romantic | -19.8 | -16.5 | -1.9 | 4.6 | -5.7 | 7 |
| pop-uplifting | -18.0 | -15.8 | -2.1 | 5.2 | -6.5 | 7 |
| rap-aggressive | -18.1 | -15.2 | -2.3 | 4.5 | -8.4 | 21 |
| rnb-romantic | -22.2 | -18.3 | -2.3 | 7.0 | -6.0 | 7 |
| synthwave-dreamy | -19.3 | -15.8 | -2.4 | 3.9 | -6.2 | 21 |
| trap-cinematic | -18.4 | -14.9 | -2.0 | 9.0 | -7.2 | 17 |
| trap-dark | -18.2 | -14.8 | -2.2 | 3.4 | -9.1 | 23 |
| trap-melancholic | -19.2 | -15.1 | -2.3 | 6.8 | -10.5 | 6 |

Boom bap, neo-soul and lo-fi chill are close to mono in the mids. That suits the styles, but it is a place to check by ear.

## The scores

104 songs (the briefs with three seeds, and the styles without a brief) were counted before and after the corrections that this review led to. Counts are songs unless the row says something else.

| Problem | First version of 6.1 | Released |
| --- | --- | --- |
| Tune of the first hook covered by its accompaniment for more than half its time | 50 of 104 | 14 of 104 |
| Held tune note a semitone or minor ninth from a chord note | 62 | 6 |
| Pad of a hook that hardly adds a note to the chords | 60 of 95 | 24 of 95 |
| 16-bar sections with the same four bars of chord rhythm four times | 42 of 59 | 5 of 56 |
| 16-bar sections with the same four bars of bass rhythm four times | 34 of 61 | 31 of 58 |
| Intro that opens with the first bar of the hook | 84 of 91 | 0 of 91 |
| Tune of the pre-chorus as high as the hook | 18 of 31 | 2 of 30 |
| Bass that holds a second, a flat fifth or a seventh | 33 | 1 |
| Song that ends away from home | 86 | 0 |
| Last hook shorter than an earlier one | 18 of 90 | 0 of 89 |

The figures for the released version were taken before its last small tidying of the pad, in which the two notes it starts from came to depend on the seed.

## What is still weak

- Sung, bowed and blown lines are single recorded notes joined by rules. There are no recorded legato transitions, so slow exposed lines of strings, flute or horn are the likeliest to give the machine away.
- Guitars have no recorded slides, hammer-ons or scrapes of their own. Strums are single strings played one after the other.
- Electric pianos are mostly synthesised. The one recorded model asks for a credit, so it is never chosen without being asked for.
- The recorded trumpet, clarinet and soft piano are too thin for a leading part and are not chosen.
- Recorded instruments are fetched the first time they are needed: about 6 MB for a usual song and 20 MB for the largest of 24 that were measured, where 6.0 fetched nothing. Decoded they take up to 240 MB of memory on a desktop. Settings for lighter devices hold less. Without a connection, instruments that were not saved on the device before are silent, and the app says which.
- The control for acoustic instruments is a leaning and not a switch. Indie, neo-soul and cinematic songs use recorded instruments at any setting.
- Bass rhythm repeats every four bars in many long sections.
- Songs are in 4/4, and a style has a handful of chord loops. After many songs in one style they will be recognised.
- The mix is a starting point and not a master. The beats lie between -19 and -14 LUFS. Trap, drill and melodic rap are the loudest, above the -18 to -16 LUFS that suit a beat that still waits for a voice, so its level should come down before recording over it.
