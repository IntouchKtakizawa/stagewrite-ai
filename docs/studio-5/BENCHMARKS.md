# Benchmarks

Written by `tests/bench/bench.mjs`. Run it again with `npx vite build && node tests/bench/bench.mjs`.

- When: 2026-12-31 23:44 UTC, in 43 s
- Where: Apple M1 Pro, 8 cores, 16 GB, Chrome 159.0.8154.113, headless
- Other work on the computer: load average 4.1 before and 4.0 after. Above 8 the numbers are worse than those of an idle computer.

## Working out the sound

1.5 seconds of a song at 48 kHz, with an equaliser and a compressor on every track. Best of two, with the sounds loaded before. "Times real time" is how much faster than playback it is: below 1 a song could not be played. Playback works in small steps against a deadline, so it needs a good deal more than 1.

| Tracks | What is on them | Time, ms | Times real time |
| ---: | ---: | ---: | ---: |
| 10 | One recording each | 337 | 4.4 |
| 50 | One recording each | 1546 | 1.0 |
| 100 | One recording each | 3227 | 0.5 |
| 10 | Piano, four notes at a time | 476 | 3.2 |
| 50 | Piano, four notes at a time | 2411 | 0.6 |
| 100 | Piano, four notes at a time | 4511 | 0.3 |

## The interface

The built app at 1440 by 900 with the mixer open, 16 regions and two effects on every track. Frames are timed for two seconds while the song plays. A song holds at most 64 tracks, so the last row is not 100. The memory is that of the program itself. Decoded sound comes on top of it: 22 MB for a minute in stereo.

| Tracks | Regions in the song | Regions drawn | Open the song, ms | Frame, middle, ms | Frame, slowest 5%, ms | JavaScript memory, MB |
| ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 10 | 160 | 160 | 152 | 16.7 | 16.8 | 12 |
| 50 | 800 | 336 | 254 | 16.7 | 16.7 | 17 |
| 64 | 1024 | 336 | 277 | 16.7 | 16.8 | 18 |
