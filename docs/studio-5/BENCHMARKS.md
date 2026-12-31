# Benchmarks

Written by `tests/bench/bench.mjs`. Run it again with `npx vite build && node tests/bench/bench.mjs`.

- When: 2026-12-31 18:51 UTC, in 48 s
- Where: Apple M1 Pro, 8 cores, 16 GB, Chrome 159.0.8154.113, headless
- Other work on the computer: load average 25.3 before and 18.5 after. Above 8 the numbers are worse than those of an idle computer.

## Working out the sound

1.5 seconds of a song at 48 kHz, with an equaliser and a compressor on every track. Best of two, with the sounds loaded before. "Times real time" is how much faster than playback it is: below 1 a song could not be played. Playback works in small steps against a deadline, so it needs a good deal more than 1.

| Tracks | What is on them | Time, ms | Times real time |
| ---: | ---: | ---: | ---: |
| 10 | One recording each | 338 | 4.4 |
| 50 | One recording each | 1737 | 0.9 |
| 100 | One recording each | 3705 | 0.4 |
| 10 | Piano, four notes at a time | 508 | 3.0 |
| 50 | Piano, four notes at a time | 2893 | 0.5 |
| 100 | Piano, four notes at a time | 5327 | 0.3 |

## The interface

The built app at 1440 by 900 with the mixer open, 16 regions and two effects on every track. Frames are timed for two seconds while the song plays. A song holds at most 64 tracks, so the last row is not 100.

| Tracks | Regions in the song | Regions drawn | Open the song, ms | Frame, middle, ms | Frame, slowest 5%, ms | Memory of the page, MB |
| ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 10 | 160 | 160 | 145 | 16.7 | 16.7 | 11 |
| 50 | 800 | 336 | 231 | 16.7 | 16.7 | 15 |
| 64 | 1024 | 336 | 242 | 16.7 | 16.7 | 16 |
