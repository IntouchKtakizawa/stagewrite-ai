# Review of the finished app

Twenty AI agents used the built app in a headless Chrome on 1 January 2027: ten judged how simple it is, and ten played a
kind of customer. **They are simulations, not people.** They clicked, typed and measured files, but they did not listen,
and the microphone was Chrome's artificial one. No real customer has tried Studio 5.

They tried 187 tasks: 107 were done, 73 were done with trouble and 7 failed. No finding was a blocker. Eight agents
then worked through the findings. The table shows what became of them, as the agent that did the work reported it.

| Severity | Fixed | Partly | Left on purpose | Open |
| --- | --- | --- | --- | --- |
| major | 41 | 5 | 0 | 0 |
| minor | 73 | 26 | 15 | 6 |
| polish | 16 | 9 | 1 | 5 |

"Open" means that nobody reported the finding as treated. A few of those may be cured by the fix of another one.

### Mixer and effects

3 tasks done, 6 done with trouble, 0 failed.

| Severity | Finding | State |
| --- | --- | --- |
| major | Chords, Bass and Drums have no pan control at any level | fixed |
| major | Simple has no ready-made sounds for piano chords or drums | fixed |
| major | The easy Finish menu disappears in Studio, and Master still says 'Clean' | fixed |
| minor | Inspector says 'This song has no tracks yet' beside three tracks | fixed |
| minor | Effect picker is long and has no common-effects group | fixed |
| minor | Input gain, polarity and Send take the best place in every Studio strip | fixed |
| minor | With nine tracks the default mixer hides half of them | left: It changes the default layout that many specs rely on, and needs a separate record of whether the person chose the width |
| minor | A new send goes to an empty bus and only makes the track louder | fixed |
| minor | On a phone the Band button has a mixer icon but opens Drums | left: Phone navigation is outside my files, and the choice between a new icon and a new target affects other specs |
| polish | The 'more controls are showing now' message stays after going back to Simple | fixed |

### Recording

8 tasks done, 3 done with trouble, 0 failed.

| Severity | Finding | State |
| --- | --- | --- |
| major | Re-recording just the opening silences the rest of the first take | fixed |
| major | Deleting a recording brings a rejected take back into the song | fixed |
| minor | 'Choose another one' gives no way to choose when no microphone is found | fixed |
| minor | The microphone stays on after Stop | left: Closing the input after every take can bring the browser's permission question back and delays the next take. That needs a decision and a check with a real microphone. |
| minor | No count-in on a first take, and the setting is hard to find | partly: On by default for songs begun with 'Record something' (tested). Other songs still start at once, and the setting is no easier to find. |
| minor | The idle button reads 'Record Recording' | fixed |
| minor | Nothing visible tells people how to choose parts of takes | fixed |
| minor | With a take in focus, Shift+Arrow moves the recording out of time | fixed |
| polish | The 'too loud' message stays until closed and covers the Details panel | partly: It now has a tested 'Set the level' button and is cleared when the next recording starts. It still stays through other edits until closed. |

### Names and words

3 tasks done, 4 done with trouble, 1 failed.

| Severity | Finding | State |
| --- | --- | --- |
| major | The app says "This song has no tracks yet" while track rows are on screen | fixed |
| major | Add track > Drums does nothing in Simple when a Drums row is already there | fixed |
| minor | The Export window is laid out wrongly in Simple: options are squeezed into the narrow left column | fixed |
| minor | Two Key controls behave differently and spell keys differently | partly: The top list now uses the same spelling and the words 'Only change the key'. It still moves the music at once, while Details asks first |
| minor | Region, clip, recording and audio are four names for the block on the timeline | partly: Only the search: 'clip' now finds the region and recording commands (tested). Menus, 'loop region' and the track name 'Recording' are unchanged |
| minor | Song and project are mixed, and the five ways to begin a new one are hard to tell apart | partly: Only the commands 'New empty song' and 'Open song…'. The Projects page, Project notes and the template and start cards keep their names, so the start card still says 'Empty project' |
| minor | "Sound", "Colour", "Song" and "browser" each mean several things | partly: Only Colour in Compose became Richness. The sound line under track names, Song and Browser are unchanged |
| minor | One thing, two names: Inspector and Details, Metre and Time, timeline and arrangement, Play and Play by hand | partly: Only Time became Metre in the top display. Inspector/Details, arrangement/timeline, Play/Play by hand and Browser are unchanged |
| minor | "Write ideas" opens a panel that has another "Write ideas" button | partly: 'Chord ideas…' replaces the duplicate 'Write ideas' button and 'Fit to' is hidden without a melody. 'Start at idea' and the menu items are unchanged. The hidden 'Fit to' has no test of its own. |
| minor | Hard words are shown in Simple without an explanation | partly: Guitar names now say guitar, Skank is Offbeat, Arp is Arpeggio (no test asserts them). Keep formants, st, ct, Normalise, Leading and Finish are unchanged |
| minor | The right-click menu in Simple holds Studio tools without saying so | fixed |
| polish | Small wrong or empty labels: an empty Sound part, a wrong place for the backup, an old version number | partly: Only the empty Sound group in the inspector is gone, without a test of its own. The backup note in Export and the version number are unchanged. |

