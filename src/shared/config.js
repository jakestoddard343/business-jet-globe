// Defaults. URL params and saved settings override the user-facing ones in main.js.
export const config = {
  apiBase: '',                      // same origin: api/v2.js relays adsb.lol's /v2 (see vercel.json)
  refreshMs: 10_000,
  staleAfterMs: 90_000,
  trailPoints: 100,                 // ~17 min at 10s polls; the fleet is large, so trails stay short
  spinSpeed: 0.35,                   // globe.gl autoRotateSpeed units; 0 stops
  spinSpeedMax: 3,
  resumeSpinAfterMs: 6_000,
  theme: 'dark',
};
