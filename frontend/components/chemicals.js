// What the Chemicals tab shows. A field's key is its column in the database and
// its help tip.
export const STORAGE = [
  { value: 'RT', label: 'Shelf RT' },
  { value: '4C', label: '4°C' },
  { value: '-20C', label: '−20°C' },
  { value: '-80C', label: '−80°C' }
];

export const storageLabel = (value) => {
  const found = STORAGE.find(item => item.value === value);
  return found ? found.label : value || '';
};

export const SUPPLIERS = ['Sigma-Aldrich', 'Thermo Fisher', 'VWR', 'Alfa Aesar', 'TCI Chemicals', 'Abcam', 'Fluorochem', 'Cayman Chemical', 'Other'];
export const UNITS = ['g', 'mg', 'µg', 'mL', 'L', 'µL', 'units', 'mg/mL', 'other'];

export const CHEMICAL_FIELDS = [
  { key: 'short_name', label: 'Short name', required: true, max: 100 },
  { key: 'cas', label: 'CAS number', max: 20 },
  { key: 'full_name', label: 'Full name', required: true, max: 500 },
  { key: 'molecular_formula', label: 'Molecular formula', max: 100 },
  { key: 'iupac_name', label: 'IUPAC name', max: 500 },
  { key: 'molecular_weight', label: 'Molecular weight (g/mol)', type: 'number' },
  { key: 'form', label: 'Form', max: 100 },
  { key: 'grade', label: 'Grade', max: 100 },
  { key: 'purity', label: 'Purity', max: 100 },
  { key: 'ph', label: 'pH', max: 50 },
  { key: 'pka', label: 'pKa', max: 50 },
  { key: 'density', label: 'Density', max: 50 },
  { key: 'melting_point', label: 'Melting point', max: 50 },
  { key: 'boiling_point', label: 'Boiling point', max: 50 },
  { key: 'storage_condition', label: 'Storage condition', type: 'storage' },
  { key: 'supplier_url', label: 'Supplier URL', max: 500 },
  { key: 'description', label: 'Description', type: 'notes', max: 16000 }
];

export const BOTTLE_FIELDS = [
  { key: 'supplier', label: 'Supplier', type: 'choice', choices: SUPPLIERS },
  { key: 'catalog_number', label: 'Catalogue number', max: 100 },
  { key: 'lot_number', label: 'Lot number', max: 100 },
  { key: 'expiry_date', label: 'Expiry date', type: 'date' },
  { key: 'quantity', label: 'Quantity', type: 'number' },
  { key: 'unit', label: 'Unit', type: 'choice', choices: UNITS },
  { key: 'location', label: 'Location', type: 'storage', required: true },
  { key: 'location_detail', label: 'Location detail', max: 200, placeholder: 'e.g. Shelf B2' },
  { key: 'supplier_url', label: 'Bottle supplier URL', max: 500 },
  { key: 'notes', label: 'Notes', type: 'notes', max: 16000 }
];

// Filled in by a lookup or PubChem and kept with the chemical, without a box of
// their own on the form.
const HIDDEN_KEYS = ['synonyms', 'smiles', 'inchi', 'inchikey', 'applications', 'pubchem_cid'];
const CHEMICAL_KEYS = [...CHEMICAL_FIELDS.map(field => field.key), ...HIDDEN_KEYS];

const asText = (value) => (value === null || value === undefined ? '' : String(value));

export function chemicalValues(source) {
  const values = {};
  for (const key of CHEMICAL_KEYS) values[key] = asText(source && source[key]);
  if (!values.storage_condition) values.storage_condition = 'RT';
  values.ghs_hazards = (source && source.ghs_hazards) || [];
  return values;
}

export function bottleValues(source) {
  const values = {};
  for (const { key } of BOTTLE_FIELDS) values[key] = asText(source && source[key]);
  values.gtin = asText(source && source.gtin);
  values.barcode_raw = asText(source && source.barcode_raw);
  if (!values.location) values.location = 'RT';
  return values;
}

export const pubchemUrl = (cid) => `https://pubchem.ncbi.nlm.nih.gov/compound/${encodeURIComponent(cid)}`;

export const isWebAddress = (text) => /^https?:\/\//i.test(text || '');
