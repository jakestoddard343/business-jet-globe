"""Build data/owners/<hex prefix>.json from the FAA aircraft registry (public data).

    python3 scripts/build_owners.py ReleasableAircraft.zip

Keeps US-registered turbojets and turbofans (TYPE ENGINE 4 or 5), keyed by Mode S hex, and
shards them by the hex's first three characters so the site fetches ~10 KB per lookup.
Each entry: {"o": registered owner, "c": city, "s": state, "f": true if fractionally owned}.
Owners registered as individuals are stored as "Private owner" with no city or state: the
site shows companies, trusts and fleets, not people's names or home towns. The site also hides the owner of any jet adsb.lol
flags as LADD or PIA (owners who asked not to be tracked).
Run weekly by .github/workflows/owners.yml.
"""
import csv
import io
import json
import sys
import zipfile
from pathlib import Path

JET_ENGINES = {'4', '5'}          # 4 turbo-jet, 5 turbo-fan
INDIVIDUAL = '1'                  # TYPE REGISTRANT 1 = individual

SHOUT = {'Llc': 'LLC', 'Lp': 'LP', 'Llp': 'LLP', 'Na': 'NA', 'Usa': 'USA', 'Ii': 'II', 'Iii': 'III', 'Dba': 'DBA'}


def tidy(name):
    """'NETJETS SALES INC' -> 'Netjets Sales Inc'; keeps LLC and friends in capitals."""
    return ' '.join(SHOUT.get(w, w) for w in name.title().split())


zip_path = sys.argv[1]
out_dir = Path(__file__).resolve().parent.parent / 'data' / 'owners'

shards = {}
with zipfile.ZipFile(zip_path) as z:
    with z.open('MASTER.txt') as raw:
        reader = csv.reader(io.TextIOWrapper(raw, encoding='utf-8-sig', errors='replace'))
        header = [h.strip() for h in next(reader)]
        col = {name: i for i, name in enumerate(header)}
        for row in reader:
            get = lambda name: row[col[name]].strip() if col.get(name) is not None and col[name] < len(row) else ''
            if get('TYPE ENGINE') not in JET_ENGINES:
                continue
            hexcode = get('MODE S CODE HEX').lower()
            if len(hexcode) != 6:
                continue
            if get('TYPE REGISTRANT') == INDIVIDUAL:
                entry = {'o': 'Private owner'}   # no name or home town for people
            else:
                entry = {'o': tidy(get('NAME')), 'c': get('CITY').title() or None, 's': get('STATE') or None}
            if get('FRACT OWNER') == 'Y':
                entry['f'] = True
            shards.setdefault(hexcode[:3], {})[hexcode] = entry

out_dir.mkdir(parents=True, exist_ok=True)
for old in out_dir.glob('*.json'):
    old.unlink()
total = 0
for prefix, entries in sorted(shards.items()):
    (out_dir / f'{prefix}.json').write_text(json.dumps(dict(sorted(entries.items())), ensure_ascii=False, separators=(',', ':')))
    total += len(entries)
print(f'{total} jets in {len(shards)} shards -> {out_dir}')
