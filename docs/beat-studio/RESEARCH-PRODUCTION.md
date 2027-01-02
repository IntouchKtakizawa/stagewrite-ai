# Production facts for the beat generator

Read on 2 January 2027 from web pages and papers. Nobody listened to audio for this file. It describes techniques only. Generation engines and encoders are covered in `RESEARCH-GENERATION.md` and `RESEARCH-AUDIO.md`.

## 1. How to read this file
- **`[12]`** means the fact comes from source 12 in the list at the end. **`(J)`** means my own musical judgement. A row or table marked `(J)` is judgement throughout, except where a cell carries a source number.
- Where the web gave no number (melody density, share of rests, comping grids, timing per layer), the value is `(J)`. Treat it as a starting value to check by ear.
- **Steps** are 1 to 16 in a 4/4 bar. Beats fall on 1, 5, 9, 13. `|` separates bars. `16>` means the chord of the *next* bar, struck early and held over the barline.
- **Swing** uses one scale: the position of the second 16th in each pair. 50 is straight, 60 is 3:2, 66.7 is a triplet. Delay of even steps = `(swing / 50 - 1) * step length`.
- **Timing** in ms: `+` is late, `-` is early. Apply it after swing.
- **Tempo** of trap, melodic rap and drill is the fast count (140), with the snare on step 9 or later. The same feel can be written at 70, but the steps then mean something else.
- **Voicings** are semitones above the chord root. `LH` is the left hand, `RH` the right hand. Octaves: middle C is C4, MIDI 60.
- Where only a range is given, use its middle as the default. A row in section 3 overrides the presets and defaults in sections 2 and 4.
- **Roman numerals** are relative to the tonic of the song. Lower case is minor. Several web pages label their own chords wrongly; numerals here were worked out again from the chord names.

## 2. Rules for every style
### 2.1 Repetition and form
| Fact | Use in code |
| --- | --- |
| In US hits of 2002 to 2021, 70.5% of chords sit in looping passages, against 53.7% in 1958 to 1991. 77% of distinct loops occur in only one song [1] | Loop the harmony without shame. Choose from many loops. Vary layers, rhythm and voicing before the chords |
| The average hit of 2012 to 2021 has 5.4 drum patterns, 10 pattern changes and 9 sections [2] | Generate 4 to 6 related drum patterns per song, not one plus fills |
| 85% of those songs change the drum pattern *inside* at least one section, yet 75% of sections (749 of 997) keep one pattern [2] | In about 1 section of 4, change pattern halfway. Never in all of them |
| 96% vary the number of drum layers, 78% vary the drum sounds, 77% vary the rhythm [2] | The three means of variation, in that order |
| The sound that changes most is the middle layer, snare or clap (73%). Kick and hats change in 32% each [2] | Verse rim or snap, chorus clap plus snare |
| A common last-chorus lift is hats going from 8ths to 16ths [2] | One simple rule for the final hook |
| 15% of songs with a pre-chorus use a "down" pre-chorus where the drums fall away [2] | Choose build 85%, drop 15% |
| Good pop arrangements seldom have more than five parts at a time, drums counted as one. Doublings do not count as a part [10] | Hard limit: 5 roles. Use 3 to 4 in a verse (J) |

### 2.2 Chords and voicing
- Keys leave the root to the bass [12][32]. This is the cheapest way to stop sounding like a chord chart.
- Spread low notes, close up high notes [18]. Nothing closer than a 5th below C3, nothing closer than a 3rd below G3 (J).
- Next chord: hold common tones in the same octave and move the others by 1 or 2 semitones [20]. Cost function (J): sum of movement, plus 3 for each parallel octave with the bass, plus 4 if the top note leaps more than a 4th. **Switch this off for boom bap and house**, where one fixed shape moves in parallel on purpose.
- **Top note.** In neo-soul and R&B, keep one shared note on top of several chords [17]. Elsewhere let the top line move by step and peak once in 4 or 8 bars (J).
- Good comping range: about a 5th below to a 5th above middle C, F3 to G4 [15]. Rootless voicings may go from C3 to A4.
- In a listening test, medium syncopation (son and rumba clave) was rated best. Plain triads and four-note chords with extensions were rated **alike**; chords with a flat ninth rubbing inside were rated worse and weakened the effect of the rhythm [6]. So rhythm earns more than extensions. Use extensions for style, and keep flat-ninth clashes for short passing chords (J).

| Name | Semitones above the root | Use |
| --- | --- | --- |
| m9 open | LH 0, 10; RH 14, 15, 19 | The 9 and the minor 3 rub together. Neo-soul, R&B |
| m9 rootless | 3, 7, 10, 14 or inverted 10, 14, 15, 19 | When the bass plays |
| maj9 rootless | 4, 7, 11, 14 or 11, 14, 16, 19 | The notes of the minor 7th chord a major 3rd higher |
| m11 | LH 0, 7, 10; RH 14, 15, 17 | 9 and 11 thicken a minor 7th [17] |
| maj13 | LH 0, 7; RH 11, 14, 16, 21 | 9 and 13 thicken a major 7th [17] |
| 13 rootless | 4, 10, 14, 21 | Dominant without a root |
| 7 altered | 4, 10, 15, 20 | 3, b7, #9, b13. Resolve by semitone |
| m7 quartal | 0, 5, 10, 15, 19 | Stacked 4ths with a 3rd on top. Floating |
| Shell | LH 0, 10 or 0, 11; RH one or two notes | Boom bap, lo-fi |
| Open fifth spread | LH 0, 7; RH 15 (or 16), 19 or 24 | Trap, cinematic [32] gives the idea: root and 5th low, 3rd or 7th high |
| Drop 2 | Close chord, second note from the top down an octave | Any instrumental answer |

### 2.3 Comping rhythm
Rhythms known from teaching material, in steps:

| Pattern | Grid | Source |
| --- | --- | --- |
| Charleston | `1 7` | search summary of [16] |
| Push | Next chord on step 15 or 16, held | 15 [16], 16 [13] |
| Funk cell A | `1 3 6` (about 108 BPM) | [15] |
| Funk cell B | `1 2 6 9 10` | [15] |
| Piano house, 2 bars | `1 5 9 12 15 \| 3 6 9 12 15` | worked out from the steps in [14] |
| 3+3+2 | `1 4 7 9 12 15` | the drill hat in [27][28] |

- Syncopated keys need a straight part beside them. If every part is syncopated, the effect is lost [15]. Rule (J): keys syncopated means hats or bass straight, and the reverse.
- A push must be consistent. Put it at the same place in every 2 or 4 bar unit, or it sounds like a mistake [16].
- **Default phrase plan (J)** for comped or chopped parts where a style gives no other (never for held pads or ostinatos): bar 1 pattern A; bar 2 A with the last hit moved to `16>`; bar 3 A; bar 4 A with the second half silent or one answer chord; bars 5 to 7 as 1 to 3; bar 8 two chords, then a rest from step 13.
- **Note length matters as much as position (J).** Give each hit one of: stab (0.5 to 1 step), held until the next hit minus half a step, or held through. Mix two lengths in one bar.

### 2.4 Human playing
| Fact | Use in code |
| --- | --- |
| Notes of a played chord almost never start together. Players often stagger them from low to high. Moving a chord must move the whole cluster [9] | Spread 4 to 18 ms low to high (J), a new value per chord. Stabs 0 to 8, ballads 15 to 45 (J). Then one offset for the whole chord |
| A piano melody is louder and about 30 ms *earlier* than the other voices. Much of this comes from the harder key stroke [4] | Top note velocity +10 to +18 (J) and 10 to 25 ms ahead of inner notes (J). This differs from the low-to-high roll, so choose one per chord |
| Listeners preferred timing drift that is correlated over a long time to white-noise jitter [5] | Replace independent random offsets with 1/f noise, one stream per player. SD 4 to 8 ms (J). Add at most 2 ms of white noise (J) |
| Programmed pianos are usually too loud in velocity. 0.7 to 0.9 as a multiplier helps [9] | Keys centre on 60 to 78, not 100 (J) |
| Drummers play both late and early snare strokes longer and louder than on-beat ones (abstract only) [8] | A laid-back snare also gets +4 to +8 velocity (J) |
| 30 classic hip-hop breaks: median 16th swing ratio 1.2:1 (abstract only) [7] | That is **54.5%**, not 60 to 66. At 85 BPM it delays even steps by 16 ms |
| R&B hats: main 8ths at 70 to 80% velocity, 16ths between at 30 to 50%, ghosts at 40 to 50% [20] | Two velocity tiers with a gap, then small variation |

**Two different "lazy" feels. Do not average them.**

| Preset | Kick | Snare | Hats | Keys, bass | Source |
| --- | --- | --- | --- | --- | --- |
| Laid-back | +10 to +20 | +10 to +30 | 0, swing 50 to 60 | +10 to +20 (J) | drums late by 10 to 30 ms [23] |
| Offset layers | 0, straight | -5 to -15 (J) | swing 58 to 60 | swung, +10 to +25 (J) | hats swung, snare slightly early, kick straight, all at once [11] |

Keep one thing still in each preset, or the listener has no reference. Each offset is a fixed habit that repeats in every bar, with small drift on top.

### 2.5 Melody
- Sung melodies in hits average 6.75 notes per 4/4 bar for 2015 to 2019 and 4.3 for 1955 to 1997, empty bars left out [3]. This counts **voices**. A beat that waits for a voice needs fewer: 2 to 5 in a verse (J).
- Recent melodies repeat rhythm cells more, and place notes more evenly in the bar with less weight on the downbeat [3]. Do not start every phrase on step 1. Spread the starts (J): step 1 40%, step 3 20%, step 4 10%, pickup on 13 to 16 30%.
- Change the **rhythm** of a motif first, keep its pitches. Change pitches later, for instance with a fill of two beats at the end of a phrase [51].
- **Motif operators (J)**, chance per repeat: same 35%, same rhythm with new last 1 or 2 notes 25%, same pitches with one onset moved 15%, sequence by a step to fit the chord 10%, first half only then rest 10%, octave up 5%.
- **Phrase forms (J)** over 8 bars of 2-bar units: `A A' A B` 40%, `A B A B'` 30%, `A A A' rest` 15%, `A A B A'` 15%. `A A B A'` also works with 1-bar units over 4 bars.
- A counter-melody plays while the main line rests and moves the other way (search summary of [59]). Code (J): only allow onsets in gaps of 3 steps or more, 1 to 3 notes, an octave above or below, 8 to 10 dB quieter.
- Strong notes are chord tones. Resolve a tension to the next step down within one beat (J).

### 2.6 Transitions
Choose **one or two** per boundary, seldom more (J).

| Device | Where | Source |
| --- | --- | --- |
| Mute everything for the last 2 beats so a pickup stands out | Before a hook | [43] |
| Mute drums or the whole track for the *first* beat or bar of the new section | Verse 2, bridge | [43] |
| Take away kick, bass or all lows for 1 to 4 bars | Before a chorus | [44] |
| Reverse cymbal at the end of 8 or 16 bars, crash on beat 1 | Any | [43] |
| 16th snare roll over 2 bars with rising decay | Electronic | [43] |
| Filter opening over 8 bars | Alternative R&B, house | [38] |
| Remove one kick in every 4 bars | Any slow style | [38] |

Event calendar (J): bar 4 small (one hat or kick changed), bar 8 medium (fill of 1 to 2 beats or a drum gap), bar 16 large (drop-out plus new part). Put the gap *before* the fill, not always at the last beat.