### First five minutes

2 tasks done, 3 done with trouble, 1 failed.

| Severity | Finding | State |
| --- | --- | --- |
| major | Empty project: a chord you add is silent, and the app says the song is empty | fixed |
| major | Empty project: tapping C, F, G leaves only G | partly: C, F, G in a row works and is tested. After deleting a chord the neighbour is selected, and after applying an idea the first new chord is selected, so the next card tap replaces that chord (read from the code, not tested). |
| minor | Export window layout is broken in Simple | fixed |
| minor | Record something: the next page does not say to press Record | fixed |
| minor | Recording starts at once, with no count-in | partly: On by default for songs begun with 'Record something' (tested). Other songs still start at once, and the setting is no easier to find. |
| minor | Details panel says 'This song has no tracks yet' beside a visible track | fixed |
| minor | Choosing an instrument leaves you on the chord editor | fixed |
| minor | 'This song is empty' appears while you are recording notes | fixed |
| minor | Simple still shows a lot on the first studio screen | left: A matter of taste that changes the first screen for everybody; the panel now has useful content for band tracks. |
| polish | Empty project asks the first question again with other words | partly: Only the empty song heading changed, to 'Add your first track'. Other names and what the voice card starts still differ between the two screens. |

### The timeline

7 tasks done, 4 done with trouble, 1 failed.

| Severity | Finding | State |
| --- | --- | --- |
| major | Repeating or lengthening a section leaves the recordings of later sections behind | partly: Works and is tested by shortcut, edge pull and dialog ('the recordings of later sections move...', fails on the old build; ripple.test.ts). Limit: dragging the Bars or Repeats number of a middle section down and up again in one gesture leaves recordings from the vanished part at the section's end. Undo restores them. |
| major | Bass, drum and instrument blocks look like regions but cannot be moved, copied or split, and nothing says so | fixed |
| major | 58 Tab presses to reach the timeline with the keyboard | fixed |
| minor | After an import, the first Right arrow in the timeline does nothing | fixed |
| minor | Escape and 'Select none' do not clear a chosen recording | fixed |
| minor | The key that moves a recording by a beat is not listed; only 10 ms steps are | fixed |
| minor | The loop strip is thin and unlabelled, and dragging the bar numbers does not make a loop | partly: Right-click on the bar numbers now offers start, end and section loops plus a marker. Dragging the bar numbers still moves the playhead, and the loop strip is as thin as before. |
| minor | The right-click menu of a recording has 21 entries at the Simple level | fixed |
| polish | The fade handle covers the first letter of the recording's name | fixed |
| polish | A duplicated section keeps the same name | fixed |
| polish | The inspector says 'This song has no tracks yet' beside three tracks | fixed |

### Finding things

15 tasks done, 10 done with trouble, 0 failed.

| Severity | Finding | State |
| --- | --- | --- |
| major | Searching 'save' and pressing Enter freezes the track | fixed |
| major | Searching 'tempo' moves a Simple user to Advanced and changes no tempo | fixed |
| major | In Simple, looking for reverb leads nowhere useful | fixed |
| minor | Searching 'delete track' hides the command that does it | fixed |
| minor | Everyday words find nothing in command search and effect search | fixed |
| minor | Command search puts surprising things first | fixed |
| minor | Cmd+K does nothing while a text field has the cursor | open |
| minor | Right-click works on some parts of the song but not on others | fixed |
| minor | It is not clear how to put a ready-made beat into the song | left: Belongs to the Browser, which this brief does not own. Only the double-click on ready-made sounds was added there. |
| minor | The Edit menu is a full column of greyed-out items in a new song | left: Regrouping it into submenus moves many commands, their help entries and tests; not small |
| minor | Fades cannot be found by name on a recording | fixed |
| polish | Inspector says 'This song has no tracks yet' beside three tracks | fixed |

