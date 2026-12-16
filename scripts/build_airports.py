"""Build api/_data/airports.js from OurAirports (public domain).

    curl -O https://raw.githubusercontent.com/davidmegginson/ourairports-data/main/airports.csv
    curl -O https://raw.githubusercontent.com/davidmegginson/ourairports-data/main/runways.csv
    python3 scripts/build_airports.py airports.csv runways.csv

Keeps every large and medium airport, plus small ones with a paved runway of at least
3,000 ft (enough for a light jet).
Each row: [code, iata, name, city, country, lat, lon, size, elevationFt], size 3 = large,
2 = medium, 1 = small.
"""
import csv
import json
import sys
from pathlib import Path

PAVED = ('ASP', 'CON', 'PEM', 'BIT', 'TAR', 'PAV', 'ASF', 'BLA')
MIN_FT = 3000

airports_csv, runways_csv = sys.argv[1], sys.argv[2]

jet_capable = set()
with open(runways_csv, newline='', encoding='utf-8') as f:
    for r in csv.DictReader(f):
        try:
            length = int(r['length_ft'] or 0)
        except ValueError:
            continue
        if r['closed'] == '1' or length < MIN_FT:
            continue
        if r['surface'].upper().startswith(PAVED):
            jet_capable.add(r['airport_ref'])

rows = []
with open(airports_csv, newline='', encoding='utf-8') as f:
    for a in csv.DictReader(f):
        kind = a['type']
        if kind not in ('large_airport', 'medium_airport', 'small_airport'):
            continue
        if kind == 'small_airport' and a['id'] not in jet_capable:
            continue
        code = a['icao_code'] or a['gps_code'] or a['ident']
        rows.append([code, a['iata_code'] or None, a['name'], a['municipality'] or None, a['iso_country'],
                     round(float(a['latitude_deg']), 4), round(float(a['longitude_deg']), 4),
                     {'large_airport': 3, 'medium_airport': 2}.get(kind, 1), int(float(a['elevation_ft'] or 0))])

out = Path(__file__).resolve().parent.parent / 'api' / '_data' / 'airports.js'
out.parent.mkdir(parents=True, exist_ok=True)
out.write_text('// Built by scripts/build_airports.py from OurAirports: [code, iata, name, city, country, lat, lon, size, elevationFt].\n'
               'export default ' + json.dumps(rows, ensure_ascii=False, separators=(',', ':')) + ';\n')
print(f'{len(rows)} airports, {out.stat().st_size // 1024} KB -> {out}')
