"""Add one day of landings to data/history/ from an adsb.lol globe_history archive.

    cat v2026.12.15-planes-readsb-prod-0.tar.* | python3 scripts/build_history.py 2026.12.15

adsb.lol publishes every day's traces as a split tar on GitHub (adsblol/globe_history_YYYY).
This reads that tar from stdin as a stream, keeps the business-jet types listed in
src/shared/models.js, finds each landing (and the take-off before it) at an airport from
api/_data/airports.js, and adds them to:

  data/history/<first 3 hex chars>.json
      { hex: { "a": { ICAO: landings }, "r": { "DEP>ARR": legs }, "d": "YYYY-MM-DD" } }
  data/history/airports.json   { ICAO: business-jet landings, all jets }
  data/history/meta.json       { "days": [ "YYYY-MM-DD", ... ] }   days already counted

Jets on the FAA's LADD list or using a privacy ICAO address (readsb dbFlags 8 and 4) count
towards airports.json only; no per-jet history is kept for them.
"""
import zlib
import json
import math
import re
import sys
import tarfile
from collections import Counter, defaultdict
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / 'data' / 'history'
MATCH_KM = 6            # a touchdown this close to an airport counts as landing there
GAP_S = 20 * 60         # a gap this long while low also ends a leg (landed out of coverage)
LOW_FT = 2500           # "low" for the gap and new-leg rules
MIN_CLIMB_FT = 3000     # a leg must reach this before its landing counts (skips taxi flicker)
TOP_AIRPORTS, TOP_ROUTES = 30, 40

day = sys.argv[1].replace('.', '-')
if not re.fullmatch(r'\d{4}-\d{2}-\d{2}', day):
    sys.exit('usage: build_history.py YYYY.MM.DD < archive.tar')

# Business-jet type codes, from the M(...) rows of src/shared/models.js.
models = (ROOT / 'src' / 'shared' / 'models.js').read_text()
TYPES = {code for row in re.findall(r"^\s*M\(.*\[(.*?)\]\),?\s*$", models, re.M)
         for code in re.findall(r"'([A-Z0-9]{2,4})'", row)}
if len(TYPES) < 50:
    sys.exit(f'only {len(TYPES)} type codes found in models.js')
TYPE_RE = re.compile(rb'"t"\s*:\s*"(' + b'|'.join(t.encode() for t in sorted(TYPES)) + rb')"')

# Airports, bucketed by whole degree for quick nearest lookups.
src = (ROOT / 'api' / '_data' / 'airports.js').read_text(encoding='utf-8')
AIRPORTS = json.loads(src[src.index('export default') + len('export default'):].strip().rstrip(';'))
GRID = defaultdict(list)
for a in AIRPORTS:
    GRID[(math.floor(a[5]), math.floor(a[6]))].append(a)


def km(lat1, lon1, lat2, lon2):
    r = math.pi / 180
    h = math.sin((lat2 - lat1) * r / 2) ** 2 + math.cos(lat1 * r) * math.cos(lat2 * r) * math.sin((lon2 - lon1) * r / 2) ** 2
    return 12742 * math.asin(math.sqrt(h))


def airport_at(lat, lon):
    best, best_km = None, MATCH_KM
    for dy in (-1, 0, 1):
        for dx in (-1, 0, 1):
            for a in GRID.get((math.floor(lat) + dy, (math.floor(lon) + dx + 180) % 360 - 180), ()):
                d = km(lat, lon, a[5], a[6])
                if d <= best_km:
                    best, best_km = a, d
    return best[0] if best else None


def alt_of(row):
    return 0 if row[3] == 'ground' else (row[3] if isinstance(row[3], (int, float)) else None)


