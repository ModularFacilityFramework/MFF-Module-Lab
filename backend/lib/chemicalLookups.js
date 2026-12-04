// The five lookups behind "Add chemical": by name, from a supplier page's
// address, from a barcode (barcode.js), by supplier catalogue number and in
// PubChem. A supplier's own words come first; PubChem fills what is left. When a
// supplier will not let its page be read, that is said and PubChem is still tried.
const web = require('./webFetch');
const pubchem = require('./pubchem');
const pages = require('./supplierPages');
const { clip, findCas, isCas } = require('./text');
const { fail } = require('./db');

// The first part of a product title: what is likely to be the substance's name.
function shortName(title) {
  const text = pages.cleanTitle(String(title || ''));
  const first = text.split(/\s*(?:\||;|\(|\s[-–—]\s|≥|≤|>|=|,\s|\s\d+(?:\.\d+)?\s?%|\sfor\s)/i)[0].trim();
  return first.length > 2 ? first : text;
}

// PubChem's data for the first of these it knows: { data, matched } or { error }.
async function firstKnown(candidates) {
  const tried = [...new Set(candidates.map(c => String(c || '').trim()).filter(c => c.length > 1 && c.length <= 200))].slice(0, 3);
  try {
    for (const candidate of tried) {
      const data = await pubchem.lookup(candidate);
      if (data) return { data, matched: candidate };
    }
  } catch (err) {
    if (!(err instanceof web.FetchError)) throw err;
    return { error: err.message };
  }
  return {};
}

function merge(fromSupplier, fromPubchem) {
  const data = {};
  const sources = {};
  for (const [source, values] of [['supplier', fromSupplier], ['pubchem', fromPubchem]]) {
    for (const [key, value] of Object.entries(values || {})) {
      if (key === 'name' || data[key] !== undefined) continue;
      data[key] = value;
      sources[key] = source;
    }
  }
  return { data, sources };
}

// Names for a new chemical, when the supplier gave none.
function named(merged, fromPubchem, fallback) {
  const { data, sources } = merged;
  const name = (fromPubchem && fromPubchem.name) || shortName(fallback);
  if (!data.full_name && (name || fallback)) {
    data.full_name = clip(name || fallback, 500);
    if (fromPubchem && fromPubchem.name) sources.full_name = 'pubchem';
  }
  const short = (fromPubchem && fromPubchem.name) || shortName(data.full_name);
  if (short) data.short_name = clip(short, 100);
  return merged;
}

const checkNote = (matched) => `PubChem data is for “${matched}”. Check that it is the same substance.`;

const shortAddress = (url) => (url.length > 500 ? url.split(/[?#]/)[0].slice(0, 500) : url);

// A supplier page's address (a search result, or one pasted in).
async function fromAddress(address, { title = '', query = '' } = {}) {
  let url;
  try {
    url = web.allowedUrl(address);
  } catch (err) {
    throw fail(400, err.message);
  }
  const domain = web.supplierDomain(url.hostname);
  if (!domain) throw fail(400, 'Only pages of the listed chemical suppliers can be read.');

  const page = await pages.fetchProductPage(url.href);
  if (!page.ok && page.reason === 'refused') throw fail(400, page.message);
  const catalogNumber = pages.catalogNumberFrom(url.href);
  const fromSupplier = page.ok ? pages.readPage(page.html, catalogNumber) : {};
  const found = await firstKnown([
    fromSupplier.cas || findCas(title),
    shortName(fromSupplier.full_name || title),
    query
  ]);
  const merged = named(merge(fromSupplier, found.data), found.data, title || query);
  merged.data.supplier_url = shortAddress(url.href);

  const messages = [];
  if (!page.ok) messages.push(page.message);
  else if (Object.keys(fromSupplier).length === 0) messages.push('Nothing about the product could be read from that page.');
  if (found.data) messages.push(checkNote(found.matched));
  else messages.push(found.error || 'PubChem does not know this substance by that name.');

  return {
    ...merged,
    messages,
    page_read: page.ok,
    url: url.href,
    instance: { supplier: web.SUPPLIERS[domain], catalog_number: clip(catalogNumber, 100), supplier_url: merged.data.supplier_url }
  };
}

// A supplier and its catalogue number.
async function fromCatalogue(supplier, catalogNumber) {
  const number = String(catalogNumber).trim();
  if (!/^[A-Za-z0-9][A-Za-z0-9._-]{0,60}$/.test(number) || number.includes('..')) {
    throw fail(400, 'A catalogue number has letters, digits, dots and hyphens only.');
  }
  const urls = pages.catalogueUrls(supplier, number);
  if (!urls) throw fail(400, 'Lab cannot look up that supplier. Choose one from the list, or fill the form by hand.');
  const name = String(supplier).trim();

  let page;
  let address = urls[0];
  for (const url of urls) {
    page = await pages.fetchProductPage(url);
    // Another brand's address is tried only when this one is simply not there.
    if (page.ok || page.reason !== 'not_found') {
      address = url;
      break;
    }
  }
  const instance = { supplier: name, catalog_number: number.slice(0, 100), supplier_url: shortAddress(address) };
  const nothing = (message) => ({ data: {}, sources: {}, messages: [message], page_read: false, url: address, instance });
  if (!page.ok) return nothing(page.message);
  // A search page lists products; it is not one.
  if (/\/search\b/i.test(new URL(address).pathname)) {
    return nothing(`${name} only has a search page for a catalogue number. Open it, then paste the product page's address.`);
  }

  const fromSupplier = pages.readPage(page.html, number);
  if (!fromSupplier.full_name && !fromSupplier.cas) return nothing(`Nothing about the product could be read from ${name}'s page.`);
  const found = await firstKnown([fromSupplier.cas, shortName(fromSupplier.full_name)]);
  const merged = named(merge(fromSupplier, found.data), found.data, fromSupplier.full_name || number);
  merged.data.supplier_url = instance.supplier_url;
  return { ...merged, messages: found.data ? [checkNote(found.matched)] : [found.error || 'PubChem does not know this substance.'], page_read: true, url: address, instance };
}

// A name or CAS number in PubChem, or null.
async function fromPubchem(query) {
  let data;
  try {
    data = await pubchem.lookup(query);
  } catch (err) {
    if (!(err instanceof web.FetchError)) throw err;
    throw fail(502, err.message);
  }
  if (!data) return null;
  const merged = named(merge(null, data), data, query);
  return { ...merged, url: `https://pubchem.ncbi.nlm.nih.gov/compound/${data.pubchem_cid}` };
}

// What a typed name, CAS or catalogue number could be: supplier pages from a web
// search, and substance names from PubChem.
async function search(query) {
  const [webResults, names] = await Promise.all([
    pages.search(query),
    pubchem.suggest(query).catch((err) => {
      if (!(err instanceof web.FetchError)) throw err;
      return [];
    })
  ]);
  const suggestions = isCas(query) ? [query, ...names.filter(n => n !== query)] : names;
  return { results: webResults.results, web_error: webResults.error, pubchem: suggestions.slice(0, 6) };
}

module.exports = { search, fromAddress, fromCatalogue, fromPubchem, shortName };
