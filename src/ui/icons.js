// Small UI glyphs (stroke icons, 24×24, currentColor). Aircraft silhouettes live in assets/icons/.
const svg = (body, extra = '') =>
  `<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"${extra}>${body}</svg>`;

export const ICONS = {
  pause: svg('<rect x="7" y="5.5" width="3" height="13" rx="1" fill="currentColor" stroke="none"/><rect x="14" y="5.5" width="3" height="13" rx="1" fill="currentColor" stroke="none"/>'),
  play: svg('<path d="M8 5.5v13l10.5-6.5z" fill="currentColor" stroke="none"/>'),
  close: svg('<path d="M6 6l12 12M18 6L6 18"/>'),
  chevronUp: svg('<path d="M6 15l6-6 6 6"/>'),
  sliders: svg('<path d="M4 7h10M18 7h2M4 17h2M10 17h10"/><circle cx="16" cy="7" r="2"/><circle cx="8" cy="17" r="2"/>'),
  trail: svg('<path d="M3 18c4-1 5-7 9-8s5.5 2 9-3" stroke-dasharray="2.2 2.6"/><circle cx="20.5" cy="7" r="1.8" fill="currentColor" stroke="none"/>'),
  airport: svg('<path d="M12 3l7 9-7 9-7-9z"/><circle cx="12" cy="12" r="1.8" fill="currentColor" stroke="none"/>'),
  layers: svg('<path d="M12 3.5l8.5 4.5-8.5 4.5L3.5 8z"/><path d="M3.5 12l8.5 4.5 8.5-4.5"/><path d="M3.5 16l8.5 4.5 8.5-4.5"/>'),
  target: svg('<circle cx="12" cy="12" r="7.5"/><circle cx="12" cy="12" r="2" fill="currentColor" stroke="none"/><path d="M12 1.5v4M12 18.5v4M1.5 12h4M18.5 12h4"/>'),
  globe: svg('<circle cx="12" cy="12" r="8.5"/><path d="M3.5 12h17M12 3.5c2.6 2.4 3.8 5.2 3.8 8.5s-1.2 6.1-3.8 8.5c-2.6-2.4-3.8-5.2-3.8-8.5S9.4 5.9 12 3.5z"/>'),
  moon: svg('<path d="M20 14.5A8 8 0 1 1 9.5 4a6.5 6.5 0 0 0 10.5 10.5z"/>', ' class="eg-i-moon"'),
  sun: svg('<circle cx="12" cy="12" r="4"/><path d="M12 2.5v2M12 19.5v2M2.5 12h2M19.5 12h2M5.3 5.3l1.4 1.4M17.3 17.3l1.4 1.4M5.3 18.7l1.4-1.4M17.3 6.7l1.4-1.4"/>', ' class="eg-i-sun"'),
  arrow: svg('<path d="M12 19V5M6 11l6-6 6 6"/>', ' class="eg-i-arrow"'),
  external: svg('<path d="M14 5h5v5M19 5l-8 8M17 14v4a1 1 0 0 1-1 1H6a1 1 0 0 1-1-1V8a1 1 0 0 1 1-1h4"/>'),
  plane: svg('<path d="M12 2.5c.9 0 1.4 1 1.4 2.4v5l7.1 4.3v1.9l-7.1-2.2v4.3l2.2 1.7v1.6L12 20.6l-3.6.9v-1.6l2.2-1.7v-4.3l-7.1 2.2v-1.9l7.1-4.3v-5c0-1.4.5-2.4 1.4-2.4z" fill="currentColor" stroke="none"/>'),
};
