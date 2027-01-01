# Browsers

| Browser | Tested | What is known |
| --- | --- | --- |
| Chrome 159 on macOS | Yes, headless, all tests | Everything works that is marked so in [FEATURES.md](FEATURES.md) |
| Edge, Brave, Opera, Arc | No | The same engine as Chrome. Expected to work |
| Firefox | No | From its documentation: MIDI keyboards after a permission, no choice of folder for backups, files are saved as downloads, AAC export may be missing |
| Safari on Mac | No | From its documentation: no MIDI keyboards, no choice of folder, no choice of the output device in older versions |
| Safari on iPhone and iPad | No | As on the Mac. The system may stop the sound when the screen locks or a call comes in. Coming back was tested with a simulated refusal only |
| Chrome on Android | No | The touch layout was tested in Chrome on a computer at 360, 390, 820 and 1180 px, with simulated fingers |

The app asks the browser what it can do and leaves out or explains the rest. That is tested by taking the functions away in Chrome, which is not the same as another browser.

## How to test more

Playwright can run Firefox and WebKit, but has to download them first (about 100 MB each), which was not approved. Its WebKit is close to Safari but is not Safari: microphone, sound output and storage differ. Real Safari needs a person or a paid service.

## Sizes

390 by 844, 360 by 740, 820 by 1180, 1180 by 820, 1024, 1280 and 1440 px wide, light and dark. axe-core finds no broken accessibility rule on the screens that were checked.
