# Business Jets Live

Every business jet in the air right now, on a spinning 3D globe. Built as an always-on
display and a public website. Static site, no build step, hosted on Vercel.

Covers purpose-built business jets from Textron (Citation, Hawker, Beechjet), Bombardier
(Learjet, Challenger, Global), Gulfstream, Dassault (Falcon), Embraer (Phenom, Praetor,
Legacy), Pilatus, Honda, Cirrus, Eclipse and others: 86 ICAO type codes in 54 models,
organised make → size category → model in [`src/shared/models.js`](src/shared/models.js).
The filter bar follows the same tree: a size row (very light to ultra-long-range) that
works across every make, and a check per make whose chevron opens its sizes and models. Airliners and airliner-based bizliners
(BBJ, ACJ, Lineage) are left out, as is anything adsb.lol flags as military and any jet
on the ground.

Flight data: [adsb.lol](https://adsb.lol), licensed ODbL. Photos: planespotters.net.

## Owner and route

The details panel shows, for the selected jet:

- **From**: the published route's origin when adsb.lol has one, else the airport where the
  current leg began (`api/flight.js` reads the day's trace and picks the nearest
  jet-capable airport from `api/_data/airports.js`, built from OurAirports by
  `scripts/build_airports.py`).
- **To** and **Possible destinations**: the published route's destination when adsb.lol has
  one. Otherwise `destinations()` in `api/flight.js` ranks the airports ahead of the jet by how
  well they fit its heading and the leg flown so far, its descent (once below 24,000 ft), the
  type's range less the distance already flown, a broad prior on trip length, and airport size
  (with a hand-made list of busy business-jet airports). Airports within 60 km of each other
  count as one area. The percentages are a heuristic ranking, not a calibrated forecast.
- **Landing history**: `.github/workflows/history.yml` runs daily and adds the previous day's
  business-jet landings from adsb.lol's public archive (adsblol/globe_history_YYYY) to
  `data/history/` with `scripts/build_history.py`: per jet, the airports it landed at and its
  origin→destination pairs, plus landings per airport for all jets. The destination guesses
  weigh each jet's own habits heavily, and use the per-airport counts in place of the
  hand-made list of busy airports. LADD and privacy-address jets count towards the airport
  totals only. Backfill with "Run workflow" and a number of days.
- **Registered owner**: US-registered jets only, from `data/owners/`, which
  `.github/workflows/owners.yml` rebuilds weekly from the FAA registry. People registered as
  individuals show as "Private owner", and jets on the FAA's LADD list or using a privacy
  address show "Withheld at the owner's request".

## Airports

The **Airports** toggle (or the A key, or `?airports=1`) draws the busy business-jet airports
and every other large airport (`data/airports-map.json`, from `scripts/build_airport_map.mjs`,
refreshed by the History workflow). Clicking one opens its board from `/api/airport?code=`:
business jets on the ground there, jets that took off from it on their current flight, and
airborne jets that may be heading there with a percentage. The endpoint checks only plausible
jets (flying away along the line back to the airport, or pointing at it within range), at
most 70 per request, with the same trace analysis as `/api/flight`, and is cached for two
minutes.

## Run locally

The live feed goes through the relay functions in `api/`, so run it with the Vercel CLI:

```sh
npx vercel dev            # then open http://localhost:3000
```

Or serve the static files and use synthetic flights:

```sh
python3 -m http.server 8080   # then open http://localhost:8080/?demo=1
```

## URL options

| param | example | effect |
|---|---|---|
| `kiosk` | `?kiosk=1` | hides all controls and the cursor, for wall displays |
| `theme` | `?theme=light` | `light` or `dark` |
| `spin` | `?spin=0.8` | globe spin speed, `0` stops it (max 3) |
| `trails` | `?trails=0` | start with flight lines off |
| `globe` | `?globe=satellite` | `dots`, `vector`, `satellite`, `night`, `wireframe` or `glass` |
| `markers` | `?markers=dot` | `icon`, `model`, `triangle` or `dot` |
| `size` | `?size=1.4` | marker size, 0.6 to 2 |
| `demo` | `?demo=1` | synthetic flights, no network |

Settings changed in the UI are remembered in the browser.

## Structure

See [CONTRACT.md](CONTRACT.md) for the module layout and interfaces. Silhouettes are
generated: edit `src/globe/icons.js`, then run `node src/globe/build-icons.mjs`.

## Deploy

One Vercel project linked to this repo serves both the site and the relay
(`api/v2.js` proxies adsb.lol's `/v2` API, which sends no CORS headers; `api/tracks.js`
returns recent tracks so flight lines appear on load). Every push to `main` redeploys.
