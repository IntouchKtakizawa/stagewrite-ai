import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type PointerEvent } from 'react';
import type { Arrangement } from '../../audio/arrange';
import { engine } from '../../audio/engine';
import { useCommands, type Command } from '../../app/commands';
import { nextPane } from '../../app/panes';
import { editTempo } from '../../app/focusOn';
import { setUi, showEditor, useShows, useStudio, useUi } from '../../app/studio';
import { glider } from './glide';
import { setPlayScope, usePlayhead, useTransport } from '../../app/transport';
import { MenuButton, MenuPopup, type MenuItem } from '../../components/Menu';
import { IconAutomation, IconFollow, IconMinus, IconMore, IconPlus } from '../../components/Icons';
import { useMediaQuery } from '../../components/ui';
import { placeMarker } from '../../state/marks';
import { barTicks } from '../../music/timing';
import { isFrozen } from '../../state/freeze';
import { LIMITS, updatePlayback } from '../../state/project';
import { hiddenIn, membersOf, shownOrder } from '../../state/stacks';
import { inView, listBuses, listChannels, listRows, masterChannel, rowOf } from '../band/channels';
import { together, useChosen } from '../band/selection';
import { useChannelActions, useSelectedChannel } from '../band/useChannelActions';
import { firstTarget, targetsOf } from './automation';
import { AutomationHead } from './AutomationHead';
import { Lanes } from './Lanes';
import { follows, clampLoop, clampZoom, fitZoom, openingZoom, sectionBlocks, segmentsOf, zoomScroll, type Span } from './layout';
import { gridFor, SNAPS } from './snap';
import { MarkDialog, MarksLane } from './MarksLane';
import { Ruler } from './Ruler';
import { SectionDialog } from './SectionDialog';
import { SectionLane } from './SectionLane';
import { StackHeader } from './StackHeader';
import { StartPanel } from './StartPanel';
import type { TrackDrop } from './trackDrop';
import { TakeHeader } from '../takes/TakeHeader';
import { dropPast, owners, useOpenTakes, withTakeRows } from '../takes/rows';
import { useTakes } from '../takes/useTakes';
import { TrackHeader } from './TrackHeader';
import { laneOf } from '../../state/mixer';
import { useClipActions } from './useClipActions';
import { useFileDrop } from './useFileDrop';
import { useHeadKeys } from './useHeadKeys';
import { useSectionActions } from './useSectionActions';
import { scrollMemory, setArrange, useArrange } from './view';
import '../band/band.css';
import './arrange.css';

/** Scrolling draws again only when the view crosses into another block of this many pixels. */
const CHUNK = 320;
/** Room after the last section, for the add button and for dropping blocks. */
const TAIL = 140;

