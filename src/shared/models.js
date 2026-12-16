// Business jets as a three-level list: make → size category → model.
// Each entry is one model (the filter's leaf, still called a "family" in the store and feed).
// `icon` picks a silhouette under assets/icons/; `color` is the make's CSS variable in
// styles/theme.css, so the globe reads by make.
//
// Only purpose-built business jets are listed. Airliner-based bizliners (BBJ, ACJ, Lineage,
// Challenger 850) share their type codes with airline fleets, so they are left out, and the
// feed drops anything adsb.lol flags as military.
export const MAKES = [
  { id: 'bombardier', label: 'Bombardier' },
  { id: 'cessna',     label: 'Cessna Citation' },
  { id: 'dassault',   label: 'Dassault Falcon' },
  { id: 'embraer',    label: 'Embraer' },
  { id: 'gulfstream', label: 'Gulfstream' },
  { id: 'hawker',     label: 'Hawker Beechcraft' },
  { id: 'honda',      label: 'Honda' },
  { id: 'pilatus',    label: 'Pilatus' },
  { id: 'cirrus',     label: 'Cirrus' },
  { id: 'other',      label: 'Other' },
];

export const CATEGORIES = [
  { id: 'vlj',        label: 'Very light' },
  { id: 'light',      label: 'Light' },
  { id: 'midsize',    label: 'Midsize' },
  { id: 'supermid',   label: 'Super-midsize' },
  { id: 'large',      label: 'Large' },
  { id: 'ulr',        label: 'Ultra-long-range' },
];

const M = (id, label, make, category, icon, typeCodes) => ({ id, label, make, category, icon, typeCodes });

