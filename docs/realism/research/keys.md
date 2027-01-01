**Result:** every instrument has a usable source except true felt piano; the nearest is a CC0 soft piano. Nothing was auditioned, so dryness and tone are unjudged.

**Scope slip:** I read the first 64 bytes of 14 VCSL WAVs (for format) and sent HEAD requests for 6 Iowa files. Both exceed your "pages and tree listings only" limit. No full audio or archives were downloaded.

## Licences (checked at source unless noted)
- **Salamander** (Alexander Holm): "As of 4.3.2022, this is now public domain!" https://rytmenpinne.wordpress.com/sounds-and-such/salamander-grandpiano/. The GitHub LICENSE and archive.org still say CC BY 3.0. Credit him anyway, and take only the samples, not kinwie's SFZ.
- **VCSL**: CC0. "you can do whatever you want with these sounds (even make commercial software)" (github.com/sgossner/VCSL README)
- **Osiris Piano** (Versilian/Karoryfer): LICENSE is "CC0 1.0 Universal".
- **Iowa MIS** (Lawrence Fritts): "may be downloaded and used for any projects, without restrictions" https://theremin.music.uiowa.edu/MIS.html. This is not a formal licence and does not name redistribution.
- **Wurlitzer** (Greg Sullivan): "Creative Commons Attribution 4.0 International licensing" (sullivang.net); the repo says 3.0. **Credit required.**
- **FreePats**: CC0 on each instrument page cited here.
- **Freesound**: celesta and handbells CC0; music box CC BY 4.0, **credit required**.

## Picks
Sizes are source bytes. "RR" = round robins.

| Instrument | Top pick | Layers / RR / spacing | Source size | Runner-up |
|---|---|---|---|---|
| Grand | Salamander, 48k/24 FLAC (per README) | 16 / 1 / 3 st; releases, pedal, resonance | 748 MB | VCSL Steinway B: 3 layers, 2 st, normalized |
| Upright | VCSL Knight, 44.1k/24 | 2 / 1 / 2 st; releases, pedal | 365 MB + 46 MB releases | FreePats KW: 2 layers, ~3 st, 32 MB FLAC, living room |
| Soft | Osiris `UC-Sus`, 16-bit FLAC | 2 / 1 / white keys; 3 mics | 99 MB | none |
| Wurlitzer | Sullivan EP200, FLAC | up to 4 / 1 / uneven, gaps to ~11 st | 2.4 MB | none found |
| Pipe organ | VCSL Pipe Organ, 44.1k/16 | Loud + Quiet stops / 1 / 3 st; pedals, blower | 90 MB manuals | VCSL Renaissance Organ |
| Drawbar | FreePats (setBfree emulation, not a real organ) | not checked | 5.8 MiB | Rock/Percussive, 12 MiB each |
| Harpsichord | VCSL English, 44.1k/24 | 1 / 1 / 2 st; releases | 54 + 7 MB | VCSL French |
| Celesta | stamperadam | 2 / 1 / 4 st; key noise | ~48 MB | none |
| Harp | VCSL Concert Harp, 44.1k/16 | mostly 2 / 1 / 3-4 st | 77 MB | FreePats edit of it, 4.8 MiB FLAC |
| Tubular bells | VCSL Tubular Bells 2, 44.1k/16 | 2 / 1 / 1-2 st | 75 MB | FreePats tubular-bells1 |
| Hand bells | radwoc, 48k/24 | 1 / 1 / chromatic, one octave | ~6.6 MB per file | VCSL Hand Chimes: 19 files, 43 MB |
| Glockenspiel | Iowa bells (plastic) | pp/mf/ff / 1 / chromatic | not checked | VCSL: 3 layers, 4-8 st, 17 MB |
| Crotales | Iowa | pp/ff / 1 / chromatic C6-C8 | not checked | none |
| Music box | UbikPhonik, 48k/24 mono | 1 / 1 / two-octave Ab major scale | 5.5 MB | none |
| Marimba | Iowa (yarn) | pp/mf/ff / 1 / chromatic C2-C7 | not checked | VCSL: 3 layers, 5-7 st, 32 MB |
| Xylophone | Iowa (hard rubber) | pp/mf/ff / 1 / chromatic F4-C8 | not checked | VCSL: 2 layers, 5-7 st |
| Vibraphone | Iowa (sustain) | pp/mf/ff / 1 / chromatic C3-F6 | not checked | VCSL: 2 layers per mallet, 2-5 st |
| Kalimba | FreePats | RR; layers and spacing not checked | 10.3 MiB WAV | VCSL Tanzania: 27 files, 24 MB |

Iowa percussion is 24-bit/44.1k stereo per its intro page.

## Files to take
GitHub pattern: `https://raw.githubusercontent.com/{repo}/{sha}/{path}`, with `#` as `%23` and space as `%20`.
- `sfzinstruments/SalamanderGrandPiano` @ `3382bf9496bba2486f5ab0de55a264d1dfc38404`
- `sgossner/VCSL` @ `7f9e4b50cf48d03092cbcb8091c77bc67cd81409`
- `sfzinstruments/Osiris_Piano` @ `18c6afccb60cff458edbf7c394571783e074e1e9`
- `sfzinstruments/GregSullivan.E-Pianos` @ `8c3e581acda3594b553948ff0222d4f84a698376`

