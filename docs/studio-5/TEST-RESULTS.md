# Test results

The last full runs, on 1 January 2027, on a MacBook with an M1 Pro, in Chrome 159 without a window.

| Suite | Result | What it covers |
| --- | --- | --- |
| Types (`npx tsc -b`) | Clean | Strict mode |
| Unit tests (`npx vitest run`) | 2493 passed, 1 left out | Songs, music, mixing, file formats, effects as pure calculation. The one left out asks whether the bit crusher clicks when a knob moves, which it does by nature |
| Browser tests (`npx playwright test`) | 622 of 623 passed, then 12 of 12 in the file of the failing one | The built app: clicks, keys, touch, files |
| Sound tests (`npx playwright test -c playwright.audio.config.ts`) | 150 passed | Exported and played sound, measured: level, pitch, time, noise, loudness, sameness of playback and export |
| Lint (`npx oxlint`) | No errors | Warnings remain |
| `npm audit` of what is shipped | 0 known weaknesses | |

The one failing browser test looked for a menu entry by its old name. The app was right. The full browser suite was not
run again after the test was corrected, since nothing in the app had changed.

## The nine workflows

All are automated in [`tests/e2e/studio5.spec.ts`](../../tests/e2e/studio5.spec.ts), from the first click to a file that is
then measured.

| | Workflow | Result |
| --- | --- | --- |
| A | Empty project, record a voice, edit, effects, export | Passed |
| B | Import an instrumental, record over it, mix, export | Passed |
| C | MIDI track, part played on a keyboard, corrected, exported as MIDI | Passed |
| D | Generated chords, every track deleted, a song by hand | Passed |
| E | Samples to a kit, a beat, stems | Passed |
| F | Three takes, the best parts, tuning, mastering | Passed |
| G | The source of a sidechain is deleted, playback goes on, undo | Passed |
| H | A song of version 4 opens, is saved, opens again | Passed |
| I | One song at all three levels | Passed |

Microphone and MIDI keyboard are simulated in all of them. The voices are generated sound.

## Known problems from before

| Problem | State |
| --- | --- |
| Cloudflare previews of branches fail | A likely cause is corrected (`previews` in `wrangler.jsonc`). Only a pushed branch can prove it |
| The browser closed during long test runs | Did not happen again in the last runs. The cause is not proven |
| Songs of a newer version in an older one | A copy for version 4 can be saved, and version 4 refuses the rest instead of losing parts. See [MIGRATION.md](MIGRATION.md) |
| Mixed metres in the printed score | Done, and in the click, the band and the files |
| Real microphone, Safari, Firefox, slow computer, listening | Still open. See [MANUAL-TESTS.md](MANUAL-TESTS.md). A slow computer was only imitated by slowing Chrome down six times |

## Speed

See [BENCHMARKS.md](BENCHMARKS.md). On this computer 50 tracks of recordings with an equaliser and a compressor on each are
about the limit for playback without freezing. Fifty such piano tracks are over it.
