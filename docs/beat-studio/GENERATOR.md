# How the beat generator writes a song

Version 6.1. The generator is a set of rules with a random seed. It runs in the browser, calls no service and is not a trained model. The same settings and the same seed give the same song. What the rules are based on is in [RESEARCH-PRODUCTION.md](RESEARCH-PRODUCTION.md). What was measured is in [RESULTS.md](RESULTS.md).

## Path of a song

| Step | File in `src/music/generate` | What it decides |
| --- | --- | --- |
| Words to settings | `request.ts` | Style, mood, tempo, key, length, instruments, and wishes for single sections |
| Style and kind | `styles.ts`, `palettes.ts` | A style holds its tempo, chord loops, drum grammar and way of writing tunes. A kind is a band: instruments that belong together and how they accompany |
| Form | `form.ts` | Sections and their lengths, and one chord loop for each kind of section |
| Places | `place.ts` | How strong each section is, who plays in it, and when a part comes in or rests |
| Chords | `harmony.ts`, `comp.ts` | Reads a loop such as `i VI III VII`, chooses voicings that move by small steps, and plays them as the instrument would |
| Tunes | `motif.ts`, `melody.ts` | One idea of two bars for the song, and everything that is made from it |
| Bass, pad, arpeggio, texture, transitions | `keys.ts` and neighbours | Lines that follow the chords and the kick |
| Drums | `drums.ts` | Unchanged for the 14 older styles. The six new styles have grooves of their own |
| Players | `players.ts` | Which way of playing each instrument gets from the performance layer |
| Mix | `sound.ts` | Sounds, levels, tone, sends, sidechain and automation |
| Song | `song.ts` | Puts it together, and writes one part, one section or the chords anew |

## Tunes

A song has one idea. `ideaOf` writes 26 candidates from a bank of rhythms for its kind of tune and keeps the one that `judge` rates best. It looks at the share of rests, repeated cells, a clear highest note, leaps that are recovered and notes that agree with the chord.

The idea is then developed: said, said again on the next chord, shortened, turned at its end, slowed down, mirrored, or closed. Hooks state it in full. Verses leave room for the voice and answer in the gaps. A counter melody plays where the lead rests.

## Hands

`handOf` finds out what kind of player an instrument needs, and `chordsOf` writes for that hand:

- **Keys.** Two hands. The left keeps out of the way when a bass plays. Roots are left out where the bass has them.
- **Guitar and ukulele.** Each note has a string. Shapes fit one hand within four frets, and are strummed or picked in patterns.
- **Bowed and blown.** Held lines that move by step.
- **Struck.** Few notes, which ring.
- **Synths.** Figures with rests, and no imitation of a guitarist.

Timing and loudness of single notes come from the performance layer in `src/audio/performance`. It never changes the written notes. Styles for machines keep their drums on the grid.

## Sounds

Recorded instruments are chosen first wherever the library has one. `rec-` in front of a name tells a recorded flute from the synthesised preset with the same name. Only instruments that need no credit are chosen without being asked for.

The table `LIFT` in `sound.ts` holds how many decibels each sound needs to reach its place. The numbers were measured with each sound alone in its role:

```bash
LEVELS_OUT=levels.json npx playwright test -c playwright.beats.config.ts levels
```

## Writing something anew

| Call | Changes | Leaves |
| --- | --- | --- |
| `regeneratePart` | One part, in the whole song | Everything else |
| `regenerateSection` | The chosen parts in one section | The other sections |
| `regenerateChords` | The chords, and the parts that follow them | Drums, sounds, mixer, automation |

`editedOnChords` names the parts that were changed by hand, so that the panel can ask first.

## Older songs

A song keeps the recipe it was made with. Recipes of version 1 open as before, and settings that they lack get the middle value. Notes, sounds and mix of a song that exists are never rewritten on opening. A new take of a part in an old song is written by the new rules.

## Rendering and measuring beats

```bash
BEATS_OUT=/some/folder npx playwright test -c playwright.beats.config.ts render
node scripts/beat-metrics.mjs --json metrics.json /some/folder/*.wav
```

`tests/beats/briefs.ts` has 32 briefs with fixed settings and seeds. `BEATS_ONLY` renders some of them, and `BEATS_STEMS=1` adds each track alone.
