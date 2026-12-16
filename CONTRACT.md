# Business Jet Globe: module contract

Plain static ES modules, **no build step**. Vercel serves the repo root as-is, plus the two
functions in `api/` (the adsb.lol relay).
Third-party libraries load from `cdn.jsdelivr.net` through the import map in `index.html`
(`three` from jsdelivr; `globe.gl` vendored at `src/globe/vendor/globe.gl.mjs`). Add new libraries to that import map (owner: branding/integration thread).

## Layout and owners

```
index.html                 integration  (page shell, import map, mount points)
styles/theme.css           integration  (brand tokens: colors, type, radii, motion; light + dark)
styles/app.css             integration  (layout of the shell: header, stage, overlays)
src/main.js                integration  (wires store + modules together)
src/shared/store.js        integration  (tiny reactive state store, see below)
src/shared/config.js       integration  (defaults: refresh interval, spin speed, trail length)
src/shared/models.js       integration  (makes, size categories and models with their ICAO type codes; type names)
src/data/feed.js           DATA thread
src/globe/globe-view.js    GLOBE thread (+ any files under src/globe/, icons under assets/icons/)
src/ui/ui.js               UI thread    (+ any files under src/ui/, component CSS in src/ui/ui.css)
.github/workflows/check.yml integration  (syntax check)
api/v2.js, api/tracks.js    data (relay: CORS-free /v2 proxy and recent tracks; vercel.json rewrites /v2/*)
```

Each sibling edits only its own folder. Current files there are working **stubs**
that satisfy the interface; replace them freely. If you need something from a file you
don't own (a token, a store key, an import-map entry), ask the integration thread.

Style rule: use CSS custom properties from `styles/theme.css` (`var(--brand)`,
`var(--surface)`, …). No hard-coded colors outside theme.css, except inside WebGL
materials, which should read `getThemeColors()` from `src/shared/store.js`.

## Shared types

```js
/** @typedef {Object} Aircraft
 *  hex        string   ICAO 24-bit address, lowercase (unique key)
 *  callsign   string|null  trimmed flight/callsign
 *  registration string|null
 *  typeCode   string   ICAO type designator, e.g. "CL35"
 *  family     string   model family id from src/shared/models.js, e.g. "challenger"
 *  lat, lon   number   degrees
 *  altFt      number|null  barometric altitude in feet (null on ground)
 *  gsKt       number|null  ground speed, knots
 *  track      number|null  true track, degrees 0..360
 *  vrateFpm   number|null  vertical rate, ft/min
 *  onGround   boolean
 *  squawk     string|null
 *  operator   string|null  airline/operator name when the source has it
 *  origin     string|null  IATA/ICAO when known
 *  destination string|null
 *  seenAt     number   epoch ms of the last position
 *  trail      Array<[lat, lon, altFt, epochMs]>  oldest first, capped by config.trailPoints
 */
```

## Store (`src/shared/store.js`)

`store.get()` returns the state; `store.set(partial)` merges and notifies;
`store.subscribe(fn, keys?)` calls `fn(state, changedKeys)` and returns an unsubscribe.

