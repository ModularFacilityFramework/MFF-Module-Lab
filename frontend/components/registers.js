// What each asset register shows. `kind` is the register's address on the server
// (backend/routes/assetRoutes.js); `page` is its Lab page, which also names its
// help. A field's key is its column in the database and its help tip.
export const STATUSES = [
  { value: 'available', label: 'Available' },
  { value: 'in_use', label: 'In Use' },
  { value: 'maintenance', label: 'Maintenance' },
  { value: 'retired', label: 'Retired' },
  { value: 'broken', label: 'Broken' }
];

export const statusLabel = (value) => {
  const found = STATUSES.find(status => status.value === value);
  return found ? found.label : value;
};

// type: text (default), number, date, url, status, notes, room, shelf. list: false
// keeps a field out of the table. column is a shorter heading for the table.
// form: false keeps a field out of the form (the server works it out). listKey is
// the item's key that holds what the table shows, when it is not the field's own.
const name = (label) => ({ key: 'name', label, required: true, max: 255 });
const barcode = { key: 'barcode', label: 'Barcode', max: 100 };
const cost = { key: 'cost_gbp', label: 'Cost (£)', type: 'number' };
const makers = [
  { key: 'manufacturer', label: 'Manufacturer', max: 255 },
  { key: 'distributor', label: 'Distributor', max: 255 },
  { key: 'website', label: 'Website', type: 'url', max: 500 }
];
const purchased = { key: 'purchase_date', label: 'Purchase date', type: 'date' };
const status = { key: 'status', label: 'Status', type: 'status' };
const notes = { key: 'notes', label: 'Notes', type: 'notes', max: 16000, list: false };

const pucks = (capacityLabel) => [
  name('Tool name'), barcode, cost, ...makers, purchased, status,
  { key: 'capacity', label: capacityLabel, type: 'number' },
  notes
];

export const REGISTERS = {
  equipment: {
    page: 'equipment',
    addLabel: 'Add equipment',
    noun: 'equipment',
    empty: 'No equipment yet.',
    // Attached files: rows in the form, buttons on the card.
    files: [
      { slot: 'manual', column: 'manual_file_path', label: 'Manual' },
      { slot: 'sop', column: 'sop_file_path', label: 'SOP' },
      // The picture on the item's card.
      { slot: 'picture', column: 'picture_file_path', label: 'Picture' }
    ],
    // Shown as cards, not a table. The groups that use the item and whether it must
    // be booked are edited in the same popup; core holds them.
    cards: true,
    groups: true,
    fields: [
      name('Equipment name'),
      // One of core's rooms: its number is kept.
      { key: 'room_id', label: 'Room', type: 'room', list: false },
      { key: 'serial_number', label: 'Serial number', max: 255 },
      barcode,
      cost,
      { key: 'life_years', label: 'Life (years)', column: 'Life (yrs)', type: 'number', placeholder: 'e.g. 10' },
      ...makers, purchased, status, notes
    ]
  },
  // An X-ray PUCK is a Unipuck (16 positions); it is drawn empty, as MFF keeps no contents for it.
  // A puck has no name of its own: it is shown and found by its puck number, kept exactly as typed.
  'xray-pucks': {
    page: 'tools', addLabel: 'Add X-ray PUCK', noun: 'X-ray PUCK', empty: 'No X-ray PUCKs yet.', drawing: 'unipuck',
    fields: [{ key: 'puck_number', label: 'Puck number', required: true, max: 50 }, ...pucks('Capacity').slice(1)]
  },
  // The paper puck form: number, name, storage and shelf, 12 positions (one CryoEM
  // grid box each, kept with their history) and notes.
  'cryoem-pucks': {
    page: 'tools',
    addLabel: 'Add CryoEM PUCK',
    noun: 'CryoEM PUCK',
    empty: 'No CryoEM PUCKs yet.',
    positions: true,
    fields: [
      { key: 'kind', label: 'Kind', type: 'kind', listKey: 'kind_label' },
      { key: 'puck_number', label: 'Puck number', required: true, max: 50 },
      { key: 'storage', label: 'Storage', max: 255 },
      { key: 'shelf_asset_id', label: 'Shelf', type: 'shelf', listKey: 'shelf_name' },
      { key: 'boxes_text', label: 'Grid boxes', form: false },
      barcode, cost, ...makers, purchased, status,
      // The capacity follows from the kind; it is shown, not typed.
      { key: 'capacity', label: 'Capacity (pins)', type: 'number', form: false },
      notes
    ]
  },
  'puck-shelves': { page: 'tools', addLabel: 'Add PUCK shelf', noun: 'PUCK shelf', empty: 'No PUCK shelves yet.', fields: pucks('Capacity (pins)') },
  'dry-shippers': {
    page: 'tools',
    addLabel: 'Add dry shipper',
    noun: 'dry shipper',
    empty: 'No dry shippers yet.',
    fields: [
      name('Tool name'), barcode, cost, ...makers, purchased,
      { key: 'lifetime', label: 'Lifetime', type: 'number' },
      status,
      { key: 'volume', label: 'Volume', type: 'number' },
      { key: 'weight', label: 'Weight', type: 'number' },
      { key: 'holding_time', label: 'Holding time', type: 'number' },
      { key: 'retirement_date', label: 'Retirement date', type: 'date' },
      // Diamond's dewar facility code, to match the shipper to Diamond's dewar registry.
      { key: 'dls_code', label: 'Diamond dewar code', placeholder: 'DLS-BI-1234 or DLS-MX-1234', max: 30 },
      notes
    ]
  }
};

// The values a form holds: text for every field, from an item or empty.
// The kinds of CryoEM puck: their name, wells and the kind core's PuckDiagram draws.
export const PUCK_KINDS = [
  { value: 'mitegen-gen2-cryoem', label: 'MiTeGen Gen 2.0 (12 wells)', wells: 12 },
  { value: 'moldim-cryoem', label: 'Molecular Dimensions (11 wells)', wells: 11 }
];
export const DEFAULT_PUCK_KIND = 'mitegen-gen2-cryoem';
export const wellsOf = kind => (PUCK_KINDS.find(item => item.value === kind) || PUCK_KINDS[0]).wells;

export function formValues(fields, item) {
  const values = {};
  for (const field of fields) {
    if (field.form === false) continue;
    const value = item ? item[field.key] : null;
    values[field.key] = value === null || value === undefined ? '' : String(value);
  }
  if (!values.status) values.status = 'available';
  if ('kind' in values && !values.kind) values.kind = DEFAULT_PUCK_KIND;
  return values;
}