### Complete beginner

3 tasks done, 5 done with trouble, 0 failed.

| Severity | Finding | State |
| --- | --- | --- |
| major | Chords added to a 'Make a beat' song are silent and missing from the export, with no warning there | fixed |
| major | Clicking chords one after another replaces the chord instead of building a progression | partly: C, F, G in a row works and is tested. After deleting a chord the neighbour is selected, and after applying an idea the first new chord is selected, so the next card tap replaces that chord (read from the code, not tested). |
| major | Export window layout is broken in Simple, the default level | fixed |
| minor | Bass line, chord sound and rhythm menus on the Drums tab do nothing in a beat song | partly: Hidden without those tracks. The test covers the absence of 'Bass line' and 'Chord instrument' in a beat; the other controls there are not checked one by one. |
| minor | Typing in Repeats after pressing Tab gives 13 instead of 3 | fixed |
| minor | No total time in the song view, and Export shows 0:29 for a 30 second song | partly: Export now rounds the length instead of cutting it down, but no test covers that. The song view still shows no total time, because the transport is not in this brief. |
| minor | 'This song has no tracks yet' is shown while tracks are on screen | fixed |
| polish | A drums-only export ends with about 1.9 seconds of near silence | fixed |

### The three levels

6 tasks done, 1 done with trouble, 1 failed.

| Severity | Finding | State |
| --- | --- | --- |
| major | Simple can play a silent or half-empty song without saying why, while claiming 'You hear all of it' | fixed |
| minor | Snap turned off in Studio stays off in Simple, with no control or clue there | fixed |
| minor | The line that explains hidden features does not appear when you switch down to Simple | fixed |
| minor | Simple offers a 'ready-made sound' as if the track had none, then replaces the effects already on it | partly: The Sound panel in the inspector says it and Undo is offered, but the browser's own line still reads 'A click gives X a ready-made sound' |
| polish | A track with both effects and automated volume shows only the effects badge | left: It lives in the track header, which is not my file; the inspector and the track menu already say it |
| polish | The mode switch does not say what the other modes add, and Advanced looks the same as Studio at first | fixed |
| polish | Inspector says 'This song has no tracks yet' beside three visible tracks, and Simple starts with an empty 'Sound' heading | fixed |

### Accessibility

5 tasks done, 2 done with trouble, 0 failed.

| Severity | Finding | State |
| --- | --- | --- |
| major | Export window is broken in Simple: options squeezed into a 60 px column | fixed |
| major | No key plays the song while a drum step has focus | fixed |
| major | Start of recording is not announced | fixed |
| minor | 'Record something' ends on a screen that does not say how to record | partly: The large Record button is there, but keyboard focus is not moved to it. |
| minor | The app says a song has no tracks while it shows Chords, Bass and Drums tracks | fixed |
| minor | Enter on a region opens the editor but leaves focus behind | fixed |
| minor | Deleting a note, undo and redo are silent for a screen reader | fixed |
| minor | Copy and paste on a region pastes notes instead | fixed |
| minor | Empty drum steps are very faint | fixed |
| minor | Quiet and loud drum hits differ only by shade in the simple drum grid | fixed |
| minor | Track buttons in the arrangement are small targets | fixed |
| polish | On-screen hints name only the mouse | partly: Built, and the region hint was seen in a screenshot, but no test asserts either text |

### Look and density

5 tasks done, 4 done with trouble, 0 failed.

