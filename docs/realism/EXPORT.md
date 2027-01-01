# Names of exported files

## What went wrong

Songs arrived as `My Song`, without `.wav`. The app always suggested a name with an ending (`my-song.wav`), so the ending was lost afterwards. In Chrome and Edge the app opens the save dialog of the system. When the name is typed again there, the browser can hand back a file called `My Song`. The app never looked at that name, wrote the sound into it and said "saved".

This was reproduced with a stand-in for the dialog, because a test cannot operate the real one. It explains the report, but the user's own computer was not examined. One other explanation is not ruled out: macOS can hide endings in Finder (Get Info, "Hide extension"). Then the file has the right name and only looks as if it had none.

## What changed

- `src/features/io/fileNames.ts` holds one table of file kinds and makes every file name. Everything that saves takes a kind from that table and adds the ending itself. Files inside ZIP archives must have an ending too, or the code does not compile.
- Names keep capitals, spaces and every script: `My Song (Vocals).wav`, `เพลงที่น้ำ.mp3`. Characters that Windows, macOS or Linux refuse, control characters and marks that turn the writing direction are taken out. Names are at most 180 bytes long and are cut between letters. `Mix v1.2` becomes `Mix v1.2.wav`, and `a.wav` never becomes `a.wav.wav`.
- After the save dialog the app checks the name. If the ending is missing or wrong, it removes the empty file the dialog made, downloads the file under the right name and says so. If the empty file cannot be removed, it gets the contents as well.
- The dialog is asked not to offer "All files", so that the system keeps to the right endings.
- The export dialog has a field for the file name, with the ending beside it as fixed text.
- Scores can also be exported as compressed MusicXML (`.mxl`). Importing it was possible before.

The browser can also rename a file with `move()`. It is not used: in Chrome 159 it replaced another file called `My Song.wav` without a question. That was seen in the private folder a browser gives a page. On an ordinary disk it could not be tried without a person allowing access.

## Formats

| Export | Ending | Also accepted in the dialog | Checked by |
| --- | --- | --- | --- |
| WAV | `.wav` | `.wave` | `RIFF`, `WAVE`, decoded |
| FLAC | `.flac` | | `fLaC`, decoded |
| MP3 | `.mp3` | | `ID3` and the first frame, decoded |
| M4A (AAC) | `.m4a` | | `ftyp`, decoded |
| Opus | `.opus` | `.ogg`, `.oga` | `OggS`, `OpusHead`, decoded |
| Stems, sections | `.zip` | | `PK`, names of the files inside |
| MIDI | `.mid` | `.midi` | `MThd` |
| MusicXML | `.musicxml` | `.xml` | root element `score-partwise` |
| Compressed MusicXML | `.mxl` | | `mimetype` first and stored, imported again |
| Chord chart | `.txt` | | text |
| Package of a song | `.stagewrite` | | `PK`, `project.json` first |
| Backup with sound | `.stagewrite` | | name, and restored again |
| Song file, backup | `.json` | | parsed |

A browser makes either M4A or Opus, and the dialog offers the one it makes. There is no Ogg Vorbis, raw AAC or PDF export. Scores and lyrics can be printed, and "Save as PDF" in that window belongs to the browser, which also names the file.

## Browsers

- Checked: Chrome 159 on macOS, headless, with real downloads. The save dialog, the share sheet and a browser without AAC were stand-ins.
- Not checked: the real save dialog on any system, Safari, Firefox, Edge, iPhone, Android and Windows.
