// Reads a bottle's barcode. No network.
//   GS1 DataMatrix / GS1-128: GTIN (01), lot (10), expiry (17), catalogue number
//     (240, 241) and supplier code (91, 92), used when there is no other.
//   12 to 14 digits: UPC-A, EAN-13 or GTIN-14.
//   Anything else: a catalogue number.
const GS = '\x1d';
const PREFIXES = [']d2', ']C1', ']e0', ']Q3'];
const FIXED = { '01': 14, 11: 6, 13: 6, 15: 6, 17: 6 };
const VARIABLE = ['240', '241', '10', '21', '30', '37', '91', '92'];

// YYMMDD to YYYY-MM-DD. Day 00 means the last day of the month.
function expiry(text) {
  if (!/^\d{6}$/.test(text)) return null;
  const yy = Number(text.slice(0, 2));
  const year = yy >= 50 ? 1900 + yy : 2000 + yy;
  const month = Number(text.slice(2, 4));
  if (month < 1 || month > 12) return null;
  const last = new Date(Date.UTC(year, month, 0)).getUTCDate();
  const day = Number(text.slice(4, 6)) || last;
  if (day > last) return null;
  return `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

function gs1(text) {
  const found = {};
  let at = 0;
  while (at < text.length) {
    if (text[at] === GS) {
      at += 1;
      continue;
    }
    const fixed = FIXED[text.slice(at, at + 2)];
    if (fixed) {
      found[text.slice(at, at + 2)] = text.slice(at + 2, at + 2 + fixed);
      at += 2 + fixed;
      continue;
    }
    const rest = text.slice(at);
    const code = VARIABLE.find(ai => rest.startsWith(ai));
    if (!code) break;
    const end = text.indexOf(GS, at);
    found[code] = text.slice(at + code.length, end < 0 ? text.length : end);
    at = end < 0 ? text.length : end;
  }
  return found;
}

function parseBarcode(input) {
  const raw = String(input || '').trim();
  const result = { barcode_type: 'PLAIN', gtin: null, catalog_number: null, lot_number: null, expiry_date: null, barcode_raw: raw };
  const prefix = PREFIXES.find(p => raw.startsWith(p));
  if (prefix || raw.includes(GS)) {
    const found = gs1(prefix ? raw.slice(prefix.length) : raw);
    result.barcode_type = 'GS1';
    result.gtin = /^\d{14}$/.test(found['01'] || '') ? found['01'] : null;
    result.lot_number = found['10'] || null;
    result.expiry_date = found['17'] ? expiry(found['17']) : null;
    result.catalog_number = found['240'] || found['241'] || found['91'] || found['92'] || null;
  } else if (/^\d{12,14}$/.test(raw)) {
    result.barcode_type = { 12: 'UPC12', 13: 'EAN13', 14: 'GTIN14' }[raw.length];
    result.gtin = raw.padStart(14, '0');
  } else {
    result.catalog_number = raw || null;
  }
  return result;
}

module.exports = { parseBarcode };
