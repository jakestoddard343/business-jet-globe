// Options for the globe's look and aircraft markers. The UI reads these to build its
// selectors and writes the chosen ids to the store (`globeStyle`, `markerStyle`, `markerSize`).

export const GLOBE_STYLES = [
  { id: 'dots',      label: 'Dots',  hint: 'Land as blue dots' },
  { id: 'vector',    label: 'Solid', hint: 'Solid land with country borders, crisp at any zoom' },
  { id: 'satellite', label: 'Satellite',   hint: 'NASA Blue Marble imagery with terrain relief' },
  { id: 'night',     label: 'Night lights', hint: 'NASA city lights at night' },
  { id: 'wireframe', label: 'Wireframe',  hint: 'Glowing coastlines, borders and a lat/long grid' },
  { id: 'glass',     label: 'Glass',      hint: 'A see-through globe that shows the far side' },
];

export const MARKER_STYLES = [
  { id: 'icon',     label: 'Aircraft' },
  { id: 'model',    label: '3D' },
  { id: 'triangle', label: 'Triangles' },
  { id: 'dot',      label: 'Dots' },
];

/** Multiplier on the base on-screen marker size. */
export const MARKER_SIZE = { min: 0.6, max: 2, step: 0.1, default: 1 };

export const DEFAULT_GLOBE_STYLE = 'dots';
export const DEFAULT_MARKER_STYLE = 'icon';
