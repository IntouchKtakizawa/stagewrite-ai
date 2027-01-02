# StageWrite Studio 5: user guide

StageWrite Studio is a music studio that runs in the browser. Nothing has to be installed, there is no account, and your music stays on your device.

## The first minutes

The first screen asks how you want to begin: with a recording, a beat, chords that are played for you, an empty project, or a file you have. Templates are below. It also asks how much you want to see.

| Level | What it shows |
| --- | --- |
| Simple | Chords, a beat, notes, words and recording, with a few controls each |
| Studio | Adds the mixer, single effects, the score, the sampler and markers |
| Advanced | Everything, with buses, mastering, tempo changes and two editors side by side |

A level hides controls and never changes the music. You can change it at the top of the window at any time. If you ask for something that belongs to a higher level, StageWrite shows more controls and says so.

## Where things are

- **The bar at the top** has the menus, the name of the song, and the ways to Projects, Learn and the Tuner.
- **The transport** plays, records and loops, and shows the place in the song, the tempo and the key.
- **The timeline** shows the sections of the song from left to right, and the tracks from top to bottom.
- **The editors** are below it: Chords, Piano roll, Score, Drums, Mixer, Lyrics, Audio, Sampler and Play. Which of them show depends on the level.
- **The inspector** at the right shows the details of what is selected, and Compose.
- **The browser** at the left has sounds, instruments and effects.

On a phone, one of these fills the screen at a time, and the bar at the bottom changes between them.

## Help in the app

- `Ctrl+K`, or `Cmd+K` on a Mac, finds any command by its name or by other words for it.
- **Help, Step by step** opens the ten guides below beside your work. A button beside a step shows the place it is about. The same command brings you back to the step from there.
- `?` lists every key.

## Keys of your own

Press `?`, find the command, and press its key in the list. Then press the key you want.

- If another command has that key already, StageWrite names it. You can move the key, or let both keep it when they are in different places.
- **Remove the key** leaves a command without one. **Back to** gives it the key it came with. **Reset all keys** does that for every command.
- Some keys cannot be used, because the browser keeps them: those that open and close tabs, load the page again, or make it larger.
- Your keys belong to this browser. They are not part of a song, and a backup does not carry them.

All keys that StageWrite comes with are in [SHORTCUTS.md](SHORTCUTS.md).

## Step by step

The keys are those of Windows and Linux. On a Mac, `Ctrl` is `Cmd` and `Alt` is `Option`.

<!-- Steps written by `npm run shortcuts` from the help of the app. -->

### Record a voice or an instrument

1. To sing over a finished beat, import it first. Wear headphones, so that the microphone does not hear it.
2. Choose the microphone or interface, and look at its level.
3. Put the playhead where you want to begin, and press Record or `R`. Press it again to stop.
4. The recording is a region on its track. Choose it, then trim, fade or tune it in Audio.

### Bring other parts into time with the song

1. Import the parts, several at once if you like. Each gets a track of its own.
2. Open the menu of a region and choose Match the tempo of the song. In Simple it is under More. The pitch stays as it is.
3. To set the tempo of a part by hand, choose it and look under Tempo in Audio.

### Write a melody with notes

1. Add a track for an instrument with `Alt+T`.
2. Open the piano roll and take the pencil. Press where a note should be.
3. Without a mouse, `N` adds a note at the playhead, and the arrow keys move it.
4. Quantise with `Q` to bring the notes into time.

### Make a chord progression

1. Type chords such as Am7 F C and press Add.
2. Or let StageWrite write some. `Alt+G` opens ideas from music theory, and each can be heard first.
3. Lock the chords you like. New ideas then leave them alone.
4. Add another section with `Alt+S`, and give it chords of its own.

### Make a drum beat

1. Open Drums. Each row is a sound, and each square is a step in time.
2. Press squares to place hits, and play with `Space` while you work.
3. Let only this section go round with `Alt+L`, to hear it again and again.