| key | type | written by | meaning |
|---|---|---|---|
| `aircraft` | `Aircraft[]` | data | latest snapshot: airborne, non-military business jets only |
| `feedStatus` | `{state:'loading'\|'live'\|'stale'\|'error', lastUpdated:number\|null, message?:string}` | data | health of the feed |
| `visibleFamilies` | `Set<string>` | ui | model ids currently shown (the leaves of make → size → model) |
| `showTrails` | `boolean` | ui | flight lines on/off |
| `selectedHex` | `string\|null` | globe (click), ui (close) | aircraft in the details panel |
| `showAirports` | `boolean` | ui (Airports toggle, A key, `?airports=1`) | draw airports from `data/airports-map.json` (persisted) |
| `selectedAirport` | `string\|null` | globe (click an airport), ui (close), `?airport=KTEB` | airport board in the details panel; cleared when a plane is selected |
| `theme` | `'dark'\|'light'` | ui | colour theme; main.js mirrors it to `<html data-theme>` |
| `spinSpeed` | `number` | ui | globe auto-rotate speed, 0 = stopped, default from config |
| `filtersOpen` | `boolean` | ui | filter bar expanded |
| `kiosk` | `boolean` | integration | `?kiosk=1`: hides chrome, never stops spinning |
| `globeStyle` | `string` | ui | globe look, an id from `GLOBE_STYLES` in src/globe/styles.js (default `'dots'`) |
| `markerStyle` | `string` | ui | aircraft marker, an id from `MARKER_STYLES` (default `'icon'`) |
| `markerSize` | `number` | ui | marker size multiplier within `MARKER_SIZE` (default 1) |

Settings `theme`, `spinSpeed`, `visibleFamilies`, `showTrails`, `globeStyle`, `markerStyle`, `markerSize`
persist in localStorage (main.js handles it). URL params override:
`?theme=light&spin=0.6&kiosk=1&globe=satellite&markers=dot&size=1.4`.

## Module interfaces

### Data: `src/data/feed.js`
```js
export function createFeed(store, config) → { start(), stop() }
```
Polls every `config.refreshMs`, keeps only aircraft whose type code maps to a family in
`models.js` (`familyForType(typeCode)`), drops anything on the ground or flagged military
(`dbFlags & 1`), maintains `trail` per hex, drops aircraft unseen for
`config.staleAfterMs`, writes `aircraft` and `feedStatus`. adsb.lol's /v2 sends no CORS headers, so the
feed calls the same-origin relay in `api/` (`config.apiBase` is empty).

### Globe: `src/globe/globe-view.js`
```js
export function createGlobeView(container, store, config) → { destroy() }
```
Renders into `#globe`. Subscribes to `aircraft`, `visibleFamilies`, `showTrails`, `theme`,
`spinSpeed`, `selectedHex`. One icon per family (`models.js` has `icon` keys), rotated to
`track`. Clicking a plane sets `selectedHex`. Must keep spinning continuously at `spinSpeed`
(pause auto-rotate only while the user drags, resume after `config.resumeSpinAfterMs`).
Handles resize. Must stay smooth with ~1,500 aircraft.

### UI: `src/ui/ui.js`
```js
export function createUI(root, store, config) → { destroy() }
```
Renders into `#ui`. Collapsible filter bar at the top (a size row that filters across every
make; one check per make whose chevron opens a make → size → model cascade with live counts, a flight-lines toggle, spin-speed slider, light/dark switch) and the details
panel for `selectedHex`. Reads models from `models.js`.

## Look

Neutral, not tied to any manufacturer. Midnight navy and slate with a sky-blue accent
(`--accent`), brand blue `--brand` for active controls. Each make has one hue
(`--make-<makeId>`), used by the planes, the filters and the details panel. Type is Archivo (titles condensed, bold, all caps)
with JetBrains Mono for numbers. Small radii (`--radius` 4px), crisp 1px borders.
No manufacturer logos. Copy is short and plain, no exclamation marks.

## Theme tokens (read-only for siblings)

`--brand`, `--brand-bright`, `--brand-glow`, `--ink`, `--navy`, `--sky`, `--slate-01..04`
(aliased as `--gray-01..04`, `--deep-blue`, `--blue-2728` for older component CSS),
`--make-*`, `--bg`, `--surface`, `--surface-strong`, `--border`, `--text`, `--text-muted`,
`--accent`, `--ok`, `--warn`, `--danger`, `--font-sans`, `--font-display`,
`--font-display-stretch`, `--font-sub-stretch`, `--font-mono`, `--radius`, `--radius-sm`,
`--diagonal`, `--blur`, `--ease`, `--dur`, `--globe-*`, `--trail*`.
See theme.css for values.