### 2.7 Mix for an instrumental
- **Before vocals:** -14 LUFS is a playback figure, not a target for a beat that waits for a vocal [47]. Use -18 to -16 LUFS integrated, true peak -6 dB, no limiter working (J).
- **Loud preview or lease copy:** -11 to -9 LUFS, true peak -1 dB (J). One vendor asks for -10 to -8 for beat battles (search summary). Export both versions, and never the loud one as the file to record on.
- **Vocal level, two claims that disagree:** vocal 4.5 LU below the *finished mix* (average of the top 25 songs of 2023, range 3 to 6) [46]; vocal 3 to 6 dB above the *music* in R&B [19]. By power sum the first means a vocal about 2.6 LU **below the beat**. Use the first for rap and pop, the second for R&B ballads (J).
- **Room for the voice:** voices fill about 200 Hz to 4 kHz, and 1 to 4 kHz matters most [24]. Dip the music bus (not drums or bass) by 2 to 3 dB, centre 2 kHz, Q 0.7, in verses and 1 to 2 dB in hooks (J). Better: write hooks above 1 kHz fundamental or below 250 Hz while the voice is active (J).
- **Kick and 808:** kick peak -3 dB, 808 peak -6 dB, or 808 about 2 to 3 LU under the kick in loudness [48]. Another guide puts the 808 3 to 4 dB below the drums [49]. Duck **only the lows** of the 808, under about 200 Hz [48], by 3 to 5 dB with 60 to 120 ms release (J).
- **Mono** under 100 Hz [24] to 120 Hz [38]. Gentle 808 cut at 250 Hz [50].
- **High-pass everything else:** 80 to 120 Hz in R&B [19], 250 Hz in trap [49], pads 200 Hz [38], arpeggio 200 to 400 Hz [39].
- **One shared room** on a send ties R&B parts together [19]. Use one room (0.6 to 1.0 s) and one long space; three or more reverbs blur (J).

**Starting balance (J).** Peak level relative to the kick for drums; short-term loudness relative to the whole beat for the rest. `HP` is the high-pass in Hz, `W` the stereo width from 0 to 100.

| Style | Snare | Hats | Bass or 808 | Keys or main | Pad | Lead or counter | HP main | W main / pad |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| Trap | -2 | -12 | -5 LU | -9 LU | -18 | -12 | 200 | 50 / 80 |
| Melodic rap | -3 | -14 | -6 | -7 | -16 | -12 | 160 | 60 / 80 |
| Drill | -2 | -12 | -4 | -11 | -18 | -14 | 200 | 50 / 80 |
| Hip-hop | -1 | -12 | -6 | -8 | -18 | -13 | 120 | 40 / 70 |
| Boom bap | 0 | -11 | -7 | -8 | none | -14 | 100 | 20 / - |
| Neo-soul | -2 | -13 | -6 | -6 | -18 | -12 | 90 | 50 / 70 |
| Alternative R&B | -5 | -16 | -6 | -8 | -10 | -14 | 120 | 60 / 95 |
| Contemporary R&B | -3 | -14 | -6 | -7 | -14 | -12 | 110 | 55 / 80 |
| Lo-fi | -3 | -15 | -8 | -5 | -18 | -12 | 100 | 25 / 50 |
| Indie | -2 | -12 | -7 | -6 | -15 | -11 | 100 | 80 / 80 |
| House | -5 | -10 | -6 | -9 | -14 | -11 | 180 | 60 / 90 |
| Synthwave | -1 | -13 | -6 | -10 (arp) | -10 | -8 | 250 | 60 / 95 |
| Cinematic | n/a | n/a | -9 | -6 | -9 | -7 | 60 | 80 / 95 |
| Pop | -2 | -12 | -6 | -8 | -13 | -9 | 130 | 60 / 85 |

Fader values in software tutorials apply only to their own presets, so they are not copied here.

## 3. Styles
Each block answers the seven questions in order. "Arr" gives bars. Unmarked values in this section are `(J)`.

### 3.1 Trap — 130 to 160, often 140
| | |
| --- | --- |
| Harmony | `i` alone; `i VI`; `i VI v i` [35]; `i VI VII v` [35]; `i iv v VI`; `i III VI` [33]; `i bII`. Natural minor, harmonic minor or Phrygian [34]. Triads and open fifths, 7ths rare. Often no chords at all: one or two melodies carry it [31]. One chord per bar or per 2 bars. RH only, C4 to C6, root left to the 808 [32] |
| Rhythm | If chords: held, struck on `1` only, or `1 11`. Second chord inverted for a smoother move [33]. Bar 2 `1 15`, bar 4 silent from step 9, bar 8 the arpeggio version or a reversed tail into step 1 |
| Melody | The hook **is** the harmony part. 3 to 6 notes per bar in 8ths with one held note. Range 5th to octave. Degrees 1 b3 5 b6, colour b2 or 7. Question and close answer [34]. 2-bar motif, `A A' A B`. Rest 35 to 50% |
| Instruments | Bell, dark piano, flute or pluck. An octave doubling or a detuned copy, and one pad very low. Out: bass guitar, strumming, two leads at once |
| Arr | I4-8, H8, V16, H8, V16, H8, O4-8. One tutorial: intro is one instrument, verse has drums, the bass is held back for the hook [55]. More usual: verse keeps the 808 and drops the melody octave. No 808 in the first 4 or last 2 bars of verse 2. Kick gap in bar 8 |
| Groove | **Straight**, no swing [31]. Snare step 9. Life comes from hat rolls and velocity, not delay. 808 and kick 0 ms, melody 0 to +8 |
| Mix | 808 mono, glide 50 to 100 ms [24]. Melody low-passed at 6 to 9 kHz in verses. Hall 1.8 to 2.5 s on melody only, drums dry |