### Generate a beat or a whole song

1. Open Generator and describe the beat: style, mood, tempo, key and instruments. Or choose them in the lists.
2. Press Generate new song. Every part gets its own track, and your other songs stay in Projects.
3. Kind chooses a band within the style, such as Guitar trap. Room for a voice decides how much the melody and the mix leave open for singing or rapping.
4. To change one instrument, press New take beside it. The rest stays as it is, and `Ctrl+Z` takes it back.
5. New take beside Chord progression writes other chords, and the bass, chords and melodies that fit them. The drums stay. Choose a section in New takes in to change only that one.

### Make a kit out of a recording

1. Open the sampler and choose a sound file, or a sound you recorded.
2. Cut it into pads, by its hits or into equal parts.
3. Play the pads with 1 to 4, Q to R, A to F and Z to V. With Record of the sampler on, what you play is written down.
4. The menu there keeps it as an instrument, for other songs too.

### Keep the best of several takes

1. Loop the section with `Alt+L`.
2. Press Record or `R`, and go round as often as you like. Every pass is a take of its own.
3. Choose the recording, then show its takes with the number on it.
4. Drag over the best part of each take. `Alt+V` goes to the next take. No take is deleted.

### Mix with levels and effects

1. Start with the faders alone, until every part can be heard.
2. Choose a track, then a ready-made sound for it or a single effect.
3. Show automation with `Alt+A`, and draw a level that changes with the song.

### Finish and export a song

1. Open Mastering, choose a starting point and use its chain.
2. Measure the song there. It tells you how loud it is and whether it clips.
3. Export with `Ctrl+E`: one sound file, a stem for each track, MIDI or a score.

### Keep a song safe, or move it to another device

1. Songs are saved in this browser as you work. Clearing its data removes them, so keep a copy elsewhere.
2. Export with `Ctrl+E` and choose Package. It holds the song and every sound in it.
3. On the other device, open that file with Import, `Ctrl+I`.
4. Projects can back up all songs at once, with or without their sound, and keeps older versions of each.

<!-- End of the steps. -->

## Play with recorded instruments

New songs use 44 recorded instruments, and each plays in a manner of its own: a guitar strums across its strings, a pianist uses the pedal, a violinist joins notes under one bow.

1. Select a track or a part of the band and find *Playing* in the inspector.
2. *Recordings* chooses the instrument that was recorded. *Style* chooses how it is played, for example how a guitar is strummed or picked.
3. *Human* says how far the timing and loudness stray from what is written. A section can have more or less of it.
4. To give one note an articulation, such as pizzicato or a muted string, select it in the piano roll.

Your notes are never changed by this. *Write performance into the notes* turns what you hear into notes that you can edit, and can be undone.

Songs from before version 6 sound as they did. *Play with the recorded instruments* changes them, and *Sound as before version 6* takes it back.

Recordings load when a song needs them. Settings can save any instrument for use without the internet.

## Working without a mouse

- `Tab` moves between the controls. A group of tabs is one stop, and so is the timeline, and the arrow keys move inside it.
- On the timeline, the arrow keys choose a track and a section, and `Enter` opens the editor.
- The menus open with `Enter`, `Space` or the arrow keys, and close with `Esc`.
- The edge between two panels can be moved with the arrow keys while it has the focus.

## Seeing and hearing it better

- Settings has a light and a dark theme, and can follow the system.
- Settings can also reduce motion. StageWrite does that by itself when the system asks for it.
- The page can be made larger with the browser. When there is less room, it changes to the layout for small screens.
- The high contrast mode of the system is respected.

## Where your music is kept

Songs are saved as you work, in the storage of this browser. Clearing the data of the site removes them. Keep copies: a package holds one song with all its sounds. Projects can back up every song at once. Choose **Back up all with sound** there if any of them has recordings, because the plain backup leaves those out.
