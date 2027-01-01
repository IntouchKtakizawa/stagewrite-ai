import type { PanelId } from '../store';

/** Which part a panel was opened for. */
export const panelPart = (sectionId: string, trackId: string) => `${sectionId}/${trackId}`;

/** The button a panel belongs under. On a narrow screen that is the last menu. */
export function anchorOf(root: HTMLElement, id: PanelId): DOMRect {
  const el = root.querySelector(`[data-panel~="${id}"]`) ?? root.querySelector('[data-panel~="more"]') ?? root;
  return el.getBoundingClientRect();
}

/** Tools with settings, in the order of the menu. */
export type ToolId = Extract<PanelId, 'strum' | 'chop' | 'arpeggiate' | 'flam' | 'humanise'>;
export const TOOLS: { id: ToolId; label: string }[] = [
  { id: 'strum', label: 'Strum' }, { id: 'chop', label: 'Chop' }, { id: 'arpeggiate', label: 'Arpeggiate' }, { id: 'flam', label: 'Flam' }, { id: 'humanise', label: 'Humanise' },
];
