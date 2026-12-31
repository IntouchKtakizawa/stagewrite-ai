import type { SVGProps } from 'react';

const base = { width: 18, height: 18, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', strokeWidth: 1.6, strokeLinecap: 'round', strokeLinejoin: 'round', 'aria-hidden': true } satisfies SVGProps<SVGSVGElement>;

export const IconQuantise = () => <svg {...base}><path d="M5 4v16M12 4v16M19 4v16" opacity=".5" /><path d="M5 8h5M12 13h5M5 18h5" strokeWidth="3" /></svg>;
export const IconScaleRows = () => <svg {...base}><path d="M4 5h16M4 12h16M4 19h16" /><path d="M4 8.500h16M4 15.500h16" strokeWidth="3" opacity=".4" /></svg>;
export const IconGhosts = () => <svg {...base}><rect x="3" y="6" width="11" height="5" rx="1" /><rect x="10" y="13" width="11" height="5" rx="1" fill="currentColor" stroke="none" opacity=".45" /></svg>;
export const IconVelocity = () => <svg {...base}><path d="M5 20V9M10 20V5M15 20v-7M20 20v-4" /><path d="M5 9h2M10 5h2M15 13h2M20 16h1.500" /></svg>;
export const IconBend = () => <svg {...base}><path d="M3 17c5 0 4-10 9-10s4 10 9 10" /></svg>;
export const IconFollow = () => <svg {...base}><path d="M8 4v16" /><path d="M12 12h8M17 8.500l3.500 3.500-3.500 3.500" /></svg>;
export const IconZoomIn = () => <svg {...base}><circle cx="11" cy="11" r="6.500" /><path d="M16 16l4.500 4.500M8.500 11h5M11 8.500v5" /></svg>;
export const IconZoomOut = () => <svg {...base}><circle cx="11" cy="11" r="6.500" /><path d="M16 16l4.500 4.500M8.500 11h5" /></svg>;
export const IconRowsTaller = () => <svg {...base}><path d="M12 3v18M8.500 6.500L12 3l3.500 3.500M8.500 17.500L12 21l3.500-3.500" /></svg>;
export const IconRowsShorter = () => <svg {...base}><path d="M12 3v6M8.500 5.500L12 9l3.500-3.500M12 21v-6M8.500 18.500L12 15l3.500 3.500" /></svg>;
export const IconFit = () => <svg {...base}><path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5" /></svg>;
export const IconMidi = () => <svg {...base}><rect x="3" y="6" width="18" height="12" rx="1.500" /><path d="M8 6v7M12 6v7M16 6v7" strokeWidth="2.400" /><path d="M8 13v5M12 13v5M16 13v5" strokeWidth="1" /></svg>;
export const IconRecord = () => <svg {...base}><circle cx="12" cy="12" r="6" fill="currentColor" stroke="none" /></svg>;
