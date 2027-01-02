# What was measured for generator 6.1

**Nobody has listened yet.** The beats were written, rendered and measured by software, and the scores were read by an automated reviewer. Numbers can show that a mix is broken. They cannot show that music is good or sounds real. That needs ears, and the beats are kept for them.

## How

32 briefs over 16 styles, each rendered for about two minutes as a WAV file through the same path as an export. The old generator (6.0) and the new one got the same style, mood, tempo, key and seed. Where 6.0 had no such style, it got the closest one. Loudness, peaks and range follow ITU-R BS.1770 and EBU R 128. The render and measuring commands are in [GENERATOR.md](GENERATOR.md).

## Averages over the 32 beats

| | 6.0 | 6.1 |
| --- | --- | --- |
| Loudness, LUFS | -19.8 | -16.5 |
| Highest true peak, dBTP (average of the beats) | -3.8 | -2.3 |
| Loudness range, LU | 5.9 | 5.7 |
| Crest factor, dB | 17.6 | 15.9 |
| Share of sub, dB | -8.7 | -9.2 |
| Share of bass, dB | -5.5 | -5.2 |
| Share of low-mids, dB | -6.7 | -6.7 |
| Share of mids, dB | -8.6 | -8.8 |
| Share of upper mids, dB | -13.2 | -14.0 |
| Share of presence, dB | -20.3 | -20.3 |
| Share of air, dB | -21.3 | -22.2 |
| Width of the mids, % | 10.8 | 11.1 |
| Width of the upper mids, % | 7.2 | 8.5 |
| Loss in mono, dB | -0.2 | -0.2 |

No beat of 6.1 goes above -1.8 dBTP. The new beats are louder, which makes them seem better in a quick comparison, so they should be compared at equal loudness. Width and balance are on average as before.

## Each beat

| Beat | LUFS 6.0 | LUFS 6.1 | Peak, dBTP | Range, LU | Low-mids, dB | Width of mids, % |
| --- | --- | --- | --- | --- | --- | --- |
| altrnb-melancholic | -19.9 | -17.0 | -2.4 | 8.6 | -10.7 | 7 |
| altrnb-mysterious | -21.4 | -16.9 | -2.1 | 7.1 | -7.9 | 10 |
| boombap-chill | -20.7 | -17.4 | -2.4 | 5.0 | -4.2 | 5 |
| boombap-dark | -21.5 | -17.7 | -2.4 | 4.8 | -2.7 | 2 |
| boombap-romantic | -21.1 | -16.8 | -2.4 | 3.8 | -4.6 | 4 |
| cinematic-cinematic | -19.7 | -16.5 | -2.3 | 6.5 | -9.8 | 22 |
| cinematic-uplifting | -20.1 | -15.9 | -2.3 | 6.8 | -11.0 | 19 |
| drill-dark | -18.9 | -15.8 | -2.0 | 9.8 | -8.3 | 9 |
| drill-melancholic | -17.6 | -14.2 | -2.1 | 7.9 | -6.7 | 24 |
| drill-mysterious | -18.3 | -14.7 | -2.0 | 2.1 | -8.3 | 14 |
| edm-energetic | -18.9 | -16.2 | -2.1 | 6.4 | -6.6 | 18 |
| hiphop-chill | -20.0 | -17.5 | -2.1 | 4.0 | -6.1 | 11 |
| hiphop-uplifting | -18.4 | -17.5 | -2.3 | 5.1 | -4.7 | 7 |
| house-uplifting | -20.4 | -17.4 | -2.3 | 4.7 | -4.8 | 12 |
| indie-dreamy | -18.8 | -16.5 | -2.4 | 5.4 | -5.3 | 10 |
| indie-melancholic | -18.7 | -16.8 | -2.4 | 7.0 | -6.2 | 6 |
| lofi-chill | -24.0 | -19.3 | -2.4 | 3.7 | -3.1 | 6 |
| lofi-melancholic | -23.0 | -18.8 | -3.1 | 5.4 | -6.2 | 24 |
| melodicrap-dreamy | -18.9 | -15.7 | -2.2 | 8.2 | -10.3 | 15 |
| melodicrap-melancholic | -19.6 | -16.2 | -2.0 | 6.7 | -8.8 | 7 |
| melodicrap-uplifting | -18.5 | -14.9 | -1.8 | 4.4 | -7.2 | 5 |
| neosoul-chill | -21.2 | -17.5 | -2.4 | 6.2 | -3.4 | 4 |
| neosoul-romantic | -21.1 | -17.9 | -2.4 | 5.0 | -3.9 | 5 |
| neosoul-uplifting | -20.9 | -15.3 | -2.3 | 3.5 | -4.5 | 4 |
| pop-romantic | -19.8 | -16.7 | -1.9 | 4.7 | -5.7 | 6 |
| pop-uplifting | -18.0 | -16.0 | -2.2 | 5.3 | -6.4 | 6 |
| rap-aggressive | -18.1 | -15.3 | -2.3 | 4.5 | -8.5 | 21 |
| rnb-romantic | -22.2 | -18.6 | -2.4 | 7.6 | -5.9 | 6 |
| synthwave-dreamy | -19.3 | -16.1 | -2.4 | 3.9 | -6.2 | 20 |
| trap-cinematic | -18.4 | -15.0 | -2.0 | 9.1 | -7.3 | 17 |
| trap-dark | -18.2 | -14.9 | -2.2 | 3.5 | -9.3 | 23 |
| trap-melancholic | -19.2 | -15.2 | -2.3 | 7.0 | -11.0 | 6 |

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
- Recorded instruments are fetched the first time they are needed: about 20 MB for a usual song and 76 MB in the largest of 100 that were tried, where 6.0 fetched nothing. Without a connection, instruments that were not saved on the device before are silent, and the app says which.
- The control for acoustic instruments is a leaning and not a switch. Indie, neo-soul and cinematic songs use recorded instruments at any setting.
- Bass rhythm repeats every four bars in many long sections.
- Songs are in 4/4, and a style has a handful of chord loops. After many songs in one style they will be recognised.
- The mix is a starting point at about -16 LUFS with room for a voice. It is not a master.
