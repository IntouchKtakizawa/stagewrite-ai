**Result:** CC0 sources cover everything except solo viola and a double bass section. No audio was downloaded; licences, file trees and SFZ maps were read.

## Sources
GitHub raw URL: `https://raw.githubusercontent.com/<repo>/<commit>/<path>` (encode `#` as `%23`, space as `%20`). Licence files are `LICENSE` at the repo root unless noted.

| ID | Repo @ commit | Author | Licence and quote |
|---|---|---|---|
| V | sgossner/VSCO-2-CE @ 52ceb8232052f43e60090dbdccc6eff7d0252ac2 | Versilian; recorded by S. Gossner, S. Dalzell | "CC0 1.0 Universal" |
| C | sgossner/VCSL @ 7f9e4b50cf48d03092cbcb8091c77bc67cd81409 | Versilian | README: "no royalties, no credit, no special terms" |
| D | sfzinstruments/virtuosity_drums @ 9f04cf9a734527edfbb0a4eee1f674e45bbf71bc | Austin McMahon (drummer) | CC0 1.0 |
| K | sfzinstruments/karoryfer-bigcat.cello @ 6fd75fbfc1dbb3109bf26220ba1adea46188a18b | Karoryfer/bigcat; Kamila Borowiak | CC0 1.0 |
| B | sfzinstruments/dsmolken.double-bass @ c2985eb647109d2a8f30a70071e3e163339d7396 | D. Smolken | CC0 1.0 |
| W | sfzinstruments/karoryfer.weresax @ a4d756b21d2a573aca0d840cce7e71ba5effd4c6 | Karoryfer | CC0 1.0 |
| G | sfzinstruments/karoryfer.gogodze-phu-vol-i @ 7452f62060cd3a468c78bc361d96a4dfb30879c9 | Karoryfer | CC0 1.0 |
| R | sfzinstruments/karoryfer.big-rusty-drums @ f07ce00df34a46b6b08375be56fe116cf15782bc | Karoryfer | CC0 1.0 |
| I | theremin.music.uiowa.edu/MIS.html | Lawrence Fritts, Univ. of Iowa | "may be downloaded and used for any projects, without restrictions" |

