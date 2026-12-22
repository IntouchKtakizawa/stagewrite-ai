/** Whether to skip movement made by script: asked for by the system, or in Settings. */
export const prefersCalm = () => document.documentElement.dataset.motion === 'reduced' || matchMedia('(prefers-reduced-motion: reduce)').matches;
