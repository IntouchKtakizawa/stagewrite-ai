/** Put the cursor in a field that may only be coming up now. A dialog that closes gives the focus back first. */
export function focusOn(selector: string, tries = 30) {
  requestAnimationFrame(() => {
    const el = document.querySelector<HTMLElement>(selector);
    if (!el) { if (tries) focusOn(selector, tries - 1); return; }
    el.scrollIntoView({ block: 'nearest' });
    el.focus();
    // The field writes its number out again when it gets the focus, which would undo a selection made now.
    if (el instanceof HTMLInputElement) requestAnimationFrame(() => { if (document.activeElement === el) el.select(); });
  });
}
/** The tempo of the song, in the bar at the top. */
export const editTempo = () => focusOn('.transport input[aria-label="Tempo"]');
