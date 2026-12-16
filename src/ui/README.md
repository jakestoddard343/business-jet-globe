# UI layer

`createUI(root, store, config)` renders into `#ui`: the filter bar, the collapsed "Filters" tab and
the aircraft details panel. It only reads and writes the store keys in CONTRACT.md.

- **Filter bar.** One chip per family from `models.js`, grouped by business unit, with the model
  icon (`assets/icons/<icon>.svg` as a CSS mask, tinted with its make colour (`--make-<make>`)) and a live airborne count.
  Click toggles a model, Shift or Alt click shows only that model, the group label toggles a whole
  business unit, "Hide all / Show all" flips everything.
- **Flight lines** toggle writes `showTrails`.
- **Spin** slider writes `spinSpeed` (0 to `config.spinSpeedMax`), with a pause/resume button and a
  "min/rev" readout (globe.gl: speed 2 ≈ 30 s per revolution).
- **Theme** switch writes `theme`; main.js mirrors it to `<html data-theme>`.
- **Details panel** opens for `selectedHex`, refreshes on every feed update, shows "Signal lost" with
  the last known values if the aircraft drops out, and highlights squawk 7500/7600/7700.
- **Keyboard:** F filters, L flight lines, T theme, Space pause spin, Esc close details.
- **Always-on:** after 15 s without input (`config.uiIdleMs`) the bar fades out; any input brings it
  back. `filtersOpen` starts true on screens wider than 720 px.
- Phones: chips scroll sideways, details become a bottom sheet.

Colours, type and radii come only from `styles/theme.css` tokens.
- **Display popover** (button in the top row): globe style, aircraft marker type and marker size.
  Options come from `src/globe/styles.js`; the UI writes `globeStyle`, `markerStyle`, `markerSize`.
  If that module is missing, the button stays hidden.
- **Aircraft photo** (`photos.js`): the details card shows a photo of the selected airframe from
  planespotters.net's public API (by hex, then registration), linked to the photo page and credited
  to the photographer as their terms require. Cached per aircraft; hidden when none exists.
- **Track aircraft** (button in the details card): sets `followHex` to the selected plane. The globe
  flies a follow camera on it; the UI hides the chrome and shows a cinematic layer (letterbox bars,
  vignette, lock-on reticle, live HUD with altitude, speed, heading and vertical speed). Esc, the HUD's
  Stop button or closing the card clears it. The globe also clears it when the plane leaves the feed,
  its model is filtered out, another plane is selected, or the globe is dragged.