def legs(rows):
    """Yield (departure ICAO or None, arrival ICAO) for each landing in a day's trace."""
    dep, peak, prev = None, 0, None
    for r in rows:
        if len(r) < 4 or not (isinstance(r[1], (int, float)) and isinstance(r[2], (int, float))):
            continue
        alt = alt_of(r)
        if prev is None:
            if alt is not None and alt < LOW_FT:
                dep = airport_at(r[1], r[2])                  # day starts on or near the ground
        else:
            p_alt = alt_of(prev)
            new_leg = len(r) > 6 and isinstance(r[6], int) and bool(r[6] & 2)
            touchdown = None
            if peak >= MIN_CLIMB_FT:
                if r[3] == 'ground' and prev[3] != 'ground':
                    touchdown = r
                elif (new_leg or r[0] - prev[0] > GAP_S) and p_alt is not None and p_alt < LOW_FT:
                    touchdown = prev                          # landed, then a new leg or a gap
            if touchdown is not None:
                arr = airport_at(touchdown[1], touchdown[2])
                if arr:
                    yield dep, arr
                dep, peak = arr, 0
            if prev[3] == 'ground' and r[3] != 'ground':
                dep, peak = airport_at(prev[1], prev[2]), 0   # take-off roll
            elif new_leg and alt is not None and alt < LOW_FT and touchdown is None:
                dep, peak = airport_at(r[1], r[2]), 0
        if alt is not None:
            peak = max(peak, alt)
        prev = r


def load(path, default):
    try:
        return json.loads(path.read_text())
    except FileNotFoundError:
        return default


OUT.mkdir(parents=True, exist_ok=True)
meta = load(OUT / 'meta.json', {'days': []})
if day in meta['days']:
    print(f'{day} is already counted')
    sys.exit(0)

per_jet = defaultdict(lambda: {'a': Counter(), 'r': Counter()})
airport_totals = Counter()
jets = landings = bad = 0
with tarfile.open(fileobj=sys.stdin.buffer, mode='r|') as tar:
    for m in tar:
        if not (m.isfile() and '/traces/' in f'/{m.name}' and 'trace_full_' in m.name):
            continue
        raw = tar.extractfile(m).read()
        if raw[:2] == b'\x1f\x8b':
            try:                                          # tolerate a truncated gzip: keep what's there
                raw = zlib.decompressobj(31).decompress(raw)
            except zlib.error:
                bad += 1
                continue
        if not TYPE_RE.search(raw[:4000]):
            continue
        try:
            doc = json.loads(raw)
        except ValueError:
            bad += 1
            continue
        hex_ = str(doc.get('icao', '')).lower()
        flags = int(doc.get('dbFlags') or 0)
        if not re.fullmatch(r'[0-9a-f]{6}', hex_) or flags & 1:
            continue
        rows = doc.get('trace') or []
        jets += 1
        for dep, arr in legs(rows):
            landings += 1
            airport_totals[arr] += 1
            if flags & (8 | 4):
                continue
            per_jet[hex_]['a'][arr] += 1
            if dep and dep != arr:
                per_jet[hex_]['r'][f'{dep}>{arr}'] += 1

# Merge into the shards.
by_prefix = defaultdict(dict)
for hex_, h in per_jet.items():
    by_prefix[hex_[:3]][hex_] = h
for prefix, jets_here in by_prefix.items():
    path = OUT / f'{prefix}.json'
    shard = load(path, {})
    for hex_, h in jets_here.items():
        old = shard.get(hex_, {})
        a = Counter(old.get('a', {})) + h['a']
        r = Counter(old.get('r', {})) + h['r']
        shard[hex_] = {'a': dict(a.most_common(TOP_AIRPORTS)), 'r': dict(r.most_common(TOP_ROUTES)), 'd': day}
    path.write_text(json.dumps(dict(sorted(shard.items())), separators=(',', ':')))

totals = Counter(load(OUT / 'airports.json', {})) + airport_totals
(OUT / 'airports.json').write_text(json.dumps(dict(totals.most_common()), separators=(',', ':')))
meta['days'] = sorted(set(meta['days']) | {day})
(OUT / 'meta.json').write_text(json.dumps(meta, indent=1))
print(f'{day}: {jets} business jets, {landings} landings, {len(per_jet)} jets with history, {bad} unreadable files skipped')
