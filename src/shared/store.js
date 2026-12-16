// Minimal reactive store shared by every module. See CONTRACT.md for the keys.
import { familyById } from './models.js';

export function createStore(initial) {
  let state = { ...initial };
  const subs = new Set();
  return {
    get: () => state,
    set(partial) {
      const changed = Object.keys(partial).filter(k => partial[k] !== state[k]);
      if (!changed.length) return;
      state = { ...state, ...partial };
      for (const s of subs) {
        if (!s.keys || s.keys.some(k => changed.includes(k))) s.fn(state, changed);
      }
    },
    subscribe(fn, keys) {
      const s = { fn, keys };
      subs.add(s);
      return () => subs.delete(s);
    },
  };
}

/** Resolved theme colours for WebGL materials, which can't use CSS variables directly. */
export function getThemeColors() {
  const cs = getComputedStyle(document.documentElement);
  const read = name => cs.getPropertyValue(name).trim();
  const names = ['--brand', '--brand-bright', '--brand-glow', '--bg', '--text', '--text-muted', '--accent', '--globe-ocean', '--globe-land', '--globe-atmosphere', '--trail', '--trail-start', '--trail-end', '--trail-lilac', '--deep-blue', '--danger'];
  const out = Object.fromEntries(names.map(n => [n.slice(2), read(n)]));
  out.family = id => read(familyById(id)?.color ?? '--accent');
  return out;
}
