# Benchmarks

Written by `tests/bench/bench.mjs`. Run it again with `npx vite build && node tests/bench/bench.mjs`.

- When: 2026-12-31 19:01 UTC, in 51 s
- Where: Apple M1 Pro, 8 cores, 16 GB, Chrome 159.0.8154.113, headless
- Other work on the computer: load average 18.2 before and 16.3 after. Above 8 the numbers are worse than those of an idle computer.

## Working out the sound

1.5 seconds of a song at 48 kHz, with an equaliser and a compressor on every track. Best of two, with the sounds loaded before. "Times real time" is how much faster than playback it is: below 1 a song could not be played. Playback works in small steps against a deadline, so it needs a good deal more than 1.

| Tracks | What is on them | Time, ms | Times real time |
| ---: | ---: | ---: | ---: |
| 10 | One recording each | 484 | 3.1 |
| 50 | One recording each | 1971 | 0.8 |
| 100 | One recording each | 3741 | 0.4 |
| 10 | Piano, four notes at a time | 536 | 2.8 |
| 50 | Piano, four notes at a time | 3123 | 0.5 |
| 100 | Piano, four notes at a time | 5623 | 0.3 |

## The interface

The built app at 1440 by 900 with the mixer open, 16 regions and two effects on every track. Frames are timed for two seconds while the song plays. A song holds at most 64 tracks, so the last row is not 100. The memory is that of the program itself. Decoded sound comes on top of it: 22 MB for a minute in stereo.

| Tracks | Regions in the song | Regions drawn | Open the song, ms | Frame, middle, ms | Frame, slowest 5%, ms | JavaScript memory, MB |
| ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 10 | 160 | 160 | 143 | 16.7 | 16.7 | 11 |
| 50 | 800 | 336 | 283 | 16.7 | 16.8 | 15 |
| 64 | 1024 | 336 | 303 | 16.7 | 16.8 | 16 |