| Severity | Finding | State |
| --- | --- | --- |
| major | An empty project shows a full beat that is switched on but is not in the song | fixed |
| major | 'Record something' leads to a screen that says 'No recording is selected', even while recording | fixed |
| minor | The inspector says 'This song has no tracks yet' next to a visible, selected track | fixed |
| minor | Touch layout at 1180x820 hides half the tracks and the bottom of the mixer | left: The cure is in the timeline tools and the mixer faders, which fixtime and fixfind own; giving one pane more height takes it from the other |
| minor | The save status is not shown on tablet or phone | fixed |
| minor | The drum toolbar mixes in chord and bass controls and wraps badly | partly: Hidden without those tracks. The test covers the absence of 'Bass line' and 'Chord instrument' in a beat; the other controls there are not checked one by one. |
| minor | Dim and Mono are off the edge of the mixer bar at 1180 with no sign that it scrolls | left: A real cure moves controls into a menu when space is short; the other option was a fade, and the rules allow no gradients |
| minor | The selected channel can sit behind the fixed Master strip | fixed |
| minor | A warning message covers phone controls for 20 seconds or more | fixed |
| minor | The same question is asked twice in a row with different answers | partly: Only the empty song heading changed, to 'Add your first track'. Other names and what the voice card starts still differ between the two screens. |
| polish | Text is cut in fixed-width fields | fixed |
| polish | Small inconsistencies in controls and words | partly: The Start and End labels are clear of the trim handles on a phone (screenshot only). Toggle styles, the focus ring of + Effect and the fade handles over the clip name are unchanged |

### Singer and songwriter

2 tasks done, 2 done with trouble, 1 failed.

| Severity | Finding | State |
| --- | --- | --- |
| major | The Export window is broken at the Simple level, which is the default | fixed |
| major | There is no way to print a sheet with both words and chords | fixed |
| minor | The Chord chart file keeps the words apart from the chords | partly: Words now stand under their section's chords and empty bars at the end are left out (io.test.ts covers the words and a section without chords, not the trimming). Roman numerals are always included; making them optional would need a setting. |
| minor | Words without an exact [Section name] heading show no chords, and nothing says why | fixed |
| minor | Renaming a section disconnects its words from its chords | fixed |
| minor | Chords typed into an empty song are silent, and Export then says there are none | fixed |
| minor | Add section fills the new section with chords the writer did not choose | fixed |
| minor | Four chords in the starting 8-bar section leave about nine seconds of silence mid-song | left: Adds a control to a panel that should stay simple. |
| minor | 'Show them' in Export switches the whole app to Studio | fixed |
| minor | The command 'Print the score' does not print | fixed |
| polish | The Track panel says 'This song has no tracks yet' beside a Chords track | fixed |

### Mistakes and getting back

6 tasks done, 2 done with trouble, 1 failed.

| Severity | Finding | State |
| --- | --- | --- |
| major | After deleting a song in Projects, Undo changes the open song and leaves the deleted one deleted | fixed |
| major | A song that cannot be read is replaced by a blank Untitled song with no message, and its saved versions cannot be reached | fixed |
| minor | Old Undo and Restore messages stay after a permanent delete and then say untrue things | fixed |
| minor | Undoing a first recording takes two steps and leaves an empty armed track | fixed |
| minor | The undo list is empty after a refresh, and there may be no saved version to go back to | partly: The undo list itself is still empty after a refresh. Deleting a single chord or note does not make a version of its own. |
| minor | A WAV file cut in half comes in without a warning | fixed |
| polish | The message for a damaged WAV blames the browser and recommends WAV | partly: The message is right, but the file is still refused only after Import is pressed. |

### Guitarist

6 tasks done, 3 done with trouble, 1 failed.

| Severity | Finding | State |
| --- | --- | --- |
| major | A new take from the start silently discards the comp, and a short false start silences the rest of the part | fixed |
| major | The tuner ignores the chosen recording input and offers no choice of its own | fixed |
| minor | "Drag along the ruler to set the region" fails on most of the ruler | partly: The hint now says 'Drag along the strip above the bar numbers to set the region' and the strip has a line under it. The e2e test sets a region there, but the look of the line was not reviewed. Dragging over the numbers still moves the playhead, as designed. |
| minor | While punching in, the whole pass is painted as being recorded | partly: The block is drawn only inside the region (tested). There is no waiting state such as 'Records at bar 3'; the button still reads Stop. |
| minor | Clicking the words of a switch does nothing | fixed |
| polish | Settings lists the sound output but not the input | fixed |
| polish | Searching ready-made sounds for "amp" shows one of the guitar sounds | partly: 'amp' now finds sounds with an amplifier in them, such as Indie Clean (tested). No synonyms were added, so 'crunch' and 'high gain' probably still find nothing. |
| polish | The Record button says "Recording" when nothing is being recorded | fixed |
| polish | Menu dots touch the knob names of a ready-made sound | open |