### 3.2 Melodic rap — 130 to 165, or 75 to 95
| | |
| --- | --- |
| Harmony | `i v VI VII` (search summary of [32]); `VI VII i`; `i VI III VII`; `vi IV I V`; `i iv`. add9 and sus2 on guitar, maj7 on VI. One chord per bar. Guitar: bass string, then 2 to 3 upper strings, top note held over two chords. Piano: LH 0, 7; RH 15, 19, 26 |
| Rhythm | Fingerpicked 8ths: `1 3 5 7 9 11 13 15`, leave out 2 or 3 of them, always keep 1. Low string on `1 9`, upper strings off the beat. Bar 2 the last two become a pickup, bar 4 one strum then rest, bar 8 a slide or a hammer-on run |
| Melody | Vocal-like: 4 to 6 notes, range a 6th to a 9th, ends on 5 or b3, not on 1. `A A' A B`, and B goes higher. Counter bell in bars 2 and 4 only. Rest 35% |
| Instruments | Nylon, clean electric or piano as the one signature; soft pad, distant voice pad, octave bell in hooks. Short guitar phrases treated like samples [54]. Out: brass, busy bass |
| Arr | I4-8 guitar alone, H8, V12-16, H8, V12-16, B8 no drums, H8-16, O4 guitar alone. Verse: remove the counter and half of the kicks. Bar 1 of verse 2 without drums |
| Groove | Straight or 52. Guitar +5 to +15, strum 12 to 30 ms. 808 on the grid |
| Mix | Guitar high-pass 120 to 180, dip 2 to 3 kHz, double takes left and right at 40 to 60. Plate 1.5 s, dotted 8th delay low. Dip more here than in trap, because the guitar sits exactly where the voice sits |

### 3.3 Drill — 138 to 146
| | |
| --- | --- |
| Harmony | `i` pedal; `i VI`; `i bII`; `i iv`; `i VII VI`. A 2 to 4 note motif can replace a progression [26]. Natural minor or Phrygian. Strings or piano in octaves or open fifths, C4 to C6. One chord per 2 bars |
| Rhythm | Motif in 3+3+2, `1 4 7 9 12 15`, take 3 to 5 of these. Bar 2 leaves out the second half so that the late snare stands free. Bar 4: one note or octave changed. Bar 8: stop at step 9 and let the 808 slide answer |
| Melody | Root, b3, 5 and one tension; **a clear gap in every bar**; 4-bar motif; change one note, octave or ending in bar 4 or 8 [26]. 3 to 5 notes per bar, range a 5th to an octave. Rest 40 to 55% |
| Instruments | Piano, music box, strings, choir [26]. One support only [26]. The 808 slide is the second melody. Out: warm pads, guitar strums |
| Arr | I8, H8, V16, H8, V16, B8, H8, O8 [26]. The verse takes away one melodic layer and simplifies the bass or hats; verse 2 gets a new 808 ending; the break drops the bass [26] |
| Groove | Straight 16ths with a 3+3+2 hat. Snare **step 9 in bar 1, step 13 in bar 2** [26][27]. Hats `1 4 7 9 12 15`, second hit of each group softer (87), plus 16 at velocity 52 in bar 1 only [27]. Kicks `1 15 \| 1 4 7 15` [27]. Humanise by velocity, timing 0 to 4 ms |
| Mix | Not every 808 note gets a kick [26]. 2 to 4 slides per 8 bars, on the last 8th, by 5, 7 or 12 semitones, 60 to 120 ms. Melody low-passed, sometimes very low (750 Hz in [27]), with a 2 s dark hall |

### 3.4 Hip-hop (modern, soulful) — 78 to 100
| | |
| --- | --- |
| Harmony | `i III VI VII` [35]; `ii V I` [35]; `i iv`; `Imaj7 iii7`; `i7 bVImaj7 V7`; `IVmaj7 iii7 vi7`. 7ths and 9ths [23]. LH shell, RH 2 to 3 notes, E3 to G4. Two chords in 2 bars |
| Rhythm | Chopped-sample logic: play the chord, cut it, play it again from the middle. `1 7 11`, bar 2 `1 7 16>`. Cut note ends hard. Bar 4 leave steps 9 to 16 empty or repeat the first chop twice; bar 8 pitch the chop up 3 or 5 semitones only if the notes fit |
| Melody | 2 to 4 notes per bar, minor pentatonic plus 9. Range a 6th. Same 2-bar cell, new ending every 4th bar. Rest 50% |
| Instruments | Electric piano with slow tremolo or chorus [23], soul string or voice pad, bass guitar or warm 808. Out: supersaw, arpeggio |
| Arr | I4, V16, H8, V16, H8, B4-8, H8, O4. Verse may fall to kick, snare and one melodic part; the hook brings open hats, pad or counter-melody; the bridge is bass and one part [23] |
| Groove | Preset **Laid-back**. Hat swing 52 to 58, velocity 60 to 100% [23] |
| Mix | Saturate the bass for small speakers [23]. Room 0.5 to 0.8 s on drums, plate 1.2 s on keys |

### 3.5 Boom bap — 84 to 96
| | |
| --- | --- |
| Harmony | `i7 iv7`; `ii9 V13`; `i9` vamp; `i7 bVImaj7`; `iii7 bIII7 ii7 bII7`, a chromatic walk down. A 2, 4 or 8 bar "sample" [29]. Shells and rootless, C3 to C5, as if sampled: fixed voicing moved **in parallel** |
| Rhythm | 1 to 3 chops per bar: `1 4 11`; bar 2 `1 4 11 15`; bar 4 mute and let drums speak; bar 8 two chops, silence from 9. Never retrigger a chop at the same velocity |
| Melody | Horn, flute or vibes stab, 1 to 3 notes in bars 2 and 4, range a 6th. Blues scale, 9 and 11. Rest 65 to 75% |
| Instruments | The sample (piano, horns, vibes) and the bass. Bass: roots under changes, some attacks with the kick, a gap around the snare, one 5th, octave or chromatic approach at a transition [29]. Out: pads, risers, 808 slides |
| Arr | I4, V16, H8, V16, H8, B8, H8, O4-8 [29]. Small mute or other chop in bar 9 of the verse; verse 2 loses a layer and has another kick answer; the bridge is a drum break or has no bass [29] |
| Groove | Swing 54 to 58 [29], close to the 54.5 measured in breaks [7]. Not one swing for all channels: hats and ghosts move, the first kick stays [29]. Kicks `1 7 11` at 100 plus 3 at 85; snares 5, 13; 8th hats; second bar with one extra soft kick [30]. Snare 0 to +12 |
| Mix | Drums in front, sample behind [29]. Nearly mono. 12 bit colour on the drums or sample [30]. Room only, 0.3 to 0.6 s |

