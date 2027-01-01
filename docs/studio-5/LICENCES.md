# Licence audit for version 5

- **No new packages.** `package.json` lists the same dependencies as version 4. The [register of version 4](../studio-4/LICENCES.md) still holds, and `src/licences.test.ts` checks that every shipped package has its notice.
- **No GPL or AGPL.** All 150 packages in the lock file, tools included, are MIT, ISC, BSD, 0BSD, Apache 2.0, MPL 2.0 or, for the three typefaces, OFL 1.1.
- **No new files of sound or pictures.** The starter loops, 808s, percussion and effects sounds are made by the app's own code. The recorded piano and the other samples are those of version 4, with their sources in `SAMPLE-LICENSES.md`.
- **Written for this repository**: the FLAC encoder (from the public format, RFC 9639), the SoundFont reader (from the published SoundFont 2.04 specification), and all analysis and effects.
- **Test material** is generated: tones, synthetic voices, and SoundFont and MIDI files put together by the tests.
- Other studios were looked at through their public documentation only. No code, picture, sound, preset or text was taken from them. What was read is listed in [FINDINGS.md](FINDINGS.md).

## Looked at and left out

| What | Why |
| --- | --- |
| LAME and other MP3 encoders | LGPL, and a new dependency. Added in version 5.1 with the owner's approval: see [its audit](../beat-studio/LICENCES.md) |
| libFLAC in WebAssembly | An encoder of our own is small, and is checked sample by sample |
| FluidSynth | LGPL, as in version 4 |
| Free sample libraries | A download, which the owner has not approved |
