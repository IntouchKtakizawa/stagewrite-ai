import type { SVGProps } from 'react';

type P = SVGProps<SVGSVGElement> & { size?: number };
const base = ({ size = 20, ...rest }: P) => ({
  width: size, height: size, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor',
  strokeWidth: 1.6, strokeLinecap: 'round' as const, strokeLinejoin: 'round' as const, 'aria-hidden': true, ...rest,
});

export const IconPlay = (p: P) => <svg {...base(p)}><path d="M7 4.5v15l12.5-7.5z" fill="currentColor" stroke="none" /></svg>;
export const IconStop = (p: P) => <svg {...base(p)}><rect x="6" y="6" width="12" height="12" rx="2.5" fill="currentColor" stroke="none" /></svg>;
export const IconSpark = (p: P) => <svg {...base(p)}><path d="M12 3l1.9 5.1L19 10l-5.1 1.9L12 17l-1.9-5.1L5 10l5.1-1.9z" /><path d="M19 15l.8 2.2L22 18l-2.2.8L19 21l-.8-2.2L16 18l2.2-.8z" /></svg>;
export const IconLock = (p: P) => <svg {...base(p)}><rect x="5" y="11" width="14" height="10" rx="2.5" /><path d="M8 11V8a4 4 0 0 1 8 0v3" /></svg>;
export const IconUnlock = (p: P) => <svg {...base(p)}><rect x="5" y="11" width="14" height="10" rx="2.5" /><path d="M8 11V8a4 4 0 0 1 7.6-1.7" /></svg>;
export const IconPlus = (p: P) => <svg {...base(p)}><path d="M12 5v14M5 12h14" /></svg>;
export const IconMinus = (p: P) => <svg {...base(p)}><path d="M5 12h14" /></svg>;
export const IconUndo = (p: P) => <svg {...base(p)}><path d="M9 14L4 9l5-5" /><path d="M4 9h10.5a5.5 5.5 0 0 1 0 11H11" /></svg>;
export const IconRedo = (p: P) => <svg {...base(p)}><path d="M15 14l5-5-5-5" /><path d="M20 9H9.5a5.5 5.5 0 0 0 0 11H13" /></svg>;
export const IconWrite = (p: P) => <svg {...base(p)}><path d="M9 18V5l11-2v13" /><circle cx="6" cy="18" r="3" /><circle cx="17" cy="16" r="3" /></svg>;
export const IconGenerate = (p: P) => <svg {...base(p)}><rect x="4" y="4" width="16" height="16" rx="2.5" /><path d="M8 15v-3M12 15V8M16 15v-5" /></svg>;
export const IconMaster = (p: P) => <svg {...base(p)}><path d="M4 17a8 8 0 1 1 16 0" /><path d="M12 17l4-5.5" /><path d="M4 20.5h16" /></svg>;
export const IconMixer = (p: P) => <svg {...base(p)}><path d="M5 4v16M12 4v16M19 4v16" /><rect x="3" y="13" width="4" height="3" rx="1" fill="currentColor" /><rect x="10" y="7" width="4" height="3" rx="1" fill="currentColor" /><rect x="17" y="15" width="4" height="3" rx="1" fill="currentColor" /></svg>;
export const IconLearn = (p: P) => <svg {...base(p)}><path d="M3 12c3-6 6-6 9 0s6 6 9 0" /><path d="M3 19h18M3 5h18" opacity=".45" /></svg>;
export const IconTuner = (p: P) => <svg {...base(p)}><path d="M4 18a8 8 0 1 1 16 0" /><path d="M12 18l4-6" /><circle cx="12" cy="18" r="1.4" fill="currentColor" /></svg>;
export const IconLibrary = (p: P) => <svg {...base(p)}><rect x="3" y="4" width="18" height="16" rx="3" /><path d="M3 9h18M8 4v5" /></svg>;
export const IconShare = (p: P) => <svg {...base(p)}><path d="M12 3v12M7 8l5-5 5 5" /><path d="M5 13v5a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-5" /></svg>;
export const IconDownload = (p: P) => <svg {...base(p)}><path d="M12 4v11M7 10l5 5 5-5M5 20h14" /></svg>;
export const IconTrash = (p: P) => <svg {...base(p)}><path d="M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3" /></svg>;
export const IconCopy = (p: P) => <svg {...base(p)}><rect x="8" y="8" width="12" height="12" rx="2.5" /><path d="M16 8V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h2" /></svg>;
export const IconRecord = (p: P) => <svg {...base(p)}><circle cx="12" cy="12" r="6.5" fill="currentColor" /></svg>;
export const IconAudio = (p: P) => <svg {...base(p)}><path d="M3 12h2M7 8v8M11 4v16M15 7v10M19 10v4M21 12h.01" /></svg>;
export const IconSampler = (p: P) => <svg {...base(p)}><rect x="4" y="4" width="7" height="7" rx="1.5" /><rect x="13" y="4" width="7" height="7" rx="1.5" /><rect x="4" y="13" width="7" height="7" rx="1.5" /><rect x="13" y="13" width="7" height="7" rx="1.5" fill="currentColor" /></svg>;
export const IconPlayByHand = (p: P) => <svg {...base(p)}><path d="M9 12V5.5a1.5 1.5 0 0 1 3 0V11V9.5a1.5 1.5 0 0 1 3 0V12a1.5 1.5 0 0 1 3 0v3.5a5 5 0 0 1-5 5h-1.2a5 5 0 0 1-4-2L5 14.5a1.6 1.6 0 0 1 2.5-2L9 14" /></svg>;
export const IconX = (p: P) => <svg {...base(p)}><path d="M6 6l12 12M18 6L6 18" /></svg>;
export const IconDice = (p: P) => <svg {...base(p)}><rect x="4" y="4" width="16" height="16" rx="4" /><circle cx="9" cy="9" r="1.2" fill="currentColor" /><circle cx="15" cy="15" r="1.2" fill="currentColor" /><circle cx="15" cy="9" r="1.2" fill="currentColor" /><circle cx="9" cy="15" r="1.2" fill="currentColor" /></svg>;
export const IconRepeat = (p: P) => <svg {...base(p)}><path d="M17 2l3 3-3 3" /><path d="M4 11V9a4 4 0 0 1 4-4h12M7 22l-3-3 3-3" /><path d="M20 13v2a4 4 0 0 1-4 4H4" /></svg>;
export const IconMetronome = (p: P) => <svg {...base(p)}><path d="M9 3h6l4 18H5z" /><path d="M12 15l5-8" /></svg>;
export const IconSun = (p: P) => <svg {...base(p)}><circle cx="12" cy="12" r="4" /><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4" /></svg>;
export const IconMoon = (p: P) => <svg {...base(p)}><path d="M20 14.5A8 8 0 1 1 9.5 4a6.5 6.5 0 0 0 10.5 10.5z" /></svg>;
export const IconChevron = (p: P) => <svg {...base(p)}><path d="M9 6l6 6-6 6" /></svg>;
export const IconVolume = (p: P) => <svg {...base(p)}><path d="M4 9v6h4l5 4V5L8 9z" /><path d="M16.5 8.5a5 5 0 0 1 0 7" /></svg>;
export const IconFile = (p: P) => <svg {...base(p)}><path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z" /><path d="M14 3v5h5" /></svg>;
export const IconUpload = (p: P) => <svg {...base(p)}><path d="M12 20V9M7 14l5-5 5 5M5 4h14" /></svg>;
export const IconSave = (p: P) => <svg {...base(p)}><path d="M5 3h11l3 3v13a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2z" /><path d="M8 3v5h7V3M8 21v-7h8v7" /></svg>;
export const IconGrip = (p: P) => <svg {...base(p)}><circle cx="9" cy="6" r="1" fill="currentColor" /><circle cx="15" cy="6" r="1" fill="currentColor" /><circle cx="9" cy="12" r="1" fill="currentColor" /><circle cx="15" cy="12" r="1" fill="currentColor" /><circle cx="9" cy="18" r="1" fill="currentColor" /><circle cx="15" cy="18" r="1" fill="currentColor" /></svg>;
export const IconArrowLeft = (p: P) => <svg {...base(p)}><path d="M15 6l-6 6 6 6" /></svg>;
export const IconMic = (p: P) => <svg {...base(p)}><rect x="9" y="3" width="6" height="11" rx="3" /><path d="M5 11a7 7 0 0 0 14 0M12 18v3" /></svg>;
export const IconSettings = (p: P) => <svg {...base(p)}><circle cx="12" cy="12" r="3" /><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z" /></svg>;
export const IconAuto = (p: P) => <svg {...base(p)}><circle cx="12" cy="12" r="8" /><path d="M12 4a8 8 0 0 1 0 16z" fill="currentColor" stroke="none" /></svg>;
export const IconToStart = (p: P) => <svg {...base(p)}><path d="M6 5v14" /><path d="M19 5.5v13L9 12z" fill="currentColor" stroke="none" /></svg>;
export const IconLoop = (p: P) => <svg {...base(p)}><path d="M17 3l3 3-3 3" /><path d="M20 6H8a4 4 0 0 0-4 4v1M7 21l-3-3 3-3" /><path d="M4 18h12a4 4 0 0 0 4-4v-1" /></svg>;
export const IconPiano = (p: P) => <svg {...base(p)}><rect x="3" y="4" width="18" height="16" rx="1.5" /><path d="M9 4v16M15 4v16" /><path d="M7 4h4v9H7zM13 4h4v9h-4z" fill="currentColor" stroke="none" /></svg>;
export const IconScore = (p: P) => <svg {...base(p)}><path d="M3 6h18M3 10h18M3 14h18M3 18h18" strokeWidth="1" /><ellipse cx="10" cy="15.8" rx="2.7" ry="2" transform="rotate(-20 10 15.8)" fill="currentColor" stroke="none" /><path d="M12.6 15V4.5" /></svg>;
export const IconArrange = (p: P) => <svg {...base(p)}><rect x="3" y="5" width="9" height="4" rx="1" /><rect x="8" y="10.5" width="13" height="4" rx="1" /><rect x="3" y="16" width="7" height="4" rx="1" /></svg>;
export const IconDrums = (p: P) => <svg {...base(p)}><ellipse cx="12" cy="9" rx="8" ry="3.5" /><path d="M4 9v7c0 1.9 3.6 3.5 8 3.5s8-1.6 8-3.5V9" /><path d="M13 8l7-5" /></svg>;
export const IconChords = (p: P) => <svg {...base(p)}><rect x="3" y="5" width="8" height="6" rx="1" /><rect x="13" y="5" width="8" height="6" rx="1" /><rect x="3" y="13" width="8" height="6" rx="1" /><rect x="13" y="13" width="8" height="6" rx="1" /></svg>;
export const IconLyrics = (p: P) => <svg {...base(p)}><path d="M4 6h16M4 11h11M4 16h14M4 21h7" /></svg>;
export const IconPanel = (p: P) => <svg {...base(p)}><rect x="3" y="4" width="18" height="16" rx="1.5" /><path d="M15 4v16" /></svg>;
export const IconInspector = (p: P) => <svg {...base(p)}><path d="M4 7h9M17 7h3M4 17h3M11 17h9" /><circle cx="15" cy="7" r="2" /><circle cx="9" cy="17" r="2" /></svg>;
export const IconMenu = (p: P) => <svg {...base(p)}><path d="M4 7h16M4 12h16M4 17h16" /></svg>;
export const IconMore = (p: P) => <svg {...base(p)}><circle cx="5" cy="12" r="1.3" fill="currentColor" /><circle cx="12" cy="12" r="1.3" fill="currentColor" /><circle cx="19" cy="12" r="1.3" fill="currentColor" /></svg>;
export const IconFolder = (p: P) => <svg {...base(p)}><path d="M3 6a1.5 1.5 0 0 1 1.5-1.5H9l2 2.5h8.5A1.5 1.5 0 0 1 21 8.500v9a1.500 1.500 0 0 1-1.500 1.500h-15A1.500 1.500 0 0 1 3 17.500z" /></svg>;
export const IconStar = ({ filled, ...p }: P & { filled?: boolean }) => <svg {...base(p)}><path d="M12 3.500l2.600 5.400 5.900.800-4.300 4.100 1 5.900-5.200-2.800-5.200 2.800 1-5.900L3.500 9.700l5.900-.800z" fill={filled ? 'currentColor' : 'none'} /></svg>;
export const IconSearch = (p: P) => <svg {...base(p)}><circle cx="11" cy="11" r="6.500" /><path d="M16 16l4.500 4.500" /></svg>;
export const IconPencil = (p: P) => <svg {...base(p)}><path d="M4 20l1-4.500L16.500 4l3.500 3.500L8.500 19z" /><path d="M14 6.500l3.500 3.500" /></svg>;
export const IconPointer = (p: P) => <svg {...base(p)}><path d="M6 3.500l12.500 9-5.700.900-2.900 5.200z" /></svg>;
export const IconMagnet = (p: P) => <svg {...base(p)}><path d="M6 4v8a6 6 0 0 0 12 0V4h-4v8a2 2 0 0 1-4 0V4z" /><path d="M6 8h4M14 8h4" /></svg>;
export const IconHistory = (p: P) => <svg {...base(p)}><path d="M4 12a8 8 0 1 0 2.500-5.800L4 8.500" /><path d="M4 4v4.500h4.500M12 8v4.500l3 2" /></svg>;
export const IconCompose = (p: P) => <svg {...base(p)}><path d="M4 18c3 0 3-9 6-9s2 5 4.500 5S18 6 20.500 6" /><circle cx="4" cy="18" r="1.300" fill="currentColor" /><circle cx="20.500" cy="6" r="1.300" fill="currentColor" /></svg>;
export const IconAutomation = (p: P) => <svg {...base(p)}><path d="M5.500 15.500l4.500-7 4.500 5 4-6.500" /><circle cx="4.500" cy="17" r="1.700" /><circle cx="19.500" cy="5.500" r="1.700" /></svg>;
export const IconFollow = (p: P) => <svg {...base(p)}><path d="M7 4v16M3.500 4h7" /><path d="M11.500 12H20M16.500 8.500L20 12l-3.500 3.500" /></svg>;

export const IconLogo = (p: P) => (
  <svg {...base(p)} viewBox="0 0 32 32" stroke="none">
    <rect x="1" y="1" width="30" height="30" rx="6" fill="var(--accent)" />
    <path d="M4 12.5h24M4 16.5h24M4 20.5h24" stroke="var(--accent-ink)" strokeOpacity=".35" strokeWidth="1" />
    <ellipse cx="12.2" cy="21.6" rx="3.6" ry="2.7" transform="rotate(-22 12.2 21.6)" fill="var(--accent-ink)" />
    <path d="M15.2 21V7.5c3 .6 5.6 2.6 6.4 5.6" stroke="var(--accent-ink)" strokeWidth="2.2" fill="none" strokeLinecap="round" />
  </svg>
);