### 3.6 Neo-soul — 70 to 95
| | |
| --- | --- |
| Harmony | `im9 bVIImaj9 bVImaj9 V7alt` (7ths version in [19]); `iim9 V13 Imaj9 VI7alt`; `IVmaj9 iii7 vi9`; `im9 IV13` (Dorian); borrowed chords that share a note with the key, **that note on top** [17]. LH 0, 10 or root and 5th, RH 7, 9, 11 [19]. Cluster: move the 9 down an octave beside the b3 [18]. 2 chords per bar every second bar, otherwise 1 |
| Rhythm | `1 4 11`, bar 2 `3 7 16>`, bar 3 `1 4 11`, bar 4 `1 7 11 14`. In bar 4 or 8 add a passing chord a semitone above the target on step 15. Ghost re-strikes of 2 inner notes at velocity 30 to 45 |
| Melody | 3 to 5 notes per bar, range an octave, degrees 9, 5, b7, 11 over minor; slides and grace notes of 30 to 60 ms; phrase starts after beat 1. `A B A B'`. Rest 45% |
| Instruments | Electric piano and a melodic bass. Bass: more than roots, but downbeats locked to the kick [56]. Clean guitar answers in the gaps. Out: big claps, wide synths |
| Arr | I4 keys alone, V16, C8, V16, C8, B8 with a new vamp, C8-16, O8 vamp. Changes are small: rim to snare, guitar in, bass up an octave in bar 8 |
| Groove | Preset **Offset layers**, or Laid-back, never both. Hat swing 58 to 62. Keys +10 to +25, bass +5 to +15, spread 8 to 20 ms |
| Mix | Electric piano high-pass 80 to 100, tremolo or chorus, width 50. Short plate 1.0 to 1.4 s. Little bus compression |

### 3.7 Alternative R&B — 70 to 110, often 80 to 95 [38]
| | |
| --- | --- |
| Harmony | `im7 IV7 im7 bVIImaj7`; `i bVII bVI bVII`; `Imaj7 iii IV I`; `Isus2 IVadd9 bVII Isus2`; `iim7 V9sus4 Imaj7` [38]; `bVImaj7 i9` on two bars each. Dorian major IV is the signature [38]. Quartal and sus, wide gap between LH (C2 to G2, or none) and RH (G3 to E5). 1 chord per 2 bars |
| Rhythm | Pad held through, attack 0.8 to 1.5 s [38]. Keys only `1`, or `1 12`. Bar 2 empty. Bar 4 `11`, bar 8 the pad alone. Few stabs with a long tail beat dense chords [22] |
| Melody | 1 to 3 notes per bar with long notes, range a 5th. Degrees 9, 5, 7, maj7. `A rest A' rest`. Rest 60 to 75% |
| Instruments | Filtered pad and one of guitar, Rhodes or pitched voice. Sub or 808. Out: 16th hats, bright piano, claps in every bar |
| Arr | I4-8 one element, V16 few drums, P8 add **one** thing, C8-16 richer not louder, V16 one swap, B8-16 stripped and strange, C8-16, O8-16 dissolves [38] |
| Groove | Kick `1 9`, snare 5 and 13 at 60 to 75%, 8th hats [38]. Magazine example: swing 55 to 70 at 105 to 115 BPM [21]. Snare +10 to +20 |
| Mix | Pad high-pass 200, low-pass 3 to 6 kHz, hall 2 to 4 s; keys room 0.6 to 1.0 s; snare room 0.8 to 1.2 s [38]. Top of the music rolled off near 10 kHz |

### 3.8 Contemporary R&B — 60 to 90, or 130 to 150 in half-time [25]
| | |
| --- | --- |
| Harmony | `Imaj7 vi7 IVmaj7 V7`; `ii7 V7 Imaj7`; `Imaj9 IIsus4 iii7 vi7` [19]; `IVmaj9 iii7 vi9`, `vi9 V IVmaj9`; `i9 bVImaj9`: the major chord 4 semitones down shares nearly all notes [18]. Minor 9 is the basic colour [19]. LH 0, 7; RH 10, 14, 15 or 19. One chord per bar |
| Rhythm | `1 7`, bar 2 `1 7 15`, bar 3 `1 7`, bar 4 `1 6 11 16>`. Or gentle broken chords in 8ths, 5 to 7 notes of 8. Bar 8: run up the chord, rest |
| Melody | 3 to 5 notes per bar, range an octave, pentatonic with 9. Leave the top line to the singer, so the hook goes in bars 2, 4, 6, 8 only. Rest 50 to 60% |
| Instruments | Rhodes or soft piano, and a guitar or bell that answers. Strings in the last chorus. Out: distorted 808 |
| Arr | I4-8, V16, P8, C8-16, V16, P8, C16, B8, C16, O4-8. Form with a pre-chorus is nearer to pop than to hip-hop [19]. Intro of 8 to 16 in [19] is long for a beat |
| Groove | Swing 54 to 60. Snare or rim on 5 and 13, or 9 in half-time. Ghosts at 15 to 30% on e and a [19]. Snare +8 to +18. Chromatic bass note on step 16 before a change [20] |
| Mix | Warm: less top than pop [19]. 808 glide 50 to 150 ms [19]. Plate 1.5 to 2.0 s, one shared room |

