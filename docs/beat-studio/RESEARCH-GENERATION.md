# Generation engines looked at

Read on 1 January 2027 from repositories, licence files and model cards. No model was run; speed and browser support are their authors' claims. "Unclear" means that the licence of the model is open but the music it was trained on is not cleared. This is not legal advice.

**Result: none was integrated.** The app's own rule-based writers (`src/music/compose`) were extended instead. Nothing found gives editable tracks, runs in a browser, has clear commercial rights and knows these styles and song forms.

| Project | Code | Model | Commercial use | Last activity | Browser, size | Decision |
| --- | --- | --- | --- | --- | --- | --- |
| [MusicGen / AudioCraft](https://github.com/facebookresearch/audiocraft) | MIT | [CC BY-NC 4.0](https://github.com/facebookresearch/audiocraft/blob/main/LICENSE_weights) | **No** | 2025-03 | ONNX port, 0.3 to 1.7 GB | Rejected: non-commercial, finished audio |
| [Stable Audio Open 1.0](https://huggingface.co/stabilityai/stable-audio-open-1.0) | MIT | Stability Community | With conditions | 2026-05 | None found, 4.9 GB | Rejected: terms, audio |
| [ACE-Step 1.5](https://github.com/ace-step/ACE-Step-1.5) | MIT | MIT | Yes, by its card | 2026-12 | Third-party WebGPU, about 10 GB | Rejected: audio, size |
| [YuE2](https://github.com/multimodal-art-projection/YuE) | Apache 2.0 | CC BY-NC with exceptions | Companies need a licence | 2026-11 | 24 GB graphics card | Rejected |
| [Magenta RealTime](https://github.com/magenta/magenta-realtime) | Apache 2.0 | CC BY 4.0 with terms | Yes | 2026-12 | None found | Rejected: audio |
| [Magenta.js](https://github.com/magenta/magenta-js) | Apache 2.0 | Not stated | **Unclear** | 2024-03, package 2021 | Yes, 15 to 70 MB | Rejected: unmaintained, short loops |
| [SkyTNT midi-model](https://github.com/SkyTNT/midi-model) | Apache 2.0 | Apache 2.0 | **Unclear**: CC BY-NC-SA data | 2024-12 | Third-party ONNX, 150 MB | Rejected |
| [Anticipatory Music Transformer](https://github.com/jthickstun/anticipation) | Apache 2.0 | Apache 2.0 | **Unclear**: Lakh data | 2024-03 | Experiment, 0.5 GB and up | Rejected |
| [Orpheus](https://github.com/asigalov61/Orpheus-Music-Transformer) | Apache 2.0 | Apache 2.0 | **Unclear**: CC BY-NC-SA data | 2026-11 | None confirmed, 1.9 GB | Rejected |
| [MIDI-GPT](https://github.com/Metacreation-Lab/MIDI-GPT) | MIT | CC BY-NC 4.0 | **No** | 2027-01 | None found | Rejected |
| [Text2midi](https://github.com/AMAAI-Lab/Text2midi) | MIT | Apache 2.0 | **Unclear**: Lakh data | 2025-02 | None found, 0.9 GB | Rejected |
| [MusicLang](https://huggingface.co/musiclang/musiclang-4k-onnx) | GPL 3.0 | GPL 3.0 | GPL terms | 2023-12 | Yes | Rejected: GPL in an MIT app |
| [Voivent Utakoe](https://huggingface.co/cdismus4/voivent-utakoe) | Apache 2.0 | Apache 2.0 | Yes, by its card | 2026-11, beta | Yes, 5.4 MB | Later, perhaps: a counter-melody in classical or folk style only |
| [Tone.js](https://github.com/Tonejs/Tone.js) | MIT | none | Yes | 2026-12 | Yes | Rejected: repeats the app's own engine, does not compose |
| [tonal](https://github.com/tonaljs/tonal) | MIT | none | Yes | 2026-12 | Yes, 40 KB | Not needed |
| [Strudel](https://codeberg.org/uzu/strudel), [TidalCycles](https://github.com/tidalcycles/Tidal) | AGPL 3.0, GPL 3.0 | none | AGPL, GPL terms | 2026-12, 2025-06 | Strudel yes | Rejected: licence |
| [FluidSynth](https://github.com/FluidSynth/fluidsynth) | LGPL 2.1 | none | Yes, with duties | 2026-12 | Through a port | Rejected: plays, does not compose |
