// The on-screen keyboard covers the page without resizing it. Give its height to the layout, so the
// field being typed in can scroll into the space that is left.

/** Pixels hidden by a keyboard. Zooming in also shrinks the visual viewport, and browser bars change it a little; neither is a keyboard. */
export const keyboardHeight = (inner: number, visual: number, scale: number) => (scale > 1.05 || inner - visual < 120 ? 0 : Math.round(inner - visual));

const isField = (el: Element | null) => !!el?.matches('input, textarea, select, [contenteditable="true"]');

export function watchKeyboard() {
  const vv = window.visualViewport;
  if (!vv) return;
  const root = document.documentElement;
  let was = 0;
  const update = () => {
    const h = keyboardHeight(window.innerHeight, vv.height, vv.scale);
    if (h === was) return;
    was = h;
    root.style.setProperty('--keyboard', `${h}px`);
    root.classList.toggle('keyboard-open', h > 0);
    const el = document.activeElement;
    if (h > 0 && isField(el)) requestAnimationFrame(() => el!.scrollIntoView({ block: 'nearest' }));
  };
  vv.addEventListener('resize', update);
  update();
}