### 3.9 Lo-fi — 70 to 90
| | |
| --- | --- |
| Harmony | `Imaj7 vi7 ii7 V7`; `IVmaj7 iii7 vi7 V7`; `Imaj7 IVmaj7`; `Imaj7 bVII7 IVmaj7 iv7` [36]; `IVmaj7 iii7 vi7`; `i7 VI V7`. Often without a final resolution [37]. Spread over about 2 octaves: root LH, 3, 7 and extension RH with gaps; stepwise bass through inversions; 1 chord per bar or slower [36] |
| Rhythm | `1`, second hit at `8` or `11`, softer. Bar 2 `3 11`. Bar 4 let the chord ring and add one grace note. Bar 8 stop the drums for 2 beats |
| Melody | 1 to 4 notes per bar, range a 6th to an octave, degrees 3, 5, 7, 9. Same phrase with one note missing in the repeat. Rest 55 to 65% |
| Instruments | Felt piano or electric piano, and a soft guitar or vibraphone. Simple round bass. Noise bed. Out: sub 808, risers, claps |
| Arr | I4, A16, B8, A16, break 4-8 without drums, A16, O8. No big hook. Every 8 bars **remove or swap** one thing. 1:45 to 2:30 in length |
| Groove | Preset **Laid-back**. Swing 55 to 60. Kick +5, snare +15 to +25, keys +15 to +30 |
| Mix | Music low-passed at 6 to 10 kHz, light saturation, 2 to 4 dB of glue [36]. Wow 0.3 to 0.8 Hz at 4 to 10 cents. Nearly mono lows, width 25 to 50. Integrated -16 to -14 |

### 3.10 Indie — 95 to 140
| | |
| --- | --- |
| Harmony | `I IV`, alternating plain and maj7 [53]; `I V vi IV`; `I iii IV iv`; `vi IV I V`; `I bVII IV`. Guitar with open strings. Hold one high note on the first string through all chords [52]. add4, add9, and a major triad with the 3rd in the bass [60]. 1 chord per bar |
| Rhythm | Strum (16ths, accent): `1 5 7 11 13 15`, or 8th down-strokes muted in the verse and open in the chorus. Bar 2 starts with a push on `15`. Bar 4 leave the last beat. Bar 8 tom fill with guitars ringing |
| Melody | Guitar riff, 4 to 6 notes per bar, range a 6th. Major pentatonic, 3 and 6, repeated notes. Riff plays in intro and between vocals only. Rest 40% overall, 100% under the verse |
| Instruments | Two different guitars, left and right: one strums, one picks. Bass in 8ths on roots. Synth pad in the chorus [53]. Out: 808, hat rolls |
| Arr | I4-8, V16, C8, V16 (add tambourine, as in [53]), C8, B8 with half-time drums, C16, O4. Quiet verse, loud chorus. Ride instead of hats in the chorus |
| Groove | 50 to 53. Strum 10 to 25 ms, down from low, up from high. Live drums with drift of 6 to 10 ms. Bass -3 to +5. Chorus 1 to 2 BPM faster if a tempo map exists |
| Mix | Guitars 70 to 90 left and right, high-pass 100. Drum room 0.6 to 1.0 s, spring or plate on guitar. The voice space is the middle, so keep guitars out of the centre |

### 3.11 House and electronic — 118 to 128
| | |
| --- | --- |
| Harmony | `i7 v7`; `i9 iv9`; `i VII` 1 bar each (F minor to E flat in [41]); `im7 bIIImaj7`; any minor 7 or 9 shape moved in parallel; a bass pedal under changing chords [13]. No root in the keys; 9 on top or in the middle [12]. C4 to C6. 1 chord per 1 or 2 bars |
| Rhythm | Leave out steps 1 and 13, prefer off 16ths [12]: `3 6 11 14`. Bar 2: move the last hit to `16>`. Piano house: see 2.3. Change chord **on step 16** before the barline [13]. Bar 4 another rhythm with the same start; bar 8 hit `1 2` for contrast [12]. A short 1/8 delay is part of the rhythm [13] |
| Melody | 1 to 2 bar riff, 3 to 5 notes, 5th range. Little change in notes; the filter and delay move. A higher octave line enters in the last 2 bars of an 8-bar unit and continues in the next [12]. Rest 50% |
| Instruments | Stab or piano, and bass. Shaker, open hat. Out: long ringing chords at full width over the kick |
| Arr | For the club: I16, build 16, break 8-16, drop 32, break 16, drop 32, O16. As a song: I8, V16, build 8, drop 16, V16, build 8, drop 16, O8. Club intro is about 16 bars [45]. One element in or out every 8. Kick out for 1 beat at bar 8 and for the whole break |
| Groove | Kick 0 and straight. Hats and shaker 52 to 58, tops moved separately. Clap 0 to -5. Chords 0 to +8 |
| Mix | Duck all music from the kick [41]: 3 to 6 dB, attack 1 ms, release 120 to 200 ms. Pad low-pass 400 Hz in [41]. Chords high-pass 150 to 250. Plate 1.2 s on clap, hall 2 to 3 s in breaks |

### 3.12 Synthwave — 80 to 118 for most, up to 140 for dark
| | |
| --- | --- |
| Harmony | `i VI III VII`; `i VI VII VI`; `i iv VI V`; `i VII VI`; dark: `i bII` [39]. Triads, sus2, sus4, add9, not jazz 7ths. Invert the second and fourth chord [58]. Pad C4 to E5, bass pedal allowed [58]. 1 chord per bar or per 2 bars |
| Rhythm | Pad held. Bass 8ths or 16ths, octave jumps. Arpeggio in 16ths through root, 3rd, 5th, octave [39], but leave out 2 of 16 steps and change direction in bar 4. Stabs only at section starts [39]. Bar 2 same as bar 1. Bar 8: toms, filter opening, pad still held |
| Melody | Long lead notes, 2 to 4 per bar, range an octave, degrees 5, b3, b7, 9. Portamento 40 to 90 ms, vibrato after 300 ms. 4-bar phrase `A A' A B`. Rest 35%. Arpeggio goes down when the lead enters |
| Instruments | Arpeggio and lead. Juno-like pad. Out: piano, ghost notes, vinyl noise |
| Arr | I4 arpeggio alone, I8 with kick then bass, V16, P8, C16, break 8-16 without drums, build 8, C16-32 [39] |
| Groove | Tight: 50 to 52. Kick on every beat, snare 5 and 13, 16th hats at 74 **left out on the snare** [40]. Three descending toms at the end of 8 bars [39]. Drift 2 to 4 ms |
| Mix | Snare: reverb 2 to 3 s closed after 150 to 250 ms, pre-delay 20 to 30 ms [39]. Duck pad and bass 3 to 5 dB. Detune 10 to 15 cents [39]. Pads 90 wide, bass mono |

