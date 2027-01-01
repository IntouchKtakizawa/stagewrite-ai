# Studio 5 in short

Version 5.0.0-beta.1, built on `feat/studio-5` from version 4 (`69b7527`). It is a draft pull request, not merged and not live. Version 5.1 builds on it: see [its plan](../beat-studio/PLAN.md) and the [changelog](CHANGELOG.md).

## How it was made

1. **Research.** Twenty agents read the code and compared it with what the specification asks for. Their results are in
   [FINDINGS.md](FINDINGS.md), and the feature list that came out of them is [FEATURES.md](FEATURES.md).
2. **Design.** Ten agents looked for what would make the app easier.
3. **Building.** Twenty engineering agents built one area each, in a worktree and on a branch of their own. One owner
   merged them one after another and ran the type check and the unit tests after each merge.
4. **Review.** Ten agents judged how simple the finished app is, and ten played customers in a headless browser. They are
   simulations. [REVIEW.md](REVIEW.md) lists every finding and what became of it.
5. **Repair.** Eight agents and the owner worked through the findings.

## Decisions that shape the app

- **One song, three levels.** Simple, Studio and Advanced are a setting of the workspace. The song does not know its level.
- **Parts of the band are tracks.** Chords, melody, bass and drums can be deleted, and nothing brings them back except Undo
  or a clear request. Only the master cannot go.
- **Playback and export share one mixer.** What a control does is therefore measured in an exported file.
- **Nothing is destroyed.** Edits of audio are kept as settings on the recording. The file itself is not touched.
- **Songs keep their format as long as they can.** A song that uses something new is marked, so that version 4 refuses it
  instead of losing a part. A copy for version 4 can be saved. See [MIGRATION.md](MIGRATION.md).
- **No new packages, no sample packs, no paid services.** All sounds are made by the app. See [LICENCES.md](LICENCES.md).
- **Recordings stay on the computer.** Nothing is uploaded.

## Where to read on

| Question | Document |
| --- | --- |
| What is new | [CHANGELOG.md](CHANGELOG.md) |
| How to use it | [USER-GUIDE.md](USER-GUIDE.md), [SHORTCUTS.md](SHORTCUTS.md) |
| How it is put together | [ARCHITECTURE.md](ARCHITECTURE.md) |
| What was tested, and how | [TEST-RESULTS.md](TEST-RESULTS.md), [BROWSERS.md](BROWSERS.md), [BENCHMARKS.md](BENCHMARKS.md) |
| What does not work | [LIMITATIONS.md](LIMITATIONS.md) |
| What only a person can test | [MANUAL-TESTS.md](MANUAL-TESTS.md) |
| How it gets online | [DEPLOYMENT.md](DEPLOYMENT.md) |
