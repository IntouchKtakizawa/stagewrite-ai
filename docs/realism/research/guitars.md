No audio or archives were downloaded and no repo was changed. Main gap: I found no clearly licensed flat-top steel guitar with both velocity layers and round robins (RR).

Licence wording below is titles and paraphrase, plus one direct quote (Iowa). Open each link before shipping.

## Ranking
"Per-string" means the same pitch recorded on different strings. CC0 needs no attribution. Sizes are source audio.

| Instrument | Pick | Licence | Vel / RR | Spacing | Per-string | Total |
|---|---|---|---|---|---|---|
| Steel | 1. **Shinyguitar**, mic signal (**archtop**, D. Smolken) | CC0 | 4 / 4 | 2-3 st | No (dead notes yes) | 459 MB WAV, mic + pickup |
| | 2. Discord GM Martin HD28 (real flat-top, Jeff Learman) | CC0, in .sfz header | 1 / 1 | 3-4 st | No | 15 WAV, 3 MB |
| Nylon | 1. **Iowa**, Raimundo 118, anechoic | Unrestricted | 3 / 1 | chromatic | **Yes** | 828 MB mono AIFF |
| | 2. Freesound quartertone 11573 (Yamaha classical, fret noises) | CC BY 4.0, credit | 5 / 1 | 1-3 st | Slight | login needed |
| | 3. FreePats Spanish guitar | CC0 | 1 / 1 | 1-3 st | No | 5 MB FLAC |
| Clean electric | 1. **Black And Green Guitars**, black Hofner | CC0 | 3 / 2-4 | chromatic | No | 578 MB WAV |
| | 2. EGFxSet Clean (Stratocaster) | CC BY 4.0, credit | 1 / 1 | every fret | **Yes** | 431 MB zip |
| Jazz | 1. **Shinyguitar**, pickup signal | CC0 | 4 / 4 | 2-3 st | No | as above |
| | 2. Emilyguitar (flatwounds, direct) | CC0 | 4 / 3 | 2-3 st | No | 125 MB WAV |
| Finger bass | 1. **Black And Blue Basses**, darkblack | CC0 | 4 / 4 | chromatic | No | 1.12 GB WAV, both basses |
| | 2. Swagbass | CC0 | 3 / 4 | not checked | No | 174 MB |
| Pick bass | 1. **Same repo**, babyblue | CC0 | 2 / 4-8 | chromatic | No | as above |
| | 2. Pastabass (`linguine` picked, `tagliatelle` picked + muted) | CC0 | 3 / 3-4 | not checked | No | 487 MB |
| Upright pizz | 1. **Meatbass** | CC0 | 4 / 4 | 2-3 st | No | 294 MB WAV |
| | 2. Iowa double bass 2012, anechoic | Unrestricted | 3 / 1 | chromatic | **Yes** | 157 MB mono pizz |
| Ukulele | 1. **FreePats ukulele1** (tenor, Mateusz Dąbrowski; chuck + body tap) | CC0 | 1 / 1 | 1-3 st | No | 2.5 MB |
| | 2. Freesound iainmccurdy 38906 | CC BY 4.0, credit | 1 / 1 | chromatic | No | login needed |

FreePats FSBS clean and jazz (CC0, 2 vel, up to 4 RR) carry a string label, but no pitch repeats across strings.

**Mutes and noises**
- **Dead notes:** Shinyguitar `mute_string1-6` (string-specific, 5 RR); Emilyguitar `muted1-5`; Swagbass and Fashionbass per-string mutes.
- **Short notes:** Black And Green `staccato` (4 RR). This is not palm mute.
- **Real palm mutes:** AG-PT-set (steel acoustic, 6.7 GB) and Guitar-TECHS `P1_techniques.zip` (electric DI, 326 MB). Both are CC BY 4.0, zip-only and need slicing.
- **Slides:** Growlybass pick scrapes (4 RR) only; no clean slide set found.

## Files to take
GitHub raw pattern: `https://raw.githubusercontent.com/sfzinstruments/karoryfer.<repo>/<sha>/<path>`. One file per Karoryfer subset returned HTTP 200 to a HEAD request. Sizes are WAV.

**shinyguitar** `57243cca85277dbcc120ce17c6178032f93c80f3`
- `Samples/acoustic/{note}_vl{1,3,4}_rr{1,2}_1.wav`: 102 files, 83.5 MB
- `Samples/acoustic/{mute_*,perc_*,*_release_rr[1-3]_1}.wav`: 117 files, 5.7 MB
- Jazz: `Samples/electric/{note}_vl{1,3,4}_rr{1,2}_2.wav`: 83.5 MB
- Notes: db2 e2 gb2 a2 c3 eb3 … c6. Trim tails to about 4 s, or drop to 2 layers, to fit.