### 3.13 Cinematic — 60 to 90 tension, 80 to 110 drama, 100 to 140 action [42]
| | |
| --- | --- |
| Harmony | `i VI III VII`; `i VI iv V`; `i III VII IV`; mediant shifts between minor triads 3 or 4 semitones apart (`i biii`, `i bvi`); `i` pedal with changing upper chord. Plain triads in wide spacing: bass octave C1 to C2, 5th or 10th in cellos, close triad from G3, melody over C5. 1 chord per 2 bars, 1 per bar near the peak |
| Rhythm | Ostinato in 8ths or 16ths on 2 to 4 notes, accents 3+3+2 or 3+3+3+3+2+2. Keep the figure, change **one** note for each chord. Bar 2 same. Bar 4: move one accent. Bar 8: add an upper note or a run into the next chord, never a half-bar rest. Percussion feels half as fast as the pulse [42] |
| Melody | 1 to 2 notes per bar, mostly steps with one leap of a 5th, 6th or octave. Range grows: a 5th, then an octave, then a 10th. 8-bar sentence. Rest 30% early, 10% at the peak |
| Instruments | Cello or string ostinato and piano, or horn. Violins over cellos with a viola pad between [42]. Low drums, choir late. Out: drum kit, hats, sidechain pumping |
| Arr | A8 one colour, A16 ostinato, B16 basses and low drums, gap of 1 bar, C16 full, O8 one colour. Add one register every 8 bars: middle, low, high, then doubled octaves. Silence of 1 to 2 beats before the peak |
| Groove | No swing. Strings 10 to 25 ms of spread between players, slow patches started 40 to 80 ms early. Tempo may rise by 2 to 6% into the peak |
| Mix | Dynamic range 20 to 30 dB and -23 to -18 LUFS are correct here [42]. Orchestra hall 2.5 to 4 s, electronics room 0.5 to 1.5 s [42]. Use velocity **and** expression for build-ups, not only more parts |

### 3.14 Pop — 90 to 128
| | |
| --- | --- |
| Harmony | `vi IV I V`, `I V vi IV`, `IV I V vi` and other rotations. This family is the most shared loop in hits since 2002 [1]. `I vi ii V`; `IV V iii vi`; pre-chorus `ii IV` or a pedal on V without `I`. Triads with add9 or sus2, top line by step. 1 chord per bar, 2 per bar possible in the pre-chorus |
| Rhythm | Verse: `1` or muted 8ths. Chorus: `1 4 7 11 13`, with push `15` or `16>` in every second bar. Same notes, new rhythm is enough for a chorus. Bar 4 open, bar 8 stop on step 13 |
| Melody | Instrumental hook in intro and after the chorus: 5 to 8 notes per bar in short values, range a 5th to an octave, degrees 1, 2, 3, 5, 6. `A A' A B`. Under the verse, none. Rest 30% in the hook |
| Instruments | One signature (pluck, guitar or piano), doubled an octave up in the chorus. Pad in the chorus. Out: two full-range chord parts |
| Arr | I4, V16 (8+8), P8, C8-16, post 4-8, V8-16, P8, C16, B8, C16. Verse halves differ: add a layer at bar 9. Drums out for 1 to 2 beats before the chorus. Last chorus hats in 16ths [2] |
| Groove | 50 to 54. Claps -3 to +5, bass 0, keys 0 to +8. Drift 3 to 5 ms |
| Mix | Verse 2 to 3 LU quieter and narrower (60%) than the chorus (100%). Sidechain of pads 2 to 4 dB. Plate 1.2 to 1.8 s, dotted 8th delay. Dip 2 to 4 kHz in chords |

## 4. What to change first in a rule-based generator (J)
1. Remove the root and fixed block position from the keys; add the voicing cost function and the top-note rule.
2. Give every role its own timing habit, slow correlated drift and chord spread. Swing 54 to 56 as the default for swung styles, 50 for trap, drill, cinematic.
3. Generate a 2-bar comping cell, then derive bars 2, 4 and 8 by the named operators. Ban an identical bar 4 and bar 1.
4. Cap parts at 5 and let the melody rest. The space belongs to the singer.
5. Make 4 to 6 drum patterns from one parent by layer, sound, then rhythm. Keep 75% of sections steady.
6. Export a "record on this" file and a loud preview as two different masters.

**Automatic checks (J):** share of chord onsets on step 1 below 60% in swung styles; no two adjacent chords with all voices moving the same way, except in boom bap and house; rest share inside the style range; no more than 5 roles; bars 4 and 8 differ from bars 1 and 5; offsets of one layer have lag-1 correlation above 0.3.

## 5. Sources
Trust: **A** corpus study or experiment, **B** magazine or named practitioner, **C** company or search-oriented blog, often without evidence. "Summary" means that only an abstract or a search summary was seen.

