// Aircraft photos from planespotters.net's public API (free, CORS-enabled, credit required).
// Looks up by ICAO hex first, then by registration. Results are cached per aircraft.
const API = 'https://api.planespotters.net/pub/photos';
const cache = new Map();

/** @returns {Promise<{src:string, width:number, height:number, link:string, photographer:string}|null>} */
export function photoFor(hex, registration) {
  const key = `${hex}|${registration || ''}`;
  if (!cache.has(key)) {
    const p = lookup(`hex/${encodeURIComponent(hex)}`)
      .then((r) => r || (registration ? lookup(`reg/${encodeURIComponent(registration)}`) : null))
      .catch(() => null);
    cache.set(key, p);
    if (cache.size > 300) cache.delete(cache.keys().next().value);
  }
  return cache.get(key);
}

async function lookup(path) {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), 8000);
  try {
    const res = await fetch(`${API}/${path}`, { signal: ctrl.signal });
    if (!res.ok) return null;
    const p = (await res.json())?.photos?.[0];
    const img = p?.thumbnail_large || p?.thumbnail;
    if (!img?.src) return null;
    return {
      src: img.src,
      width: img.size?.width || 0,
      height: img.size?.height || 0,
      link: p.link || 'https://www.planespotters.net',
      photographer: p.photographer || 'Unknown',
    };
  } finally {
    clearTimeout(t);
  }
}
