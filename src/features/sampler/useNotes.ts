import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useUi, type Studio } from '../../app/studio';
import { getTransport, useTransport } from '../../app/transport';
import { layoutSong } from '../../audio/arrange';
import { engine } from '../../audio/engine';
import { loadPatches } from '../../audio/instruments';
import { barTicks, PPQ, secondsToTicks } from '../../music/timing';
import type { Patch } from '../../state/daw';
import { sectionSig, sectionTicks, type Track } from '../../state/project';
import { onMidi, useMidi } from '../pianoroll/midi';
import { parseMidi, takeToNote } from '../pianoroll/record';
import { useCommit } from '../pianoroll/useCommit';

interface Held { release: () => void; /** Key press on the page clock, in milliseconds. */ at: number; tick: number; vel: number; recording: boolean; countIn: boolean; /** The key is up but the pedal still holds the note. */ up: boolean }

export interface Notes {
  press: (pitch: number, vel?: number, at?: number) => void;
  lift: (pitch: number, at?: number) => void;
  liftAll: () => void;
  /** Notes that are down. */
  lit: ReadonlySet<number>;
}

/** Notes pressed up to an eighth note before the count-in ends belong to the first beat. */
const EARLY = PPQ / 2;
const NONE: ReadonlySet<number> = new Set();

/**
 * Plays a track's patch from the screen, the computer's keys and a MIDI keyboard, and writes what is played into
 * the open section while recording. One take is one step of undo, as in the piano roll.
 */
export function useNotes(studio: Studio, track: Track, patch: Patch, armed: boolean): Notes {
  const { project: p, section } = studio;
  const playing = useTransport((s) => s.status === 'playing'), scope = useTransport((s) => s.scope), loopRegion = useUi((s) => s.loopRegion);
  const midi = useMidi().status === 'on';
  const { sections, timeSig } = p;
  // Only the sections and the metre decide where things are.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const segments = useMemo(() => layoutSong(p).segments, [sections, timeSig]);
  const sectionIndex = sections.indexOf(section);
  const { record, endTake } = useCommit(studio, section.id, track.id);
  useEffect(() => { endTake(); }, [playing, armed, endTake]);

  const files = useMemo(() => [...new Set(patch.type === 'pads' ? patch.pads.map((x) => x.sound) : patch.type === 'sampler' ? [patch.sound] : [])].join(' '), [patch]);
  const now = useRef({ patch, armed, p, segments, sectionIndex, record, repeats: false, instrument: track.instrument });
  useEffect(() => {
    const last = segments.findLast((s) => s.sectionIndex === sectionIndex), covers = !!loopRegion && !!last && loopRegion.end >= last.start + sectionTicks(section, timeSig);
    now.current = { patch, armed, p, segments, sectionIndex, record, instrument: track.instrument, repeats: section.repeat > 1 || (p.playback.loop && (scope === 'section' || sections.length === 1 || covers)) };
  });
  // A sound that has to be fetched when the pad is hit would come too late.
  useEffect(() => { if (files) void loadPatches([now.current.patch], engine.ensure()).catch(() => { /* the editor says when a sound is missing */ }); }, [files]);

  const held = useRef(new Map<number, Held>()), pedal = useRef(false);
  const [lit, setLit] = useState(NONE);
  const show = useCallback(() => setLit(new Set(held.current.keys())), []);

  const finish = useCallback((pitch: number, at: number) => {
    const h = held.current.get(pitch);
    if (!h) return;
    held.current.delete(pitch);
    h.release();
    show();
    if (!h.recording) return;
    const { p: song, segments: list, sectionIndex: index, repeats, record: write } = now.current;
    let ticks = secondsToTicks((at - h.at) / 1000, song.bpm);
    if (h.countIn) {
      if (getTransport().pos?.countIn) return;
      // The song has started since: how long before its first tick was the key pressed?
      const played = secondsToTicks((at - performance.now()) / 1000, song.bpm) + engine.tick - h.tick;
      if (ticks - played > EARLY || played <= 0) return;
      ticks = played;
    }
    const note = takeToNote({ pitch, vel: h.vel, tick: h.tick, held: ticks }, { segments: list, sectionIndex: index, repeats, swing: song.playback.swing, bar: barTicks(sectionSig(song, song.sections[index])) });
    if (note) write(note);
  }, [show]);

  const press = useCallback((pitch: number, vel = 100, at = performance.now()) => {
    finish(pitch, at);
    const { patch: sound, instrument, p: song, armed: writing } = now.current, countIn = !!getTransport().pos?.countIn;
    // engine.tick is what is heard at this moment; the key went down slightly earlier.
    const lag = secondsToTicks(Math.max(0, performance.now() - at) / 1000, song.bpm);
    held.current.set(pitch, {
      release: engine.hold(instrument, pitch, vel / 127, 'preview', sound), at, vel, countIn, up: false,
      tick: countIn ? engine.tick : Math.max(0, engine.tick - lag), recording: writing && engine.playing,
    });
    show();
  }, [finish, show]);
  const lift = useCallback((pitch: number, at = performance.now()) => {
    const h = held.current.get(pitch);
    if (h && pedal.current) h.up = true; else finish(pitch, at);
  }, [finish]);
  const liftAll = useCallback(() => { const at = performance.now(); pedal.current = false; for (const pitch of [...held.current.keys()]) finish(pitch, at); }, [finish]);

  useEffect(() => {
    if (!midi) return;
    return onMidi((e) => {
      const msg = e.data && parseMidi(e.data);
      if (!msg) return;
      const at = e.timeStamp || performance.now();
      if (msg.type === 'on') press(msg.pitch, msg.vel, at);
      else if (msg.type === 'off') lift(msg.pitch, at);
      else { pedal.current = msg.down; if (!msg.down) for (const [pitch, h] of [...held.current]) if (h.up) finish(pitch, at); }
    });
  }, [midi, press, lift, finish]);

  // Stop ends the take, with keys still down or not. So does leaving the window, where the key would come up unseen.
  useEffect(() => {
    let was = engine.playing;
    const off = engine.subscribe(() => { if (was && !engine.playing) liftAll(); was = engine.playing; });
    addEventListener('blur', liftAll);
    return () => { off(); removeEventListener('blur', liftAll); liftAll(); };
  }, [liftAll, track.id, section.id, armed]);

  return { press, lift, liftAll, lit };
}
