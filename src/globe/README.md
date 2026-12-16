# Globe module

`createGlobeView(container, store, config)` from `globe-view.js`, per CONTRACT.md.

## What it draws

- **Planet**, chosen by `globeStyle` (options in `styles.js`):
  - `dots`: land as hexagonal dots in `--globe-land` (`land.geo.json`, Natural Earth 110m).
  - `vector`: solid land with white country borders (`countries-50m.geo.json`), built by
    `land-mesh.js` as one fill mesh and one line batch, so it stays crisp when zoomed.
  - `satellite`: NASA Blue Marble with relief from the topology bump map (`assets/textures/`).
  - `night`: NASA city lights as an emissive map over the same relief.
  - `wireframe`: glowing coastlines and borders with a 15° grid on a translucent planet.
  - `glass`: solid land on a see-through planet, so the far side shows through dimly.
  Brand styles use `--globe-ocean` and `--globe-atmosphere`; textures load on first use.
- **Close-up detail:** below about 0.6 Earth radii of camera altitude, `dots` swaps to the solid
  land mesh, `satellite` streams Esri World Imagery tiles and `night` streams NASA Black Marble
  tiles (credited in `.eg-credit`). Tiles switch on only after a sample tile loads.
- **Markers**, chosen by `markerStyle` (`icon`, `model`, `triangle`, `dot`) and scaled by
  `markerSize` (0.6 to 2). `model` is a lit 3D aircraft per family (`models.js`), built from the same
  parts as the icons and painted in a plain white-and-slate livery. The followed plane gets a
  more detailed version with cabin windows and engine pylons.
- **Follow camera:** set `followHex` to a plane's hex and the camera swoops down behind it and
  chases it at its true altitude; scroll changes the chase distance. Set it to null to ease back
  to orbit. The globe clears it itself when the plane disappears, is filtered out, another plane
  is selected, or the globe is dragged.
- **Planes:** one top-down icon per family (`icons.js`, also written to `assets/icons/*.svg`),
  coloured by business unit (`--fam-<id>`), rotated to `track`, lifted by altitude
  (exaggerated, see `altitudeFor`). Each family is one `THREE.InstancedMesh`, so 1,500
  planes cost ~13 draw calls. Planes are dead-reckoned every frame from `gsKt` and `track`,
  and a new fix is eased in over ~1 s, so they glide rather than jump every 10 s.
- **Flight lines:** each plane's `trail`, fading from `--trail-start` to `--trail-end`
  (lilac `--trail-lilac` for the selected plane), drawn as one line batch. A short head
  segment keeps the line attached to the moving plane.
- **Selection:** click a plane to set `selectedHex`; a pulsing `--accent` ring marks it and
  the camera flies to it. Clicking empty globe clears it. Hover shows a small tooltip
  (styles in `globe.css`, injected by the module).
- **Spin:** `controls.autoRotateSpeed = spinSpeed`. Dragging pauses it until
  `config.resumeSpinAfterMs` after release; kiosk mode never pauses.

## Dependencies

`globe.gl` is vendored at `vendor/globe.gl.mjs` (2.46.2, minified, `three` left external)
so the page uses exactly one three.js instance. The import map in `index.html` needs:

```json
"three": "https://cdn.jsdelivr.net/npm/three@0.186.1/build/three.module.js",
"three/webgpu": "https://cdn.jsdelivr.net/npm/three@0.186.1/build/three.webgpu.js",
"three/tsl": "https://cdn.jsdelivr.net/npm/three@0.186.1/build/three.tsl.js",
"three/": "https://cdn.jsdelivr.net/npm/three@0.186.1/",
"globe.gl": "./src/globe/vendor/globe.gl.mjs"
```

To rebuild the bundle: in a scratch folder, `npm i globe.gl@2.46.2 three@0.186.1 esbuild`,
write `export { default } from 'globe.gl';` to `entry.js`, then
`npx esbuild entry.js --bundle --minify --format=esm --external:three --external:'three/*' --outfile=globe.gl.mjs`.

## Icons

Edit shapes in `icons.js`, then run `node src/globe/build-icons.mjs` to refresh
`assets/icons/`. The SVGs are single-colour (`#100690`); in the UI use them as a CSS
`mask-image` to tint them with any token.