Attribution is not required for any of these; credit is a courtesy. V is WAV, 44.1 kHz, 16 or 24 bit (author's page). C allows 44.1/48 kHz, 16/24 bit.

## Top picks
VL = velocity layers, RR = round robins. "Est" = my guess at 16-bit mono FLAC with sustains cut to 5 s (0.24 MB each) and shorts at 25% of source. It is not measured. V paths start `Strings/`, `Brass/` or `Woodwinds/`.

| Instrument | Take | Layers / spacing | Source → est MB |
|---|---|---|---|
| Solo violin | V `Solo Violin/Arco Vib/*`, plus G, C, E notes of `spic` and `Pizz` | 2 VL; RR2 on shorts; 2-4 st. `Trem` also exists (34 MB) | 93 → 12 |
| Violin section | V `Violin Section/{susVib,Trem}/*_v2*`, `{Spic,Pizz}/*` | 2 VL, RR2 shorts; 2-4 st | 53 → 9 |
| Viola section | V `Viola Section/{susvib,trem}/*_v2*`, `{spic,pizz}/*` | same; 3-4 st | 86 → 12 |
| Cello section | V `Cello Section/susvib/*_v3*`, `trem/*_v2*`, C/G/D/A/E notes of `spic`, `pizzT` | same; 3-4 st | 115 → 18; halve the sustained notes |
| Solo cello | K `Samples/sus/*_{p,f}_d.wav`, `staccato/*_{p,f}_[12].wav`, `pizzcato/*_1.wav` (folder spelt so) | repo has 4 VL, staccato RR4, pizz RR4 (1 VL); 3 st; **no tremolo** | 30 → 11 |
| Solo double bass | V `Solo Contrabass/{SusVib,Spic}/*`, `Pizz/*rr1*` | 2 VL, RR2 shorts; 1-4 st; `Trem` exists | 69 → 12 |
| Trumpet | V `Trumpet/{susvib,stac}/*` | sus 2 VL, stac 3 VL RR2; 2-4 st; mutes exist | 36 → 9 |
| Trombone | V `Tenor Trombone/{sus,stac}/*` | 3 / 4 VL, stac RR2; 1-9 st | 74 → 11 |
| Horn | V `F Horn/{sus,stac}/*` | up to 4 / 3 VL, stac RR2; 2-4 st | 64 → 10 |
| Tuba | V `Tuba/{sus,stac}/*` | 3 VL / 2 VL RR4; 3-5 st | 41 → 8 |
| Flute | V `Flute/{susvib,stac}/*` | vib 1 VL (`susNV` has more); stac up to 4 VL RR2; 3-5 st | 35 → 6 |
| Oboe | V `Oboe/{Vib,Stacc}/*` | 2 / 3 VL, RR2; 3-5 st | 31 → 6 |
| Clarinet | V `Clarinet/{susLong,stac}/*` | 3 VL, stac RR2; 3-5 st; no vibrato | 66 → 10 |
| Bassoon | V `Bassoon/{vib,stac}/*` | 2 VL, stac RR2; 2-7 st | 34 → 7 |
| Alto sax | W `Samples/alto/{d,f,ab,b}?_{p,f}_rr1_cnd.wav` | repo: 2 VL, RR2, every semitone; sustain only; `cnd` = clean condenser | 18 → 5 |
| Tenor sax | C `Aerophones/Reed Aerophones/Tenor Saxophone/{Vibrato,Staccato}/*` | vib 1 VL; ~1-4 st; `Non-Vibrato` adds layers | 40 → 6 |
| Timpani | C `Membranophones/Struck Membranophones/Timpani 1/Hit/*_v[34]_*`, `Roll/*_v4*` | 5 pitches, 3 VL, RR2 | 35 → 8 |
| Orchestral percussion | C `Idiophones/Struck Idiophones/{Glockenspiel,Xylophone/Medium Mallets,Clash Cymbals 1}/*`, `Membranophones/Struck Membranophones/Bass Drum 1/*` | varies | 45 → 10 |
| Hand percussion | D `Samples/perc/close/{bongoh,bongol,conga,tumba,cowbell,shaker,tambourine,triangle}/*_rr[1-4]_Close.wav` | bongos/cowbell 3 VL, conga 3, tumba 4; repo RR7-10; shaker/tambourine 1 VL | 11 → 3 |
| Cajon | G `Samples/cajon/cnd/cajon_s[lr]*_vl*_rr[1-3]_cnd.wav` | up to 4 VL, RR5 | 14 → 3.5 |

## Drum kit
**Extend the shipped kit.** `SAMPLE-LICENSES.md` shows 16 files from D's `Samples/mid/{kick,snare,hh}` at this same commit, so stay on `mid`.
- **Snare:** `mid_snare_{center,rimshot,crossstick,flam,buzz}_vl*.flac` (88 files, 23 MB).
  - Files have no `rr` token. `center` has 36 files numbered by `vl` only, so group neighbours as round robins.
  - Low `vl` numbers should serve as ghost notes.
- **Kick and hats:** `mid_kick_snon_vl[1-4]_rr[1-4]`, `mid_hh_{closed,half,pedal}_vl*_rr*`.
- **Size:** snare + kick + hats is 148 files, 36 MB source, est 24 MB before trimming. Cap the RRs to reach 10 MB.
- **Also in `mid`:** toms, ride and crash, which the app currently synthesises.

**Brushes:** D is sticks only. Use R as a separate kit:
- `Samples/snare_14/{brush,bdig,bstir}/top/*` (brush 8 VL × RR4)
- `hihat_14/{cl,open}_brush/oh/*`, `ride_22/brush/oh/*`
- About 31 → 16 MB; the stirs dominate.

## Runners-up
- **Double bass:** B is richer: arco 5 dynamics with up/down bows, pizz 3 VL × RR4. No spiccato or tremolo folder.
- **Kits:** sfzinstruments/karoryfer.swirly-drums (CC0), up to 9 VL × RR4.
- **Timpani:** C `Timpani 2`, 204 hits, 292 MB.
- **Saxes:** sfzinstruments/MTG.SoloSax (soprano to baritone, looped, 24-bit/48 kHz). CC-BY 4.0, so credit is mandatory; the four Freesound source packs also say "Attribution".
- **Hand percussion:** freepats/world-percussion (CC0), small.

## Solo viola: your decision
I found only Iowa: anechoic, 16-bit/44.1 kHz mono, pp/mf/ff, arco and pizz, 62 AIFFs. Pattern: `https://theremin.music.uiowa.edu/sound%20files/MIS/Strings/viola/Viola.arco.sulC.pp.C3B3.aiff`. Each file is a chromatic run and needs slicing. The grant is broad but informal and never mentions redistribution. Zero-risk fallback: V's viola section.

## Rejected
- **Philharmonia:** must not be "made available 'as is'" (philharmonia.co.uk/resources/sound-samples/).
- **No Budget Orchestra** (github.com/ssj71/No-Budget-Orchestra): root `license.txt` says "may not use it for commercial sample libraries"; folders carry their own licences.
- **Virtual Playing Orchestra** (virtualplaying.com): mixes Sampling Plus 1.0, CC BY-SA and Philharmonia material.

## Import traps
- **V octave names are mixed.** Solo violin `Arco Vib` and `Pizz` use A3 = MIDI 57; `spic`, `Trem` and the other V folders I checked use A2 = 57. Take `pitch_keycenter` from V's `SFZ` branch (6dd651d55dde97fd4028699be9d4481f26917891).
- **K:** its SFZ maps `C1` to key 24, yet a cello's lowest C is 36. Pitch-detect before mapping.
- **W:** `db2` = MIDI 49.

## Not verified
- Dryness, noise and tuning (nothing was heard).
- Loop points. I saw none in the one V SFZ checked, so plan on building crossfade loops.
- Sustain lengths, and bit depth/sample rate for K, B, W, G, R and D's WAVs.
- FLAC sizes.
- FreePats beyond its two percussion repos.