export const FAMILIES = [
  M('lj30',     'Learjet 20/30 series',      'bombardier', 'light',    'learjet',       ['LJ23', 'LJ24', 'LJ25', 'LJ28', 'LJ31', 'LJ35', 'LJ36']),
  M('lj40',     'Learjet 40/45/70/75',       'bombardier', 'light',    'learjet',       ['LJ40', 'LJ45', 'LJ70', 'LJ75']),
  M('lj60',     'Learjet 55/60',             'bombardier', 'midsize',  'learjet',       ['LJ55', 'LJ60', 'LJ85']),
  M('cl300',    'Challenger 300/350/3500',   'bombardier', 'supermid', 'challenger',    ['CL30', 'CL35']),
  M('cl600',    'Challenger 600 series',     'bombardier', 'large',    'challenger',    ['CL60']),
  M('gl5000',   'Global 5000/5500',          'bombardier', 'ulr',      'global',        ['GL5T']),
  M('gl6000',   'Global Express/6000/6500',  'bombardier', 'ulr',      'global',        ['GLEX', 'GL6T']),
  M('gl7500',   'Global 7500/8000',          'bombardier', 'ulr',      'global',        ['GL7T', 'GL8T']),

  M('c510',     'Citation Mustang',          'cessna',     'vlj',      'citation',      ['C510']),
  M('c25m',     'Citation M2',               'cessna',     'light',    'citation',      ['C25M']),
  M('c525',     'Citation CJ/CJ1',           'cessna',     'light',    'citation',      ['C525']),
  M('c25a',     'Citation CJ2',              'cessna',     'light',    'citation',      ['C25A']),
  M('c25b',     'Citation CJ3',              'cessna',     'light',    'citation',      ['C25B']),
  M('c25c',     'Citation CJ4',              'cessna',     'light',    'citation',      ['C25C']),
  M('c500',     'Citation I/II/Bravo',       'cessna',     'light',    'citation',      ['C500', 'C501', 'C550', 'C551', 'C55B', 'S550']),
  M('c560',     'Citation V/Ultra/Encore',   'cessna',     'light',    'citation',      ['C560']),
  M('c56x',     'Citation Excel/XLS',        'cessna',     'midsize',  'citationmid',   ['C56X']),
  M('c650',     'Citation III/VI/VII',       'cessna',     'midsize',  'citationmid',   ['C650']),
  M('c680',     'Citation Sovereign',        'cessna',     'midsize',  'citationmid',   ['C680']),
  M('c68a',     'Citation Latitude',         'cessna',     'midsize',  'citationmid',   ['C68A']),
  M('c750',     'Citation X',                'cessna',     'supermid', 'citationmid',   ['C750']),
  M('c700',     'Citation Longitude',        'cessna',     'supermid', 'citationmid',   ['C700']),

  M('fa10',     'Falcon 10/20',              'dassault',   'midsize',  'falcon',        ['FA10', 'FA20']),
  M('f2th',     'Falcon 2000',               'dassault',   'supermid', 'falcon',        ['F2TH']),
  M('fa50',     'Falcon 50',                 'dassault',   'large',    'falcon',        ['FA50']),
  M('f900',     'Falcon 900',                'dassault',   'large',    'falcon',        ['F900']),
  M('fa6x',     'Falcon 5X/6X',              'dassault',   'large',    'falcon',        ['FA5X', 'FA6X']),
  M('fa7x',     'Falcon 7X',                 'dassault',   'ulr',      'falcon',        ['FA7X']),
  M('fa8x',     'Falcon 8X',                 'dassault',   'ulr',      'falcon',        ['FA8X']),

  M('phenom100', 'Phenom 100',               'embraer',    'vlj',      'phenom100',     ['E50P']),
  M('phenom300', 'Phenom 300',               'embraer',    'light',    'phenom300',     ['E55P']),
  M('praetor500', 'Praetor 500/Legacy 450',  'embraer',    'midsize',  'praetor',       ['E545']),
  M('praetor600', 'Praetor 600/Legacy 500',  'embraer',    'supermid', 'praetor',       ['E550']),
  M('legacy',   'Legacy 600/650',            'embraer',    'large',    'legacy',        ['E35L']),

  M('g150',     'G100/G150',                 'gulfstream', 'midsize',  'gulfstreammid', ['ASTR', 'G150']),
  M('g200',     'G200',                      'gulfstream', 'supermid', 'gulfstreammid', ['GALX']),
  M('g280',     'G280',                      'gulfstream', 'supermid', 'gulfstreammid', ['G280']),
  M('glf2',     'GII/GIII',                  'gulfstream', 'large',    'gulfstream',    ['GLF2', 'GLF3']),
  M('glf4',     'GIV/G450',                  'gulfstream', 'large',    'gulfstream',    ['GLF4']),
  M('ga5c',     'G500/G600',                 'gulfstream', 'large',    'gulfstream',    ['GA5C', 'GA6C']),
  M('glf5',     'GV/G550',                   'gulfstream', 'ulr',      'gulfstreamulr', ['GLF5']),
  M('glf6',     'G650',                      'gulfstream', 'ulr',      'gulfstreamulr', ['GLF6']),
  M('ga7c',     'G700/G800',                 'gulfstream', 'ulr',      'gulfstreamulr', ['GA7C', 'GA8C']),

  M('be40',     'Beechjet/Hawker 400',       'hawker',     'light',    'hawker',        ['BE40', 'MU30']),
  M('prm1',     'Premier I',                 'hawker',     'light',    'hawker',        ['PRM1']),
  M('h25b',     'Hawker 125/800/900/1000',   'hawker',     'midsize',  'hawker',        ['H25A', 'H25B', 'H25C']),
  M('ha4t',     'Hawker 4000',               'hawker',     'supermid', 'hawker',        ['HA4T']),

  M('hdjt',     'HondaJet',                  'honda',      'vlj',      'hondajet',      ['HDJT']),
  M('pc24',     'PC-24',                     'pilatus',    'light',    'pc24',          ['PC24']),
  M('sf50',     'Vision Jet',                'cirrus',     'vlj',      'vlj',           ['SF50']),

  M('ea50',     'Eclipse 500/550',           'other',      'vlj',      'vlj',           ['EA50']),
  M('sj30',     'SyberJet SJ30',             'other',      'light',    'vlj',           ['SJ30']),
  M('classicmid', 'Westwind, Sabreliner, Hansa', 'other',  'midsize',  'classic',       ['WW24', 'SBR1', 'SBR2', 'HFB3']),
  M('jetstar',  'JetStar',                   'other',      'large',    'classic',       ['L29A', 'L29B']),
].map(f => ({ ...f, group: f.make, color: `--make-${f.make}` }));