| No. | Trust | Source |
| --- | --- | --- |
| 1 | A | Chander and Quinn, chord loops, 2023: https://easychair.org/publications/preprint/vRwsT |
| 2 | A | Geary, drum patterns in 100 hits, 2024: https://www.mtosmt.org/issues/mto.24.30.2/mto.24.30.2.geary.html |
| 3 | A | Melodic rhythm in two corpora, 2022: https://par.nsf.gov/servlets/purl/10356498 |
| 4 | A | Goebl, melody lead, 2001: https://iwk.mdw.ac.at/goebl/papers/Goebl_JASA2001_melodyLead.pdf |
| 5 | A | Hennig and others, rhythm fluctuations, 2011: https://pmc.ncbi.nlm.nih.gov/articles/PMC3202537/ |
| 6 | A | Matthews and others, groove and harmony, 2019: https://pmc.ncbi.nlm.nih.gov/articles/PMC6328141/ |
| 7 | A, summary | Swing in classic breaks, 2017: https://www.sciencegate.app/document/10.1525/mp.2017.34.3.291 |
| 8 | A, summary | Câmara and others, drummers' timing: https://duo.uio.no/handle/10852/79965?show=full |
| 9, 10 | B | Sound On Sound: https://www.soundonsound.com/techniques/better-midi-pianos and https://www.soundonsound.com/techniques/arranging-pop |
| 11 | B | The Pudding, on swing and shifted parts: https://pudding.cool/2023/06/groove/ |
| 12, 13 | B | Attack: https://www.attackmagazine.com/technique/passing-notes/levelling-up-your-chord-stabs/ and https://www.attackmagazine.com/technique/passing-notes/kerri-chandler-chords-part2/ |
| 14 | B | MusicRadar, Chicago house chords: https://www.musicradar.com/how-to/make-chicago-house-chords |
| 15 | B | Jeff Lorber on comping: https://lorber.com/wp-content/uploads/2024/07/Jeff_Lorber_on_Funk_Comping.pdf |
| 16 | C, summary | Anticipation: https://ledutu.com/en/learn/jazz/syncopation-and-anticipation/ |
| 17 | B | Neo-soul chords: https://pianowithjonny.com/piano-lessons/4-steps-to-play-neo-soul-chords-on-piano/ |
| 18 | C | R&B chords: https://blog.native-instruments.com/rhythm-and-blues-chord-progressions/ |
| 19 | C | R&B guide: https://musicproductionwiki.com/articles/how-to-make-rnb-music |
| 20 | C | R&B in FL Studio: https://www.audeobox.com/learn/fl-studio/how-to-make-rnb-beats-in-fl-studio/ |
| 21 | B | Attack, dark R&B: https://www.attackmagazine.com/technique/beat-dissected/dark-rb/ |
| 22 to 25 | C | Output: https://output.com/blog/drake-type-beat , https://output.com/blog/j-cole-type-beat , https://output.com/blog/future-type-beat , https://output.com/blog/rnb-type-beat |
| 26 | C | Drill: https://beatstorapon.com/blog/how-to-make-a-drill-beat-bpm-808s-drums/ |
| 27 | C | Drill: https://blog.native-instruments.com/drill |
| 28 | B | Attack, UK drill: https://www.attackmagazine.com/technique/beat-dissected/uk-drill/ |
| 29, 30 | C | Boom bap: https://beatstorapon.com/blog/how-to-make-a-boom-bap-beat/ and https://blog.native-instruments.com/what-is-boom-bap |
| 31 | C | Trap: https://www.native-instruments.com/blogs/blog/how-to-make-a-trap-beat |
| 32 to 34 | C | Trap harmony and melody: https://emastered.com/blog/trap-chord-progressions , https://unison.audio/trap-chord-progressions/ (wrong numerals), https://www.productionmusiclive.com/blogs/news/trap-beat-guide-melodies-3-essential-scales-for-making-melodies |
| 35 | C | Hip-hop chords: https://blog.native-instruments.com/hip-hop-chord-progressions/ |
| 36, 37 | C | Lo-fi chords: https://orphiq.com/resources/lofi-chord-progressions and https://www.native-instruments.com/blogs/blog/lo-fi-chord-progressions |
| 38, 39 | C | Alternative R&B and synthwave: https://beatkey.pages.dev/how-to-make-alternative-rb-music and https://beatkey.pages.dev/how-to-make-synthwave-music |
| 40, 41 | C | Synthwave and deep house: https://www.native-instruments.com/blogs/blog/synthwave and https://www.native-instruments.com/blogs/blog/how-to-make-a-deep-house-track |
| 42 | C | Cinematic: https://musicproductionwiki.com/articles/how-to-make-cinematic-music |
| 43 | B | Transitions: https://www.musicradar.com/tuition/tech/10-steps-to-more-effective-transitions-605656 |
| 44 | B | Chorus impact: https://blog.liveschool.net/?p=5033 |
| 45 | B | Structures: https://www.musicradar.com/how-to/3-successful-pop-and-edm-track-arrangement-structures-explained |
| 46 | B | Vocal loudness, 25 songs: https://www.masteringthemix.com/blogs/learn/the-perfect-vocal-loudness-with-data |
| 47 | C | Beat level before vocals: https://bchillmix.com/blogs/news/how-to-decide-whether-your-beat-is-too-loud-before-mixing-vocals |
| 48 to 50 | C | 808 and trap mix: https://mixelite.com/?p=25212 , https://blog.landr.com/mixing-trap , https://www.masteringthemix.com/blogs/learn/how-to-mix-808s-that-bang |
| 51 | C | Developing a motif: https://splice.com/blog/how-to-develop-a-melody/ |
| 52, 60 | B | Indie guitar chords: https://www.musicradar.com/how-to/learn-6-great-guitar-chords-for-indie-rock and https://www.musicradar.com/how-to/phoebe-bridgers-guitar-chords |
| 53 | B | Analysis of a modern indie-pop song: https://audioculture.co.nz/articles/counting-the-beat-glitter-by-benee |
| 54 | C | Guitar in hip-hop: https://www.uaudio.com/blogs/ua/how-to-use-guitar-in-hip-hop-production |
| 55 | C | Trap structure: https://serato.com/studio/tutorials/how-to-make-a-trap-beat |
| 56 | C | Neo-soul beat: https://www.reasonstudios.com/news/post/how-to-create-a-neo-soul-beat-in-reason-10 |
| 58 | C | Synthwave chords: https://emastered.com/blog/synthwave-chord-progressions |
| 59 | C, summary | Counter-melodies: https://medium.com/@NickEss/a-beginners-guide-to-counter-melodies-ebc5ae8b10cd |