### Hip-hop producer

3 tasks done, 4 done with trouble, 0 failed.

| Severity | Finding | State |
| --- | --- | --- |
| major | After an export, Space flips the last Mute or Solo button instead of playing | fixed |
| major | A synth's own cutoff, resonance and envelope cannot be automated, and nothing says so | partly: "Filter sweep (adds a Filter)" in the automation list adds an open Filter and selects its cutoff line in one undo step (tested in fixes-fixbeat.spec.ts). The synth's own cutoff, resonance and envelope still cannot be automated, and right-clicking its Cutoff knob still opens nothing. |
| major | Reaching a number field with Tab and typing adds to the old number | fixed |
| minor | The main display shows the starting tempo, not the tempo being played | fixed |
| minor | The tempo change dialog adds a mark at once, keeps it after Escape, and does not put the cursor in its field | partly: The song data can hold a gradual change, but the dialog does not offer it. Left out to keep the dialog simple. |
| minor | Searching effects for 'sidechain', 'pump' or 'duck' finds nothing | fixed |
| minor | The pump follows the whole drum kit, not only the kick | partly: There is no per-pad source; the low end of the whole kit is used. The chip kit's kick has no low end, so nothing ducks for it. A deep snare still ducks a little (Deepboom 3.5 dB). |
| minor | Common synth names find no instrument | partly: supersaw, reese, 303 and fm now find sounds. 'wavetable' still finds nothing, because I saw no built-in sound that is one. |
| minor | The synth controls are hidden in a collapsed bar that shows only the track name | left: Relabelling and opening the bar touches the browser, the track menu and Details, which I do not own. |
| minor | The loudness hint tells you to add a limiter when one is already there | partly: With a limiter on the master it now says to raise that limiter, but gives no amount and no button. No test covers it. |
| polish | Small wording slips around synths and the filter | open |

### Electronic producer

7 tasks done, 4 done with trouble, 0 failed.

| Severity | Finding | State |
| --- | --- | --- |
| major | Orchestral instruments from the library export as Grand piano in MIDI and MusicXML | fixed |
| major | Changing a section's metre moves the chords but leaves the written notes behind, with no warning | fixed |
| major | A metre change cuts the end off the last note of the section | fixed |
| major | Markers are left out of MIDI and MusicXML | fixed |
| minor | Closing the tempo dialog with Escape still leaves a tempo mark in the song | fixed |
| minor | The tempo dialog ignores typing until the field is clicked | fixed |
| minor | The top display shows the starting tempo, not the tempo at the playhead | fixed |
| minor | When stopped, the top display mixes the selected section with the playhead position | fixed |
| minor | No transposing parts for horn, trumpet or clarinet | left: Needs new song data, controls, and changes to the score, print, MusicXML and note entry. Too large for a small minor fix. |
| polish | The metre label covers a bar number, and some 7/8 chord names disappear | partly: A bar number too near a metre label is now left out (src/features/arrange/layout.test.ts 'leaves room for the metre beside its bar number'). Very narrow chord blocks still show no name, because a lone root such as D for Dm would be wrong; the name is in the tooltip. |
| polish | Searching for 'contrabass' finds nothing although a solo double bass exists | fixed |

### Mixing engineer

7 tasks done, 3 done with trouble, 0 failed.

| Severity | Finding | State |
| --- | --- | --- |
| minor | Imported audio always gets a 16-bar section, so short songs export with a long silent tail | fixed |
| minor | The mastering helper stops at about -12 LUFS while aiming for -14, with no further advice | fixed |
| minor | A new folder is not opened for naming, and typing a name starts a recording | left: Needs the renaming state passed from the arrangement into the shared channel actions, in files other engineers edit. |
| minor | Reverb added to a send bus starts at 22% mix | fixed |
| minor | The mastering advice calls a peak 6 to 7 dB over full level 'close to full level' | fixed |
| polish | The song, export and stem files take the name of the first stem | fixed |

### Film composer

2 tasks done, 4 done with trouble, 0 failed.