// Marketing names for the details panel. Codes that cover several models list them all.
const TYPE_NAMES = {
  C500: 'Citation I', C501: 'Citation I/SP', C510: 'Citation Mustang', C525: 'Citation CJ / CJ1 / M2',
  C25A: 'Citation CJ2', C25B: 'Citation CJ3', C25C: 'Citation CJ4', C25M: 'Citation M2',
  C550: 'Citation II / Bravo', C551: 'Citation II/SP', C55B: 'Citation Bravo', S550: 'Citation S/II',
  C560: 'Citation V / Ultra / Encore', C56X: 'Citation Excel / XLS', C650: 'Citation III / VI / VII',
  C680: 'Citation Sovereign', C68A: 'Citation Latitude', C700: 'Citation Longitude', C750: 'Citation X',
  H25A: 'Hawker 125', H25B: 'Hawker 800 / 900', H25C: 'Hawker 1000', HA4T: 'Hawker 4000',
  BE40: 'Beechjet / Hawker 400', PRM1: 'Premier I', MU30: 'Diamond I',
  LJ23: 'Learjet 23', LJ24: 'Learjet 24', LJ25: 'Learjet 25', LJ28: 'Learjet 28', LJ31: 'Learjet 31',
  LJ35: 'Learjet 35', LJ36: 'Learjet 36', LJ40: 'Learjet 40', LJ45: 'Learjet 45', LJ55: 'Learjet 55',
  LJ60: 'Learjet 60', LJ70: 'Learjet 70', LJ75: 'Learjet 75', LJ85: 'Learjet 85',
  CL30: 'Challenger 300 / 350', CL35: 'Challenger 350 / 3500', CL60: 'Challenger 600 series',
  GLEX: 'Global Express / 6000 / 6500', GL5T: 'Global 5000 / 5500', GL6T: 'Global 6500',
  GL7T: 'Global 7500', GL8T: 'Global 8000',
  ASTR: 'Astra / G100', G150: 'Gulfstream G150', GALX: 'Galaxy / G200', G280: 'Gulfstream G280',
  WW24: 'Westwind', GLF2: 'Gulfstream II', GLF3: 'Gulfstream III', GLF4: 'Gulfstream IV / G450',
  GA5C: 'Gulfstream G500', GA6C: 'Gulfstream G600', GLF5: 'Gulfstream V / G550', GLF6: 'Gulfstream G650',
  GA7C: 'Gulfstream G700', GA8C: 'Gulfstream G800',
  FA10: 'Falcon 10', FA20: 'Falcon 20', FA50: 'Falcon 50', F900: 'Falcon 900', F2TH: 'Falcon 2000',
  FA5X: 'Falcon 5X', FA6X: 'Falcon 6X', FA7X: 'Falcon 7X', FA8X: 'Falcon 8X',
  E50P: 'Phenom 100', E55P: 'Phenom 300', E545: 'Praetor 500 / Legacy 450', E550: 'Praetor 600 / Legacy 500',
  E35L: 'Legacy 600 / 650', PC24: 'Pilatus PC-24', HDJT: 'HondaJet', SF50: 'Cirrus Vision Jet',
  EA50: 'Eclipse 500 / 550', SJ30: 'SyberJet SJ30', SBR1: 'Sabreliner', SBR2: 'Sabreliner 80',
  L29A: 'JetStar', L29B: 'JetStar II', HFB3: 'HFB 320 Hansa Jet',
};

const BY_TYPE = new Map(FAMILIES.flatMap(f => f.typeCodes.map(t => [t, f])));
const BY_ID = new Map(FAMILIES.map(f => [f.id, f]));

export const JET_TYPE_CODES = [...BY_TYPE.keys()];

/** @returns {object|null} the family for an ICAO type code, or null if it is not a listed business jet */
export function familyForType(typeCode) {
  return typeCode ? BY_TYPE.get(String(typeCode).trim().toUpperCase()) ?? null : null;
}

export function familyById(id) {
  return BY_ID.get(id) ?? null;
}

export const makeById = id => MAKES.find(m => m.id === id) ?? null;
export const categoryById = id => CATEGORIES.find(c => c.id === id) ?? null;

/** @returns {string|null} the marketing name for an ICAO type code */
export function typeName(typeCode) {
  return typeCode ? TYPE_NAMES[String(typeCode).trim().toUpperCase()] ?? null : null;
}