export function ArrangeView({ arrangement }: { arrangement: Arrangement }) {
  const { api, project: p, toast } = useStudio();
  const phone = useMediaQuery('(max-width: 767px)');
  const coarse = useMediaQuery('(pointer: coarse)');
  const compact = phone || coarse;
  const headW = phone ? 92 : 208;

  const sections = useSectionActions();
  const tracks = useChannelActions();
  const selectedId = useSelectedChannel();
  const { zoom: mode, follow, targets, snap, relative, cross, tool, ...chosenView } = useArrange();
  // What the level has no control for is as if it was off, and comes back with the level.
  const studio = useShows('studio'), advanced = useShows('advanced'), automation = chosenView.automation && studio, tall = chosenView.tall && advanced;
  const rowH = (phone ? 72 : coarse ? 60 : 46) + (tall ? 40 : !automation || phone ? 0 : coarse ? 36 : 18);
  // Buses and the master have nothing on the timeline but their automation.
  const openTakes = useOpenTakes();
  const channels = useMemo(() => (automation ? [...listChannels(p).filter((c) => inView(p, c)), ...listBuses(p), masterChannel(p)] : withTakeRows(p, listRows(p), openTakes)), [p, automation, openTakes]);
  const owner = useMemo(() => owners(channels), [channels]);
  const seen = useMemo(() => channels.filter((c) => c.kind !== 'stack' && c.kind !== 'bus' && c.kind !== 'take').map((c) => c.id), [channels]);
  const chosen = useChosen(selectedId, seen), hidden = hiddenIn(p), nothing = !shownOrder(p).length;
  const selectedRow = rowOf(p, channels, selectedId);
  const lines = useMemo(() => (automation ? new Map(channels.map((c) => {
    const all = targetsOf(p, c.id), chosen = targets[`${p.id}/${c.id}`];
    const target = all.find((t) => t.id === chosen) ?? all.find((t) => t.id === firstTarget(p, c.id)) ?? all[0];
    // Below Advanced: volume, pan, and whatever has a line already.
    return [c.id, { all: advanced ? all : all.filter((t) => t === target || t.id === 'volume' || t.id === 'pan' || laneOf(p, c.id, t.id)), target }] as const;
  })) : null), [p, channels, automation, targets, advanced]);
  const loopRegion = useUi((s) => s.loopRegion);
  const playing = useTransport((s) => s.status === 'playing');
  const { total, segments, metres, timeSig: ts } = arrangement;

  // ---------- size, zoom and scroll ----------
  const scroller = useRef<HTMLDivElement>(null), heads = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState({ w: 800, h: 300 });
  const [scroll, setScroll] = useState({ x: 0, y: 0 });
  const viewW = Math.max(60, size.w - headW);
  const zoom = mode === 'fit' ? fitZoom(total, ts, viewW) : mode === 'open' ? openingZoom(total, ts, viewW) : clampZoom(mode);
  const ppt = zoom / barTicks(ts);
  const grid = useMemo(() => gridFor(metres, zoom, snap), [metres, zoom, snap]);
  const width = Math.max(viewW, Math.ceil(total * ppt) + (mode === 'fit' ? 48 : TAIL));
  // On a phone, the row after the last track says what is hidden.
  const height = channels.length * rowH + (phone && hidden.length ? 44 : 0);

  const readScroll = useCallback(() => {
    const el = scroller.current;
    if (!el) return;
    scrollMemory.left = el.scrollLeft; scrollMemory.top = el.scrollTop;
    const x = Math.floor(el.scrollLeft / CHUNK) * CHUNK, y = Math.floor(el.scrollTop / CHUNK) * CHUNK;
    setScroll((s) => (s.x === x && s.y === y ? s : { x, y }));
  }, []);
  useLayoutEffect(() => {
    const el = scroller.current!;
    const measure = () => { if (el.clientWidth) setSize((s) => (s.w === el.clientWidth && s.h === el.clientHeight ? s : { w: el.clientWidth, h: el.clientHeight })); };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  // Another song starts from its beginning, at a zoom that suits it.
  useLayoutEffect(() => {
    const same = scrollMemory.song === p.id;
    if (!same) { scrollMemory.song = p.id; scrollMemory.left = 0; scrollMemory.top = 0; setArrange({ zoom: 'open' }); }
    scroller.current!.scrollTo(scrollMemory.left, scrollMemory.top);
    readScroll();
  }, [p.id, readScroll]);

  const latest = useRef({ zoom, headW });
  /** Set by a zoom gesture: keep this scroll position once the new width has been laid out. */
  const pending = useRef<number | null>(null);
  useLayoutEffect(() => {
    latest.current = { zoom, headW };
    if (pending.current !== null) { scroller.current!.scrollLeft = pending.current; pending.current = null; readScroll(); }
  }, [zoom, headW, readScroll]);
  const zoomTo = useCallback((next: number, x?: number) => {
    const el = scroller.current!;
    const { zoom: from, headW: head } = latest.current;
    const to = clampZoom(next);
    if (to === from) return;
    const at = x ?? (el.clientWidth - head) / 2;
    pending.current = zoomScroll(pending.current ?? el.scrollLeft, at, from, to);
    latest.current = { zoom: to, headW: head };
    setArrange({ zoom: to });
  }, []);
  const zoomBy = useCallback((f: number, x?: number) => zoomTo(latest.current.zoom * f, x), [zoomTo]);

  // Wheel and pinch need listeners that may cancel the browser's own zoom, which React's cannot.
  const suspended = useRef(false);
  useEffect(() => {
    const el = scroller.current!;
    const wheel = (e: WheelEvent) => {
      if (!e.ctrlKey && !e.metaKey) { suspended.current = true; return; }
      e.preventDefault();
      const d = Math.max(-60, Math.min(60, e.deltaY * (e.deltaMode ? 20 : 1)));
      zoomBy(Math.exp(-d * 0.008), e.clientX - el.getBoundingClientRect().left - latest.current.headW);
    };
    let pinch: { dist: number; zoom: number } | null = null;
    const spread = (t: TouchList) => Math.max(20, Math.abs(t[0].clientX - t[1].clientX), Math.abs(t[0].clientY - t[1].clientY));
    const start = (e: TouchEvent) => {
      suspended.current = true;
      if (e.touches.length === 2) { pinch = { dist: spread(e.touches), zoom: latest.current.zoom }; e.preventDefault(); }
    };
    const move = (e: TouchEvent) => {
      if (!pinch || e.touches.length !== 2) return;
      e.preventDefault();
      const x = (e.touches[0].clientX + e.touches[1].clientX) / 2 - el.getBoundingClientRect().left - latest.current.headW;
      zoomTo((pinch.zoom * spread(e.touches)) / pinch.dist, x);
    };
    const end = (e: TouchEvent) => { if (e.touches.length < 2) pinch = null; };
    el.addEventListener('wheel', wheel, { passive: false });
    el.addEventListener('touchstart', start, { passive: false });
    el.addEventListener('touchmove', move, { passive: false });
    el.addEventListener('touchend', end);
    el.addEventListener('touchcancel', end);
    return () => {
      el.removeEventListener('wheel', wheel); el.removeEventListener('touchstart', start); el.removeEventListener('touchmove', move);
      el.removeEventListener('touchend', end); el.removeEventListener('touchcancel', end);
    };
  }, [zoomBy, zoomTo]);

  const span: Span = useMemo(() => ({ start: Math.max(0, scroll.x - CHUNK) / ppt, end: Math.min(width, scroll.x + viewW + CHUNK * 2) / ppt }), [scroll.x, ppt, viewW, width]);
  const firstRow = Math.max(0, Math.floor((scroll.y - CHUNK) / rowH));
  const lastRow = Math.min(channels.length, Math.ceil((scroll.y + size.h + CHUNK * 2) / rowH));
  const rows = useMemo(() => Array.from({ length: Math.max(0, lastRow - firstRow) }, (_, i) => firstRow + i), [firstRow, lastRow]);

  // Takes that were just opened are often under the lower edge of the view.
  const shownTakes = useRef(openTakes);
  useLayoutEffect(() => {
    const track = [...openTakes].find((id) => !shownTakes.current.has(id)), el = scroller.current!;
    shownTakes.current = openTakes;
    const top = channels.findIndex((c) => c.id === track), last = channels.findLastIndex((c) => c.take?.track === track);
    if (!track || last < 0) return;
    const room = el.clientHeight - heads.current!.offsetTop, low = (last + 1) * rowH - room;
    if (top * rowH < el.scrollTop || low > el.scrollTop) el.scrollTop = Math.max(0, Math.min(top * rowH, low));
  }, [openTakes, channels, rowH]);

  // ---------- playhead ----------
  const head = useRef<HTMLDivElement>(null);
  const scrub = useRef<number | null>(null), glide = useRef(glider());
  const draw = (tick: number) => {
    const el = scroller.current, line = head.current;
    if (!el || !line) return;
    const x = Math.min(total, scrub.current ?? tick) * ppt;
    // Near a loop end the song goes back, and then the line is moved by hand for a moment.
    const ahead = engine.playing && scrub.current === null && engine.ctx ? engine.tickHeardAt(engine.ctx.currentTime - engine.outputLatency + 0.2) - tick : 0;
    glide.current(line, x, x < total * ppt ? Math.max(0, ahead) * ppt / 200 : 0);
    if (!engine.playing || !follow || scrub.current !== null) return;
    // Kept by readScroll. Asking the element for it would lay out the page in every frame.
    const { left } = scrollMemory, inView = x >= left && x <= left + viewW;
    // Scrolling away by hand holds the view until the playhead comes back into it.
    if (suspended.current) { if (inView) suspended.current = false; return; }
    if (!inView || x > left + viewW - 24) { el.scrollLeft = Math.max(0, x - viewW * 0.06); scrollMemory.left = el.scrollLeft; }
  };
  usePlayhead(draw);
  useEffect(() => { suspended.current = false; }, [playing, follow]);
  const onSeek = (tick: number, done: boolean) => {
    // While playing, every seek restarts the sound, so it waits for the pointer to be released.
    if (engine.playing && !done) { scrub.current = tick; draw(tick); return; }
    scrub.current = null;
    engine.seek(tick);
  };

  // ---------- loop ----------
  const pb = p.playback;
  const loop = clampLoop(loopRegion, total);
  const setLoop = (region: Span) => {
    setUi({ loopRegion: region });
    // A loop is only heard when looping is on and the whole song is being played.
    setPlayScope('song');
    if (!pb.loop) api.update((prev) => updatePlayback(prev, { loop: true }), { record: false });
  };
  const loopSection = (index: number) => { const s = segmentsOf(arrangement, index); if (s) setLoop(s); };
  /** The other end stays where it is, or else goes to the end or the start of the song. */
  const loopFrom = (tick: number) => { const start = Math.min(tick, total - 1); setLoop({ start, end: loop && loop.end > start ? loop.end : total }); };
  const loopTo = (tick: number) => { const end = Math.min(tick, total); if (end > 0) setLoop({ start: loop && loop.start < end ? loop.start : 0, end }); };
  const blocks = useMemo(() => sectionBlocks(segments), [segments]);
  const edges = useMemo(() => [...segments.map((s) => s.start), total], [segments, total]);

  // ---------- names, dialogs and dragging tracks ----------
  const [renamingTrack, setRenamingTrack] = useState<string | null>(null);
  const [renamingSection, setRenamingSection] = useState(false);
  const [lengthOf, setLengthOf] = useState<number | null>(null);
  const closeLength = useCallback(() => setLengthOf(null), []);
  const active = p.activeSection;

  /** Scroll the open section into view, for commands that act on it from elsewhere. */
  const reveal = (index: number) => {
    const b = blocks[index], el = scroller.current;
    if (!b || !el) return;
    const x = b.start * ppt;
    if (x < el.scrollLeft || x > el.scrollLeft + viewW - 60) el.scrollLeft = Math.max(0, x - 24);
  };

  const trackDrag = useRef<{ id: string; y: number; pointer: number; moved: boolean } | null>(null);
  const [trackDrop, setTrackDrop] = useState<{ /** What moves: tracks, or everything in a folder. */ ids: readonly string[]; stack: string | null; to: TrackDrop } | null>(null);
  const onTrackDown = (e: PointerEvent, id: string) => {
    if (e.button || e.pointerType === 'touch') return;
    trackDrag.current = { id, y: e.clientY, pointer: e.pointerId, moved: false };
  };
  const onTrackMove = (e: PointerEvent) => {
    const d = trackDrag.current;
    if (d && !e.buttons) { trackDrag.current = null; return; }
    if (!d || (!d.moved && Math.abs(e.clientY - d.y) < 6)) return;
    if (!d.moved) { d.moved = true; heads.current!.setPointerCapture(d.pointer); }
    const stack = p.stacks.some((s) => s.id === d.id) ? d.id : null;
    setTrackDrop({ ids: stack ? membersOf(p, stack) : together(p, d.id).filter((id) => seen.includes(id)), stack, to: dropPast(channels, (e.clientY - heads.current!.getBoundingClientRect().top) / rowH, !!stack) });
  };
  const onTrackUp = () => {
    if (trackDrop) { tracks.place(trackDrop.ids, trackDrop.stack ? undefined : trackDrop.to.stack, trackDrop.to.before); if (!trackDrop.stack && !chosen.ids.length) setUi({ trackId: trackDrop.ids[0] }); }
    trackDrag.current = null;
    setTrackDrop(null);
  };

  useHeadKeys(heads);

  // ---------- recordings ----------
  const takes = useTakes(), clips = useClipActions({ takes, grid, selectedId, nothing: () => { const c = channels.find((x) => x.id === selectedId); return !c || c.kind === 'bus' || c.kind === 'stack' ? 'Choose a region first.' : c.kind === 'audio' ? 'Choose a recording first.' : follows(c.name); } });
  const [clipMenu, setClipMenu] = useState<{ at: DOMRect; part?: { section: number; open: () => void } } | null>(null), [rulerMenu, setRulerMenu] = useState<{ at: DOMRect; tick: number } | null>(null);
  /** For what a section plays: the block itself stays where its section is. */
  const partItems = ({ section: i, open }: { section: number; open: () => void }): MenuItem[] => {
    const own = sections.menuItems(i, { rename: () => {}, length: () => setLengthOf(i), loop: () => loopSection(i) }), take = (id: string, label: string): MenuItem => ({ ...own.find((x) => x.id === id)!, label, rule: false });
    return [{ id: 'open', label: 'Open the editor', run: open }, { ...take('duplicate', 'Duplicate section'), rule: true }, take('more', 'Repeat section once more'), take('loop', 'Loop this section')];
  };
  const rulerItems = (tick: number): MenuItem[] => {
    const at = blocks.find((b) => tick < b.end) ?? blocks[blocks.length - 1];
    return [
      { id: 'marker', label: 'Add marker here', run: () => api.update((prev) => placeMarker(prev, tick)) },
      { id: 'start', label: 'Start the loop here', rule: true, run: () => loopFrom(tick) }, { id: 'end', label: 'End the loop here', disabled: tick <= 0, run: () => loopTo(tick) },
      { id: 'section', label: 'Loop this section', disabled: !at, run: () => loopSection(at.index) },
      { id: 'clear', label: 'Clear loop region', disabled: !loop, run: () => setUi({ loopRegion: null }) },
    ];
  };
  const drop = useFileDrop({ scroller, headW, rowH, ppt, grid, channels: owner, onPlace: clips.place, onSound: clips.placeSound });

  // ---------- markers and tempo ----------
  const [mark, setMark] = useState<string | number | null>(null), marked = p.markers.length + p.tempo.length > 0;
  const addMark = () => api.update((prev) => placeMarker(prev, engine.tick));
  const addTempo = () => {
    const tick = Math.round(engine.tick);
    if (!tick) { editTempo(); toast('This is the tempo from the start. Put the playhead where the tempo should change.'); return; }
    setMark(p.tempo.find((t) => t.tick === tick)?.id ?? tick);
  };

  // ---------- commands ----------
  const channel = channels.find((c) => c.id === selectedId), several = chosen.ids.length > 1, kind = chosen.ids.some((id) => p.buses.some((b) => b.id === id)) ? 'channel' : 'track', them = several ? `${chosen.ids.length} ${kind}s` : channel ? `${p.buses.some((b) => b.id === channel.id) ? 'bus' : channel.kind === 'stack' ? 'folder' : 'track'}: ${channel.name}` : 'track';
  /** Freezing an empty track only says that it is empty. */
  const plays = (id: string) => isFrozen(p, id) || arrangement.notes.some((n) => n.channel === id) || p.clips.some((c) => c.trackId === id);
  const section = p.sections[active];
  const lastSection = p.sections.length - 1, own = selectedId ? tracks.channelItems(selectedId) : [];
  useCommands([
    { id: 'song.rename', label: 'Rename section', menu: 'Song', group: 'section', keys: ['F2'], run: () => { reveal(active); setRenamingSection(true); } },
    { id: 'song.length', label: 'Length, metre and key…', menu: 'Song', group: 'section', run: () => setLengthOf(active) },
    { id: 'song.repeat', label: 'Repeat section once more', menu: 'Song', group: 'section', keys: ['Alt+R'], enabled: section.repeat < LIMITS.repeat, run: () => sections.repeat(active, 1) },
    { id: 'song.repeatless', label: 'Repeat section once less', menu: 'Song', group: 'section', keys: ['Alt+Shift+R'], enabled: section.repeat > 1, run: () => sections.repeat(active, -1) },
    { id: 'song.left', label: 'Move section earlier', menu: 'Song', group: 'section', keys: ['Alt+ArrowLeft'], enabled: active > 0, run: () => sections.move(active, active - 1) },
    { id: 'song.right', label: 'Move section later', menu: 'Song', group: 'section', keys: ['Alt+ArrowRight'], enabled: active < lastSection, run: () => sections.move(active, active + 1) },
    { id: 'song.delete', label: 'Delete section', menu: 'Song', group: 'section', keys: ['Alt+Backspace'], run: () => sections.remove(active) },
    { id: 'song.mute', label: `Mute ${them}`, menu: 'Song', group: 'track', keys: ['Alt+M'], enabled: !!channel, checked: !!channel?.mute, run: () => { if (channel) tracks.toggle(channel.id, 'mute'); } },
    { id: 'song.solo', label: `Solo ${them}`, menu: 'Song', group: 'track', keys: ['Alt+O'], enabled: !!channel, checked: !!channel?.solo, run: () => { if (channel) tracks.toggle(channel.id, 'solo'); } },
    { id: 'song.trackdelete', label: `Delete ${them}`, menu: 'Song', group: 'track', keys: ['Alt+Shift+Backspace'], enabled: !!channel, run: () => { if (channel) tracks.remove(...together(p, channel.id)); } },
    { id: 'song.trackrename', label: several || !channel ? 'Rename track' : `Rename ${them}`, menu: 'Song', group: 'track', hidden: true, enabled: !!channel && !several, why: several ? 'several are chosen' : 'choose a track first', run: () => { if (channel) { setUi({ mode: 'studio', ...(phone ? { pane: 'arrange' as const } : {}) }); setRenamingTrack(channel.id); } } },
    { id: 'song.trackall', label: 'Select all tracks', menu: 'Song', group: 'track', enabled: seen.length > 0, run: () => chosen.all(seen) },
    { id: 'song.trackshow', label: 'Show hidden tracks', menu: 'Song', group: 'track', enabled: hidden.length > 0, why: 'no track is hidden', run: () => tracks.show(hidden) },
    { id: 'song.marker', label: 'Add marker at the playhead', menu: 'Song', group: 'marks', keys: ['Alt+J'], run: addMark },
    { id: 'song.tempo', label: 'Change tempo at the playhead…', menu: 'Song', group: 'marks', keys: ['Alt+B'], can: () => Math.round(engine.tick) > 0, run: addTempo },
    ...(['bounce', 'freeze'] as const).map((id): Command => { const it = selectedId ? own.find((m) => m.id === id) : undefined; return { id: `song.${id}`, label: it ? `${id === 'freeze' ? (channel && isFrozen(p, channel.id) ? 'Unfreeze track' : 'Freeze track') : it.label}: ${channel?.name ?? 'track'}` : id === 'freeze' ? 'Freeze a track' : 'Bounce a track', menu: 'Song', group: 'track', hidden: true, enabled: !!it && !it.disabled, why: it?.why ?? 'choose a track first', can: () => !!selectedId && plays(selectedId), run: () => it?.run?.() }; }),
    { id: 'play.loopsection', label: 'Loop this section', menu: 'Playback', group: 'loop', keys: ['Alt+L'], run: () => loopSection(active) },
    { id: 'play.loopstart', label: 'Start the loop at the playhead', menu: 'Playback', group: 'loop', hidden: true, run: () => loopFrom(Math.round(engine.tick)) },
    { id: 'play.loopend', label: 'End the loop at the playhead', menu: 'Playback', group: 'loop', hidden: true, run: () => loopTo(Math.round(engine.tick)) },
    { id: 'play.loopclear', label: 'Clear loop region', menu: 'Playback', group: 'loop', keys: ['Alt+Shift+L'], enabled: !!loop, run: () => setUi({ loopRegion: null }) },
    ...takes.commands,
    { id: 'view.panenext', label: 'Go to the next part of the window', menu: 'View', group: 'panes', keys: ['F6'], hidden: true, run: () => nextPane(1) },
    { id: 'view.paneprevious', label: 'Go to the previous part of the window', menu: 'View', group: 'panes', keys: ['Shift+F6'], hidden: true, run: () => nextPane(-1) },
    { id: 'view.snap', label: 'Snap to the grid', menu: 'View', group: 'zoom', hidden: true, checked: snap !== 'off', run: () => setArrange({ snap: snap === 'off' ? 'smart' : 'off' }) },
    { id: 'view.zoomin', label: 'Zoom arrangement in', menu: 'View', group: 'zoom', keys: ['Alt+X'], repeat: true, run: () => zoomBy(1.35) },
    { id: 'view.zoomout', label: 'Zoom arrangement out', menu: 'View', group: 'zoom', keys: ['Alt+C'], repeat: true, run: () => zoomBy(1 / 1.35) },
    { id: 'view.zoomfit', label: 'Fit song', menu: 'View', group: 'zoom', keys: ['Alt+Z'], checked: mode === 'fit', run: () => setArrange({ zoom: 'fit' }) },
    { id: 'view.automation', label: 'Show automation', menu: 'View', group: 'tracks', keys: ['Alt+A'], checked: automation, run: () => setArrange({ automation: !automation }) },
    { id: 'view.tall', label: 'Taller tracks', menu: 'View', group: 'tracks', keys: ['Alt+H'], checked: tall, run: () => setArrange({ tall: !tall }) },
    { id: 'view.follow', label: 'Follow the playhead', menu: 'View', group: 'zoom', keys: ['Alt+F'], checked: follow, run: () => setArrange({ follow: !follow }) },
  ]);

  // The open editor uses some of the same keys, and goes first while the timeline does not have the focus.
  useCommands(clips.commands, true);

  const snapItems: MenuItem[] = [
    ...SNAPS.map((s) => ({ id: s.id, label: s.label, checked: snap === s.id, run: () => setArrange({ snap: s.id }) })),
    { id: 'relative', label: 'Keep the distance from the grid', checked: relative, rule: true, run: () => setArrange({ relative: !relative }) },
    { id: 'cross', label: 'Crossfade where recordings overlap', checked: cross, run: () => setArrange({ cross: !cross }) },
  ];
  const toolItems: MenuItem[] = [
    { id: 'move', label: 'Drag moves regions', checked: tool === 'move', rule: true, run: () => setArrange({ tool: 'move' }) },
    { id: 'select', label: 'Drag selects with a rectangle', checked: tool === 'select', run: () => setArrange({ tool: 'select' }) },
    { id: 'slip', label: 'Drag slips the sound inside a region', checked: tool === 'slip', run: () => setArrange({ tool: 'slip' }) },
  ];
  const snapName = SNAPS.find((s) => s.id === snap)!;
  // Clicking the ruler to place the playhead must not take the focus from the timeline, or pasting there would go elsewhere.
  const keepFocus = (e: PointerEvent) => { const lanes = document.activeElement; if (lanes instanceof HTMLElement && lanes.matches('.arr-lanes') && !(e.target as Element).closest('button, input')) requestAnimationFrame(() => { if (document.activeElement === document.body) lanes.focus({ preventScroll: true }); }); };

  const addButton = <MenuButton className="arr-add" label="Add track" title={tracks.full ? `A song can have ${LIMITS.tracks} tracks` : 'Add track'} items={tracks.addItems()}><IconPlus size={14} />{!phone && <span>Track</span>}</MenuButton>;
  return (
    <div className="arr" data-phone={phone || undefined} data-compact={compact || undefined} data-marks={marked || undefined} style={{ '--arr-head': `${headW}px`, '--row': `${rowH}px` } as CSSProperties}>
      <div className="arr-scroll" ref={scroller} onScroll={readScroll} data-testid="arrange-scroll" data-dropping={drop.over || undefined} {...drop.handlers}>
        <div className="arr-canvas" style={{ width: headW + width }}>
          <div className="arr-corner">
            {phone ? (
              <>
                {addButton}
                <MenuButton label="Arrangement view" items={[
                  { id: 'in', label: 'Zoom in', run: () => zoomBy(1.6) }, { id: 'out', label: 'Zoom out', run: () => zoomBy(1 / 1.6) },
                  { id: 'fit', label: 'Fit song', checked: mode === 'fit', run: () => setArrange({ zoom: 'fit' }) },
                  ...(!studio && snap !== 'smart' ? [{ id: 'snap', label: 'Snap to the grid', items: snapItems }] : []),
                  ...(studio ? [
                    { id: 'follow', label: 'Follow the playhead', checked: follow, run: () => setArrange({ follow: !follow }), rule: true },
                    { id: 'automation', label: 'Show automation', checked: automation, run: () => setArrange({ automation: !automation }) },
                    ...(advanced ? [{ id: 'tall', label: 'Taller tracks', checked: tall, run: () => setArrange({ tall: !tall }) }] : []),
                    { id: 'snap', label: 'Snap to the grid', items: snapItems }, { id: 'tool', label: 'What dragging does', items: toolItems.map((x) => ({ ...x, rule: false })) },
                  ] : []),
                  { id: 'loop', label: 'Loop this section', run: () => loopSection(active) },
                  { id: 'clear', label: 'Clear loop region', disabled: !loop, hint: loop ? undefined : 'No loop set', run: () => setUi({ loopRegion: null }) },
                ]}><IconMore size={18} /></MenuButton>
              </>
            ) : (
              <>
                <span className="arr-corner-start">{addButton}{hidden.length > 0 && <MenuButton className="arr-hidden" label={`${hidden.length} hidden ${hidden.length === 1 ? 'track' : 'tracks'}`} title="Tracks that play without being shown" items={tracks.hiddenItems()}>{hidden.length} hidden</MenuButton>}</span>
                {/* A choice made with more controls still holds with few, so it can be seen and changed there. */}
                {(studio || snap !== 'smart') && <MenuButton className="arr-snap" label={`Snap: ${snapName.label}`} title="What dragging sticks to, and what it does" items={studio ? [...snapItems, ...toolItems] : snapItems}>{snapName.short}</MenuButton>}
                {studio && <><button type="button" className="icon-btn automation" aria-pressed={automation} aria-label="Show automation" title="Show automation" onClick={() => setArrange({ automation: !automation })}><IconAutomation size={15} /></button>
                <button type="button" className="icon-btn" aria-pressed={follow} aria-label="Follow the playhead" title="Follow the playhead" onClick={() => setArrange({ follow: !follow })}><IconFollow size={15} /></button></>}
                <span className="arr-zoom" role="group" aria-label="Zoom">
                  <button type="button" className="icon-btn" aria-label="Zoom out" title="Zoom out" onClick={() => zoomBy(1 / 1.35)}><IconMinus size={13} /></button>
                  <button type="button" className="arr-fit" aria-pressed={mode === 'fit'} title="Fit the whole song" onClick={() => setArrange({ zoom: 'fit' })}>Fit</button>
                  <button type="button" className="icon-btn" aria-label="Zoom in" title="Zoom in. Pinch, or hold Ctrl or Cmd and scroll" onClick={() => zoomBy(1.35)}><IconPlus size={13} /></button>
                </span>
              </>
            )}
          </div>
          <div className="arr-top" onPointerDown={keepFocus}>
            <Ruler metres={metres} grid={grid} total={total} ppt={ppt} zoom={zoom} span={span} edges={edges} loop={loop} loopOn={pb.loop} onLoop={setLoop} onSeek={onSeek} onMenu={(at, tick) => setRulerMenu({ at, tick })}
              onToggleLoop={() => api.update((prev) => updatePlayback(prev, { loop: !prev.playback.loop }))} />
            {marked && <MarksLane ppt={ppt} span={span} metres={metres} grid={grid} onSeek={(t) => onSeek(t, true)} onEdit={setMark} />}
            <SectionLane blocks={blocks} names={p.sections.map((s) => s.name)} active={active} ppt={ppt} span={span} total={total} actions={sections} compact={compact}
              renaming={renamingSection} onRename={setRenamingSection} onLength={setLengthOf} onLoop={loopSection} onOpen={(i) => { sections.select(i); showEditor('chords'); }} />
          </div>
          <div className="arr-heads" role="group" aria-label="Track heads. Arrow keys go through their controls" ref={heads} style={{ height }} onPointerMove={onTrackMove} onPointerUp={onTrackUp} onPointerCancel={() => { trackDrag.current = null; setTrackDrop(null); }}>
            {channels.map((c) => (c.kind === 'stack' ? (
              <StackHeader key={c.id} channel={c} selected={channels[selectedRow]?.id === c.id || (chosen.ids.length > 0 && c.members!.every(chosen.has))} compact={compact} renaming={renamingTrack === c.id} dragging={trackDrop?.stack === c.id} target={!!trackDrop?.to.onto && trackDrop.to.stack === c.id} onRename={setRenamingTrack} actions={tracks} chosen={chosen} onDragStart={onTrackDown} />
            ) : c.kind === 'take' ? <TakeHeader key={c.id} channel={c} phone={phone} takes={takes} /> : lines ? <AutomationHead key={c.id} channel={c} selected={c.id === selectedId} target={lines.get(c.id)!.target.id} targets={lines.get(c.id)!.all} /> : (
              <TrackHeader key={c.id} channel={c} selected={c.id === selectedId} compact={compact} renaming={renamingTrack === c.id} dragging={!!trackDrop?.ids.includes(c.id)} folder={c.stack && channels.find((x) => x.id === c.stack)?.colour} onRename={setRenamingTrack} actions={tracks} chosen={chosen} onDragStart={onTrackDown} />
            )))}
            {trackDrop && !trackDrop.to.onto && <i className={`arr-track-drop ${trackDrop.to.stack ? 'inside' : ''}`} style={{ top: trackDrop.to.line * rowH }} />}
            {phone && hidden.length > 0 && <MenuButton className="arr-hidden foot" label={`${hidden.length} hidden ${hidden.length === 1 ? 'track' : 'tracks'}`} items={tracks.hiddenItems()}>{hidden.length} hidden</MenuButton>}
          </div>
          <Lanes lines={lines} arrangement={arrangement} channels={channels} rows={rows} rowH={rowH} ppt={ppt} zoom={zoom} span={span} width={width} snapping={grid} active={active} selectedId={selectedId} selectedRow={selectedRow} chosen={chosen} edges={edges} clipActions={clips} takes={takes} onClipMenu={(at, part) => setClipMenu({ at, part })} onSelect={sections.select} />
          <div className="arr-playhead" ref={head} aria-hidden data-testid="playhead" />
          {loop && pb.loop && [loop.start, loop.end].map((t, i) => <i key={i} className="arr-loop-line" style={{ left: headW + t * ppt, height }} />)}
        </div>
      </div>
      {nothing && !automation && <StartPanel starts={tracks.starts()} drop={drop.handlers} />}
      {!nothing && !channels.length && <div className="arr-start"><h2>All tracks are hidden</h2><button type="button" className="btn" onClick={() => tracks.show(hidden)}>Show them</button></div>}
      {chosen.ids.length > 0 && (
        <div className="arr-chosen" role="group" aria-label="Chosen tracks">
          <span role="status">{chosen.ids.length} {chosen.ids.length === 1 ? kind : `${kind}s`}</span>
          <MenuButton className="btn" label="What to do with the chosen tracks" title="Mute, colour, folder, duplicate, delete" items={tracks.manyItems(chosen.ids)}>Actions</MenuButton>
          <button type="button" className="btn ghost" onClick={chosen.clear}>Done</button>
        </div>
      )}
      {!chosen.ids.length && (tool !== 'move' || clips.chosen.size > (coarse ? 0 : 1)) && (
        <div className="arr-chosen" role="group" aria-label="Chosen regions">
          <span role="status">{clips.chosen.size > 1 ? `${clips.chosen.size} regions` : tool === 'slip' ? 'Drag a recording to move its sound' : tool === 'select' ? (coarse ? 'Tap regions to choose them' : 'Drag over regions to choose them') : clips.name}</span>
          {clips.chosen.size > 0 && <MenuButton className="btn" label="What to do with the chosen regions" title="Copy, move, join, delete" items={clips.items()}>Actions</MenuButton>}
          {coarse && tool === 'move' && <button type="button" className="btn" title="Tap other regions to add them" onClick={() => setArrange({ tool: 'select' })}>Select more</button>}
          <button type="button" className="btn ghost" onClick={() => { setUi({ clipIds: new Set() }); setArrange({ tool: 'move' }); }}>Done</button>
        </div>
      )}
      <MarkDialog mark={mark} onClose={() => setMark(null)} />
      {clipMenu && <MenuPopup items={clipMenu.part ? partItems(clipMenu.part) : clips.items()} anchor={clipMenu.at} label="Region" onClose={() => setClipMenu(null)} />}
      {rulerMenu && <MenuPopup items={rulerItems(rulerMenu.tick)} anchor={rulerMenu.at} label="Bar numbers" onClose={() => setRulerMenu(null)} />}
      {(clips.busy || takes.busy) && <p className="arr-busy" role="status">{clips.busy ?? 'Putting the takes together'}</p>}
      {drop.over && <p className="arr-busy" aria-hidden>Drop to add {drop.track ? `to ${drop.track}` : 'a new audio track'}</p>}
      <SectionDialog index={lengthOf} onClose={closeLength} />
    </div>
  );
}
