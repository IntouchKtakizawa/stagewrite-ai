# Plugins

StageWrite hosts plugins in the [Web Audio Modules 2](https://www.webaudiomodules.com/) format. In a song they are effects like any other: found in the list, reordered, bypassed, automated, saved as presets, exported and undone. A plugin may draw a window of its own, which is shown above its controls.

## Trust

A plugin runs with the same rights as the app: it could read every song on the device. A browser offers no way to give it less while it still works on sound in the same graph. So only plugins that were reviewed and are built in are loaded, and there is on purpose no way to load one from an address. The content security policy (`script-src 'self'`) says the same on hosts that send it. GitHub Pages does not send it.

## What the host does

`src/audio/plugins/host.ts` is loaded only when a song has a plugin.

- **Starting.** Each plugin is made before it is heard, live and in an export. One that fails, or needs longer than 15 seconds, is passed by, and the effect says why. An export stops with that message instead of leaving the plugin out.
- **Values.** The song holds them, and the plugin follows. What is changed in the plugin's own window is read back and kept with its state when the pointer or key is let go.
- **Automation.** The format has events instead of `AudioParam`s. `drive.ts` turns ramps into events 10 ms apart. An export waits until they have arrived before it goes on.
- **Latency.** What a plugin reports is evened out like that of any effect. The plugin that is included reports none, so this is untested.
- **Guard.** Behind each plugin stands a processor that replaces values that are not numbers and holds peaks to +24 dB, so a broken plugin cannot silence the mix or damage ears.

A plugin that never returns from its audio code blocks the audio thread, and nothing in a browser can prevent that.

## Adding one

1. Put it in `src/plugins/<name>/`, with a default export that has `createInstance`. Its audio code must be a file (`?worker&url`): the SDK's own loader uses blobs, which the policy blocks.
2. List it in `src/audio/plugins/catalogue.ts` with its parameters. Ids of parameters are saved in songs and never change.
3. Enter it in `LICENCES.md` and `public/licences.txt`.

## Native plugins

VST3, Audio Unit and CLAP plugins are machine code. A web page cannot load them, and StageWrite does not claim to. It would take a desktop version with a native audio engine, or a helper program that runs them and passes sound to the browser. The seams for that exist: `makeFx` in `src/audio/fx/host.ts` is the one place where an effect becomes a node, and an insert has room for a plugin's `state`. Neither has been started.
