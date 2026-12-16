// Writes assets/icons/<icon>.svg from src/globe/icons.js. Run: node src/globe/build-icons.mjs
import { writeFileSync, mkdirSync } from 'node:fs';
import { ICON_KEYS, iconSVG } from './icons.js';

const dir = new URL('../../assets/icons/', import.meta.url);
mkdirSync(dir, { recursive: true });
for (const key of ICON_KEYS) writeFileSync(new URL(`${key}.svg`, dir), iconSVG(key) + '\n');
console.log(`wrote ${ICON_KEYS.length} icons`);
