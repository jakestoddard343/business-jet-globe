// Business jet families and the ICAO type designators that map to them.
// `group` is the manufacturer (filter-bar section and colour family); `icon` is the key the
// globe and UI use to pick a silhouette under assets/icons/; `color` is the CSS variable for
// the family (defined in styles/theme.css).
//
// Only purpose-built business jets are listed. Airliner-based bizliners (BBJ, ACJ, Lineage,
// Challenger 850) share their type codes with airline fleets, so they are left out, and the
// feed drops anything adsb.lol flags as military.
export const FAMILIES = [
  { id: 'citation',      label: 'Citation light jets',     group: 'Textron',    icon: 'citation',
    typeCodes: ['C500', 'C501', 'C510', 'C525', 'C25A', 'C25B', 'C25C', 'C25M', 'C550', 'C551', 'C55B', 'S550', 'C560'] },
  { id: 'citationmid',   label: 'Citation midsize & large', group: 'Textron',   icon: 'citationmid',
    typeCodes: ['C56X', 'C650', 'C680', 'C68A', 'C700', 'C750'] },
  { id: 'hawker',        label: 'Hawker & Beechjet',       group: 'Textron',    icon: 'hawker',
    typeCodes: ['H25A', 'H25B', 'H25C', 'HA4T', 'BE40', 'PRM1', 'MU30'] },
  { id: 'learjet',       label: 'Learjet',                 group: 'Bombardier', icon: 'learjet',
    typeCodes: ['LJ23', 'LJ24', 'LJ25', 'LJ28', 'LJ31', 'LJ35', 'LJ36', 'LJ40', 'LJ45', 'LJ55', 'LJ60', 'LJ70', 'LJ75', 'LJ85'] },
  { id: 'challenger',    label: 'Challenger',              group: 'Bombardier', icon: 'challenger',
    typeCodes: ['CL30', 'CL35', 'CL60'] },
  { id: 'global',        label: 'Global',                  group: 'Bombardier', icon: 'global',
    typeCodes: ['GLEX', 'GL5T', 'GL6T', 'GL7T', 'GL8T'] },
  { id: 'gulfstreammid', label: 'Gulfstream G100-G280',    group: 'Gulfstream', icon: 'gulfstreammid',
    typeCodes: ['ASTR', 'G150', 'GALX', 'G280', 'WW24'] },
  { id: 'gulfstream',    label: 'Gulfstream GII-G600',     group: 'Gulfstream', icon: 'gulfstream',
    typeCodes: ['GLF2', 'GLF3', 'GLF4', 'GA5C', 'GA6C'] },
  { id: 'gulfstreamulr', label: 'Gulfstream G550-G800',    group: 'Gulfstream', icon: 'gulfstreamulr',
    typeCodes: ['GLF5', 'GLF6', 'GA7C', 'GA8C'] },
  { id: 'falcon',        label: 'Falcon',                  group: 'Dassault',   icon: 'falcon',
    typeCodes: ['FA10', 'FA20', 'FA50', 'F900', 'F2TH', 'FA5X', 'FA6X', 'FA7X', 'FA8X'] },
  { id: 'phenom100',     label: 'Phenom 100',              group: 'Embraer',    icon: 'phenom100', typeCodes: ['E50P'] },
  { id: 'phenom300',     label: 'Phenom 300',              group: 'Embraer',    icon: 'phenom300', typeCodes: ['E55P'] },
  { id: 'praetor',       label: 'Praetor / Legacy 450-500', group: 'Embraer',   icon: 'praetor',   typeCodes: ['E545', 'E550'] },
  { id: 'legacy',        label: 'Legacy 600/650',          group: 'Embraer',    icon: 'legacy',    typeCodes: ['E35L'] },
  { id: 'pc24',          label: 'Pilatus PC-24',           group: 'Other',      icon: 'pc24',      typeCodes: ['PC24'] },
  { id: 'hondajet',      label: 'HondaJet',                group: 'Other',      icon: 'hondajet',  typeCodes: ['HDJT'] },
  { id: 'vlj',           label: 'Personal jets',           group: 'Other',      icon: 'vlj',
    typeCodes: ['SF50', 'EA50', 'SJ30'] },
  { id: 'classic',       label: 'Classic jets',            group: 'Other',      icon: 'classic',
    typeCodes: ['SBR1', 'SBR2', 'L29A', 'L29B', 'HFB3'] },
].map(f => ({ ...f, color: `--fam-${f.id}` }));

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

/** @returns {string|null} the marketing name for an ICAO type code */
export function typeName(typeCode) {
  return typeCode ? TYPE_NAMES[String(typeCode).trim().toUpperCase()] ?? null : null;
}
