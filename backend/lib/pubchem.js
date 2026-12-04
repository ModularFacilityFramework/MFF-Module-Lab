// PubChem (pubchem.ncbi.nlm.nih.gov): suggestions for a name, and a substance's
// data by name or CAS number.
const web = require('./webFetch');
const { clip, isCas } = require('./text');

const BASE = 'https://pubchem.ncbi.nlm.nih.gov/rest';

// The JSON at an address, or null when PubChem has nothing there.
async function json(url, options) {
  const response = await web.get(url, options);
  if (response.status === 404 || response.status === 400) return null;
  if (response.status !== 200) throw new web.FetchError('network', 'PubChem is not answering. Try again later.');
  try {
    return JSON.parse(response.body);
  } catch {
    throw new web.FetchError('network', 'PubChem sent an answer that could not be read.');
  }
}

async function suggest(query) {
  const data = await json(`${BASE}/autocomplete/compound/${encodeURIComponent(query)}/json?limit=6`, { timeout: 8000 });
  return (data && data.dictionary_terms && data.dictionary_terms.compound) || [];
}

// Every "Information" entry under the headings with this name.
function information(section, heading, found = []) {
  if (!section) return found;
  if (section.TOCHeading === heading) found.push(...(section.Information || []));
  for (const child of section.Section || []) information(child, heading, found);
  return found;
}

const strings = (entry) => ((entry.Value && entry.Value.StringWithMarkup) || []).map(item => item.String).filter(Boolean);

function firstString(record, heading) {
  for (const entry of information(record, heading)) {
    const [value] = strings(entry);
    if (value) return value;
  }
  return null;
}

function pKa(record) {
  const entries = information(record, 'Dissociation Constants');
  const named = entries.find(entry => entry.Name === 'pKa' && strings(entry).length);
  if (named) return strings(named)[0];
  return entries.flatMap(strings).find(value => /pk/i.test(value)) || null;
}

function hazards(record) {
  const found = new Map();
  for (const entry of information(record, 'GHS Classification')) {
    if (!/hazard statements/i.test(entry.Name || '')) continue;
    for (const value of strings(entry)) {
      // "H302 (99.8%): Harmful if swallowed [Warning Acute toxicity, oral]"
      const match = /^(H\d{3}[A-Za-z]{0,3}(?:\+H\d{3}[A-Za-z]{0,3})*)\s*(?:\([^)]*\))?\s*[-:]\s*([^[]+)/.exec(value);
      if (match && !found.has(match[1])) found.set(match[1], { code: match[1], statement: clip(match[2], 300) });
    }
  }
  return [...found.values()].slice(0, 40);
}

function property(props, label, ...names) {
  for (const name of names) {
    const found = props.find(p => p.urn.label === label && (name === undefined || p.urn.name === name));
    if (found) return found.value.sval ?? found.value.fval ?? found.value.ival ?? null;
  }
  return null;
}

// { cid, ...fields } for a name or CAS number, or null when PubChem has none.
async function lookup(query) {
  const compound = await json(`${BASE}/pug/compound/name/${encodeURIComponent(query)}/JSON`);
  const first = compound && compound.PC_Compounds && compound.PC_Compounds[0];
  const cid = first && first.id && first.id.id && first.id.id.cid;
  if (!cid) return null;
  const props = first.props || [];
  const data = {
    pubchem_cid: cid,
    iupac_name: property(props, 'IUPAC Name', 'Preferred', 'Allowed', undefined),
    molecular_formula: property(props, 'Molecular Formula', undefined),
    molecular_weight: property(props, 'Molecular Weight', undefined),
    smiles: property(props, 'SMILES', 'Absolute', 'Isomeric', 'Canonical', undefined),
    inchi: property(props, 'InChI', undefined),
    inchikey: property(props, 'InChIKey', undefined)
  };
  if (isCas(query)) data.cas = String(query).trim();

  // The rest is a second, larger page. Without it the basics still help.
  let record = null;
  try {
    const view = await json(`${BASE}/pug_view/data/compound/${cid}/JSON`, { timeout: 20000, maxBytes: 25 * 1024 * 1024 });
    record = view && view.Record;
  } catch (err) {
    console.error('[lab] PubChem details not read:', err.message);
  }
  if (record) {
    const synonyms = information(record, 'Depositor-Supplied Synonyms').flatMap(strings);
    data.name = record.RecordTitle || null;
    data.cas = data.cas || information(record, 'CAS').flatMap(strings).find(isCas) || synonyms.find(isCas) || null;
    data.synonyms = synonyms.slice(0, 20).join('; ') || null;
    data.pka = pKa(record);
    data.density = firstString(record, 'Density');
    data.melting_point = firstString(record, 'Melting Point');
    data.boiling_point = firstString(record, 'Boiling Point');
    data.ghs_hazards = hazards(record);
  }
  const limits = { iupac_name: 500, molecular_formula: 100, smiles: 4000, inchi: 4000, inchikey: 50, synonyms: 4000, pka: 50, density: 50, melting_point: 50, boiling_point: 50, name: 500 };
  for (const [key, max] of Object.entries(limits)) if (data[key]) data[key] = clip(data[key], max);
  for (const key of Object.keys(data)) {
    if (data[key] === null || data[key] === undefined || (Array.isArray(data[key]) && data[key].length === 0)) delete data[key];
  }
  return data;
}

module.exports = { lookup, suggest };
