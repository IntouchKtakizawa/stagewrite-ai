import { useEffect, useRef } from 'react';
import { engine, type InstrumentId } from '../../audio/engine';
import { getTransport } from '../../app/transport';
import { warmPatch } from '../../audio/instruments';
import type { Patch } from '../../state/daw';
import type { NoteEvent } from '../../music/notes';
import { PPQ, secondsToTicks } from '../../music/timing';
import type { Segment } from '../../audio/arrange';
import { onMidi } from './midi';
import { parseMidi, takeToNote } from './record';

export interface LiveInput {
  on: boolean;
  armed: boolean;
  instrument: InstrumentId;
  /** The sound of the track when it is not one of the bundled instruments. */
  patch: Patch | null;
  bpm: number;
  swing: number;
  /** Length of a bar in ticks. */
  bar: number;
  segments: readonly Segment[];
  sectionIndex: number;
  /** The section comes round again after it ends. */
  repeats: boolean;
  /** Changes with the section or track, so held notes are finished where they began. */
  target: string;
  /** Add a finished note to the take. */
  write: (n: NoteEvent) => void;
  light: (pitch: number, on: boolean) => void;
}

interface Held { release: () => void; /** Key press on the page clock, in milliseconds. */ at: number; tick: number; vel: number; recording: boolean; countIn: boolean; /** Key is up but the pedal still holds the note. */ up: boolean }

/** Notes pressed up to an eighth note before the count-in ends belong to the first beat. */
const EARLY = PPQ / 2;

/** Hear a MIDI keyboard through the selected instrument, and write what is played while recording. */
export function useLiveInput(input: LiveInput) {
  const ref = useRef(input);
  useEffect(() => { ref.current = input; });
  const { on, instrument, patch, target, armed } = input;
  useEffect(() => {
    if (!on) return;
    if (!patch) { void engine.preload(instrument); return; }
    // Its controls may be turning at this moment: get ready when they come to rest.
    const wait = setTimeout(() => { void warmPatch(patch, engine.ensure()); }, 250);
    return () => clearTimeout(wait);
  }, [on, instrument, patch]);

  useEffect(() => {
    if (!on) return;
    const held = new Map<number, Held>();
    let pedal = false;
    // Settings as they were when this section and track were opened: a note is written where it was started.
    const home = ref.current;

    const finish = (pitch: number, at: number) => {
      const h = held.get(pitch);
      if (!h) return;
      held.delete(pitch);
      h.release();
      home.light(pitch, false);
      if (!h.recording) return;
      const now = ref.current;
      const same = now.target === home.target;
      const { bpm } = now;
      let heldTicks = secondsToTicks((at - h.at) / 1000, bpm);
      if (h.countIn) {
        if (getTransport().pos?.countIn) return;
        // The song has started since: how long before its first tick was the key pressed?
        const played = secondsToTicks((at - performance.now()) / 1000, bpm) + engine.tick - h.tick;
        if (heldTicks - played > EARLY || played <= 0) return;
        heldTicks = played;
      }
      const note = takeToNote({ pitch, vel: h.vel, tick: h.tick, held: heldTicks }, { ...(same ? now : home), swing: now.swing, bar: now.bar });
      if (note) home.write(note);
    };

    const off = onMidi((e) => {
      const msg = e.data && parseMidi(e.data);
      if (!msg) return;
      const at = e.timeStamp || performance.now();
      if (msg.type === 'pedal') {
        pedal = msg.down;
        if (!pedal) for (const [pitch, h] of held) if (h.up) finish(pitch, at);
        return;
      }
      if (msg.type === 'off') {
        const h = held.get(msg.pitch);
        if (h && pedal) h.up = true; else finish(msg.pitch, at);
        return;
      }
      finish(msg.pitch, at);
      const now = ref.current;
      const countIn = !!getTransport().pos?.countIn;
      // engine.tick is what is heard at this moment; the key went down slightly earlier.
      const lag = secondsToTicks(Math.max(0, performance.now() - at) / 1000, now.bpm);
      held.set(msg.pitch, {
        release: engine.hold(now.instrument, msg.pitch, msg.vel / 127, undefined, now.patch), at, vel: msg.vel, countIn, up: false,
        tick: countIn ? engine.tick : Math.max(0, engine.tick - lag), recording: now.armed && engine.playing,
      });
      now.light(msg.pitch, true);
    });
    const stopAll = () => { const at = performance.now(); for (const pitch of [...held.keys()]) finish(pitch, at); };
    // Stop ends the take, with keys still down or not.
    let playing = engine.playing;
    const unsubscribe = engine.subscribe(() => { if (playing && !engine.playing) stopAll(); playing = engine.playing; });
    return () => { off(); unsubscribe(); stopAll(); };
  }, [on, target, armed]);
}