**black-and-green-guitars** `b3b3249d37dc977a1a297bd2dc053e6d9b6b805c`, notes e, g, bb, db
- `Samples/black/ord/twang_{note}_{p,mf,f}_rr{1,2}.wav`: 96 files, 36.8 MB
- `Samples/black/stac/staccato_{note}_rr{1-4}.wav`: 6.9 MB
- `Samples/black/rel/release_{note}_rr{1,2}.wav`: 2.8 MB

**black-and-blue-basses** `6e7d674cdb41be7a54dbccb15472401ad01099b9`, same four notes
- `Samples/darkblack/reg/darkblack_{note}_{p,mf,f}_rr{1,2}.wav`: 55.6 MB
- `Samples/darkblack/{ghost,rel,stac}/darkblack_{note}_{ghost_f,rel,stac}_rr{1,2}.wav`: 15 MB
- `Samples/babyblue/reg/babyblue_{note}_{f,ff}_rr{1-4}.wav`: 68.8 MB; use rr1-2 to halve

**meatbass** `ac9e859564bda286ab5ec672d00ff1aa2fef2895`
- `Samples/pizz/{note}_vl{1-4}_rr{1,2}.wav`: 112 files, 58.2 MB
- `Samples/pizz/perc{1-8}_rr{1-5}.wav`: 10.7 MB

**freepats/ukulele1** `86d345f6f7b79a106ace98eca0da19b087786dba`: all of `samples/*`

**Iowa** (multi-note runs; slice them, keep every third semitone per string)
- `https://theremin.music.uiowa.edu/sound%20files/MIS/Piano_Other/guitar/Guitar.{pp,mf,ff}.sul{E,A,D,G,B,_E}.{from}{to}.mono.aif`
- `https://theremin.music.uiowa.edu/sound%20files/MIS/Strings/doublebass2012/Bass.pizz.sul{C,E,A,D,G}.{pp,mf,ff}.{from}{to}.mono.aif`
- Ranges are irregular, so read the links from the page. Guitar `sulE` is low E, `sul_E` is high E.

**Octave traps (from the .sfz maps)**
- Shinyguitar, Emilyguitar and Meatbass: scientific names (e2 = MIDI 40, a0 = 21).
- Black And Green: one octave high (e3 = MIDI 40).
- Black And Blue and Growlybass: names and maps both look an octave above sounding pitch (b1 mapped to 35; a low B sounds at 23). Confirm with pitch detection.
- String numbers: FSBS `s1` is low E; quartertone `1s` is high E. EGFxSet files are `string-fret.wav`; direction unverified.

## Licence sources
- Karoryfer: `LICENSE` in each repo is CC0 1.0 Universal, e.g. https://github.com/sfzinstruments/karoryfer.shinyguitar/blob/master/LICENSE (Black And Blue: `license`)
- Iowa: "may be downloaded and used for any projects, without restrictions" https://theremin.music.uiowa.edu/MIS.html
- FreePats: CC0 in each README, e.g. https://github.com/freepats/ukulele1
- EGFxSet https://zenodo.org/records/7044411, AG-PT-set https://zenodo.org/records/10159492, Guitar-TECHS https://zenodo.org/records/14963133: CC BY 4.0 in the record
- quartertone: CC BY 4.0 on two sounds checked, e.g. https://freesound.org/s/182932/

## Rejected
- **Rickenbacker 4001:** CC BY-NC-SA, and bars use in sample libraries.
- **IDMT bass/guitar:** CC BY-NC-ND.
- **Philharmonia:** bars offering them as samples or a sampler instrument.
- **FreePats FSS steel:** GPLv3+ with exception; FreePats has deprecated that licence.
- **Damien's Funky Guitar, Ovation:** no licence stated.
- **Unreal Instruments:** listed only as "Custom"; terms not found.
- **Spitfire LABS:** terms page not retrievable, so unverified.
- **VCSL, VSCO 2 CE:** CC0, but no guitar found; VSCO has a solo contrabass pizz I did not compare.
- **GuitarSet:** CC BY 4.0, but performances, not note samples.

## Not verified
- Sound quality, noise or baked-in reverb: nothing was auditioned.
- Bit depth, channels and final FLAC size. The Shinyguitar, Emilyguitar, bass and Meatbass subsets may exceed 25 MB without trimming.
- That the Raimundo 118 is nylon-strung (inferred from the model; the page doesn't say).
- quartertone's licence across its whole pack.
- No usable slap bass, no single-note up/down-stroke set, and no per-string electric bass found. Freesound was only lightly searched.