| Severity | Finding | State |
| --- | --- | --- |
| major | Chop leaves the original clip playing, so sample and slices sound together | fixed |
| major | 'Turn into a track' gives an empty step grid that says the song does not play the beat | fixed |
| minor | The drum editor behind 'Make a beat' has no rolls and does not say where they are | fixed |
| major | 808 presets are about 20 dB below the drum kit, and the fader stops at 0 dB | fixed |
| major | Sidechain is hidden at Studio level and cannot be found by its name | fixed |
| minor | Sidechain can only follow the whole drum kit, not the kick | partly: There is no per-pad source; the low end of the whole kit is used. The chip kit's kick has no low end, so nothing ducks for it. A deep snare still ducks a little (Deepboom 3.5 dB). |
| minor | Undo on an older message does nothing and does not say why | fixed |
| minor | Importing into the open song hides the tempo that was heard | fixed |
| minor | 'Browse all instruments' does not put the cursor in the search box, so typing triggers shortcuts | left: The menu puts the focus back on its button when it closes, so a clean fix needs a change in the shared menu or the browser. A timer would have been a workaround. |
| minor | 'Detect tempo and key' says nothing when it finds no key | fixed |
| polish | The swing percentage has no scale, and it differs from the usual 50 to 75% drum machine scale | partly: A tooltip "0% is straight, 50% is about triplets" was added around the field. The number field may still show its own tooltip on top. No test covers it. |
| minor | A song made from a short sample exports a long silence at the end | fixed |

### Music student

4 tasks done, 3 done with trouble, 0 failed.

| Severity | Finding | State |
| --- | --- | --- |
| major | "Print the score" does not print, and Simple view shows no other way to print | partly: The entry is now called "Open the score to print it" and does that. The score is printed from its own Print button. The File menu has Print for words and chords in every view. |
| minor | Cmd+P outside the Score tab is left to the browser, which would print the studio screen | fixed |
| minor | After Quantise, the score can still show tied triplets and tiny rests | left: Rounding lengths in the score would change how old songs read. Turning on 'Note ends too' by default would change how a part sounds, and belongs to the piano roll. |
| minor | Ghost notes leave out the chords and bass that the app plays | open |
| minor | The app says "This song has no tracks" next to three visible tracks | fixed |
| minor | E7 in C major is labelled III7, not V7/vi | fixed |
| minor | Learn calls the last chord "Home" and then says the song does not land on home | fixed |
| minor | The notes of the scale are never listed | open |
| polish | The Key menu offers D♯, G♯ and A♯ Major, while the rest of the app uses flats | fixed |
| polish | The top buttons jump when Learn opens, so a double click on Learn ends on Song | open |
| polish | Searching for "ghost" finds no command | open |

### Slow laptop

7 tasks done, 2 done with trouble, 0 failed.

| Severity | Finding | State |
| --- | --- | --- |
| minor | With the Mixer open, playback draws at 10 to 15 frames a second on a slow CPU | fixed |
| minor | No setting or advice helps when the screen is what is slow | left: With the cause cured, playback with the mixer open draws at about 60 fps at 6x, so an extra option or message would only add clutter. Meters already draw less often by themselves when frames are late. |
| minor | Controls lag while the song plays | fixed |
| minor | Drawing stays slow for about five seconds after Stop | fixed |
| minor | Opening Score during playback blocks the page for up to a second | partly: What is in view is now drawn first and the rest in steps. Longest task at 6x, medians: 2 tracks about 630 to 395 ms, 8 tracks about 880 to 600 ms. With 20 tracks one system fills the view and there is no clear gain (about 1.0 to 1.2 s both ways). Splitting a single system would mean changing the engraver. |
| minor | Audio health does not show which tracks are frozen in a large song | fixed |
| minor | Audio health keeps offering tracks that it cannot freeze | fixed |
| polish | A speed below 1 is only called tight | fixed |

### Phone and tablet

6 tasks done, 4 done with trouble, 0 failed.

| Severity | Finding | State |
| --- | --- | --- |
| major | With Drums selected, the Inspector shows and changes another track's volume | fixed |
| major | Simple mode has no way to set the drum volume, and says the song has no tracks | fixed |
| major | The main Record button refuses on an instrument track when the browser has no MIDI | fixed |
| major | 'Record something' opens a page that says 'No recording is selected' and offers Import | fixed |
| minor | The Simple export window is squeezed into a narrow column on the tablet and has a large gap on the phone | open |
| minor | After 'Turn down', the export window still shows the old loudness | open |
| minor | A lasting message covers the action bar of the new recording on the phone | open |
| polish | New notes are very thin on a touch screen | open |