**Grand**, `Samples/{A,C,D#,F#}{oct}v{N}.flac`, 30 files per layer, additive tiers:
1. Lite: v9 (46.5 MB source, ~30 MB at 16-bit)
2. Standard: + v5 (~60 MB total)
3. High: + v13 (~90 MB total, so cap tails to reach 60)

Add `rel1-88.flac` (5.6 MB) and `pedal{D,U}{1,2}.flac` (1.8 MB); `harmV3*` (3.9 MB) is optional. The 16-bit figures are estimates from archive.org's 489 MB 16-bit set.

**VCSL** (most need tails capped to reach 12 MB):
- `Chordophones/Zithers/Upright Piano, Knight/Sustains/Player_vl{1,2}_rr1_{B,D#,G}{oct}.wav` (44 files, 177 MB; mono and ~8 s tails needed), `Releases/Player_rel_rr1_{same}` (22), `Pedal/**` (8)
- `Aerophones/Edge-blown Aerophones/Pipe Organ/{Loud,Quiet}/*.wav` (42, ~12 s each; cut and loop)
- `Chordophones/Zithers/Harpsichord, English/{Sustains,Releases}/Normal/*_{C,E,G#}{oct}_rr1.wav` (28 files, 29 MB; ~8-9 MB as FLAC, estimated)
- `Chordophones/Composite Chordophones/Concert Harp/*.wav` (45)
- `Idiophones/Struck Idiophones/Tubular Bells 2/TB_hit_{C4,E4,G4,B4,D5,F5}_v{2,4}_*.wav` (12, ~42 MB)

**Osiris:** `UC-Sus/B/Piano_UC-Sus_MicB_{C,E,G,A}{oct}_vl{1,2}.flac` (60 files, 19.8 MB before trimming).

**Wurlitzer:** `Wurlitzer EP200/Samples/*.flac` (all 42).

**Celesta:** `https://github.com/miskibin/synkopa/releases/download/samples-celesta-v1/celesta-{C,E,Gs}{4-7}-{soft,hard}.wav` plus `celesta-mech.wav`. This is a third-party mirror of Freesound pack 6166, with the licence file included.

**Iowa:** `https://theremin.music.uiowa.edu/sound%20files/MIS/Percussion/…`
- `crotales/crotale.{C6,Eb6,Gb6,A6,C7,Eb7,Gb7,A7,C8}.{pp,ff}.aif` (18 single notes)
- `Marimba/Marimba.yarn.{pp,mf,ff}.{C2B2,C3B3,C4B4,C5B5,C6B6,C7}.aif`
- `Vibraphone/Vibraphone.sustain.{pp,mf,ff}.{C3B3,C4B4,C5B5,C6F6}.aif`
- `Xylophone/xylophone.hardrubber.{pp,mf,ff}.{F4B4,C5B5,C6B6,C7B7,C8}.aif`
- `Bells/bells.plastic.{pp,mf,ff}.{C5B5,C6B6,C7B7,C8E8}.aif`

All but the crotales are scale runs that must be split into notes; then keep every third.

**Archives or login only:**
- https://freepats.zenvoid.org/Ethnic/Kalimba/Kalimba-SFZ-20190723.tar.xz
- https://freepats.zenvoid.org/Organ/DrawbarOrganEmulation/DrawbarOrganEmulation-SFZ-20190712.tar.xz
- Freesound packs 20825 (handbells) and 11206 (music box) need a login, so the user must download them. Each handbell file holds single, double and ringing strikes; cut out the single.

**Octave labels:** add 12 semitones to Knight, Osiris, and VCSL glockenspiel, marimba, vibraphone, xylophone and French harpsichord. Concert Harp, Pipe Organ and Tubular Bells are as named. English harpsichord, Hand Chimes and Tanzania kalimba are unverified.

## Rejected
- **Maestro Concert Grand:** "You may not sell this sound set"
- **G-Town Church:** Sampling Plus; whole-work sharing is noncommercial only
- **jRhodes3d:** CC BY-NC (search summary only)
- **LivingRoom Upright:** share-alike
- **Terkelsen Marimba, Orgue Eglise, Clavecin, Picked Lapharp:** no licence stated in the README
- **Splendid Grand:** public-domain claim is only in the repo README
- **Virtual Playing Orchestra:** its licence page returned 404; a search summary lists Sampling Plus and CC BY-SA parts
- **InspectorJ handbells:** CC BY 4.0, usable, but radwoc's are CC0

## Not verified
- Whether `UC` means una corda (inferred from the name and a soft-pedal control)
- Organ loop points; I found no VCSL organ release samples
- All FLAC shipping sizes (estimates)
- VSCO-2-CE is CC0, but its harp, mallets and glockenspiel appear to be a subset of VCSL
