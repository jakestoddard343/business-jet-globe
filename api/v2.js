// Relay for adsb.lol's /v2 API, which sends no CORS headers, as a Vercel Edge Function on the
// same origin as the site. vercel.json rewrites /v2/* here; the CDN caches each response for 5s.
export const config = { runtime: 'edge' };

const CORS = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Methods': 'GET, OPTIONS' };

export default async function handler(req) {
  if (req.method === 'OPTIONS') return new Response(null, { headers: CORS });
  const url = new URL(req.url);
  const path = url.searchParams.get('path') || '';
  if (req.method !== 'GET' || !/^[A-Za-z0-9/,_.-]+$/.test(path)) {
    return new Response('not found', { status: 404, headers: CORS });
  }
  const up = await fetch(`https://api.adsb.lol/v2/${path}`, {
    headers: { 'User-Agent': 'business-jet-globe (vercel relay)' },
  });
  return new Response(up.body, {
    status: up.status,
    headers: {
      ...CORS,
      'Content-Type': up.headers.get('Content-Type') || 'application/json',
      'Cache-Control': 'public, s-maxage=5, stale-while-revalidate=10',
    },
  });
}
