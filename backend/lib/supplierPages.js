// What a chemical supplier's page says, the address of a catalogue number at each
// supplier, and the web search for supplier pages.
const web = require('./webFetch');
const { plain, clip, findCas, isCas } = require('./text');

function storageCondition(text) {
  const t = String(text).toLowerCase().replace(/[−–]/g, '-');
  if (/-\s?80/.test(t)) return '-80C';
  if (/-\s?20/.test(t)) return '-20C';
  if (/(^|[^\d.])(2\s?-\s?8|4)\s?(°|º|deg|c\b)|refrigerat|\bcold\b/.test(t)) return '4C';
  return 'RT';
}

// Specification tables: a label in one cell, its value in the next.
function tableFields(html, out) {
  const rows = html.match(/<tr[\s>][\s\S]{0,3000}?<\/tr>/gi) || [];
  for (const row of rows.slice(0, 400)) {
    const cells = row.match(/<(?:td|th)[\s>][\s\S]*?<\/(?:td|th)>/gi);
    if (!cells || cells.length < 2) continue;
    const label = plain(cells[0]).toLowerCase().replace(/[:*]+$/, '').trim();
    const value = plain(cells[1]);
    if (!label || !value || label.length > 60) continue;
    const set = (key, v = value) => { if (!out[key]) out[key] = v; };
    if (/\bcas\b/.test(label)) { if (findCas(value)) set('cas', findCas(value)); }
    else if (/molecular formula|empirical formula|^mf$|^formula/.test(label)) {
      // Some shops write "C__3H__4N__2 = 68.08": the underscores mark subscripts.
      const [formula, weight] = value.replace(/_+/g, '').split('=').map(part => part.trim());
      if (formula) set('molecular_formula', formula);
      if (/^\d+(\.\d+)?$/.test(weight || '')) set('molecular_weight', weight);
    }
    else if (/molecular weight|formula weight|^mw$|^fw$|molar mass/.test(label)) {
      const number = /\d+(\.\d+)?/.exec(value.replace(/,/g, ''));
      if (number) set('molecular_weight', number[0]);
    } else if (/purity|assay/.test(label)) set('purity');
    else if (/^grade/.test(label)) set('grade');
    else if (/^(physical )?(form|state)$|physical form|appearance/.test(label)) set('form');
    else if (/storage|^store/.test(label)) set('storage_condition', storageCondition(value));
    else if (/^ph($|\s|\()/.test(label)) set('ph');
    else if (/^pka/.test(label)) set('pka');
    else if (/^density/.test(label)) set('density');
  }
}

// The product described in the page's machine-readable block, when it has one.
function productData(html) {
  const blocks = html.match(/<script[^>]*application\/ld\+json[^>]*>[\s\S]*?<\/script>/gi) || [];
  for (const block of blocks) {
    try {
      const data = JSON.parse(block.replace(/^<script[^>]*>/i, '').replace(/<\/script>$/i, ''));
      const items = [data, ...(Array.isArray(data) ? data : []), ...((data && data['@graph']) || [])];
      const product = items.find(item => item && [].concat(item['@type']).includes('Product'));
      if (product) return product;
    } catch {
      // Not valid JSON: ignore the block.
    }
  }
  return {};
}

function meta(html, key) {
  const tags = html.match(/<meta\s[^>]{0,2000}>/gi) || [];
  for (const tag of tags) {
    const name = /(?:property|name)\s*=\s*"([^"]*)"/i.exec(tag);
    if (!name || name[1].toLowerCase() !== key) continue;
    const content = /content\s*=\s*"([^"]*)"/i.exec(tag);
    if (content) return plain(content[1]);
  }
  return '';
}

const SITE_NAMES = /\s*[|–—-]\s*(sigma[- ]aldrich|merck|thermo ?fisher[\w ]*|fisher scientific|vwr|avantor|alfa aesar|tci[\w ]*|abcam|fluorochem|cayman[\w ]*)\b.*$/i;
// A title without the shop's name or a CAS number tacked on.
const cleanTitle = (title) => title
  .replace(SITE_NAMES, '')
  .replace(/\s*\(CAS[^)]*\)/i, '')
  .replace(/\s*[|–—-]\s*(?:CAS\s*(?:No\.?)?\s*:?\s*)?\d{2,7}-\d{2}-\d\s*$/i, '')
  .trim();

// What can be read from a product page: { full_name, cas, ... }, only what is there.
function readPage(html, catalogNumber = '') {
  const out = {};
  const product = productData(html);
  const sigma = (id) => {
    const found = new RegExp(`data-testid="${id}"[^>]*>([\\s\\S]{0,300}?)</(?:div|p|span|td|dd|li|h[1-6])>`, 'i').exec(html);
    return found ? plain(found[1]) : '';
  };
  if (findCas(sigma('CAS-value'))) out.cas = findCas(sigma('CAS-value'));
  if (sigma('MF-value')) out.molecular_formula = sigma('MF-value');
  if (/^\d+(\.\d+)?/.test(sigma('MW-value'))) out.molecular_weight = /^\d+(\.\d+)?/.exec(sigma('MW-value'))[0];
  tableFields(html, out);

  const heading = /<h1[\s>][\s\S]{0,2000}?<\/h1>/i.exec(html);
  const title = /<title[^>]*>([\s\S]{0,500}?)<\/title>/i.exec(html);
  const names = [product.name, heading && plain(heading[0]), meta(html, 'og:title'), title && plain(title[1])];
  // A title that is only the catalogue number names nothing.
  const name = names.map(n => cleanTitle(plain(n || '')))
    .find(n => n.length > 2 && n.toLowerCase() !== catalogNumber.toLowerCase());
  if (name) out.full_name = name;

  const summary = [meta(html, 'description'), meta(html, 'og:description'), plain(product.description || '')];
  const everything = [...summary, meta(html, 'og:title'), title ? plain(title[1]) : ''].join(' ');
  if (!out.cas) {
    const labelled = /CAS(?:\s*(?:Number|No\.?|RN|#))?\s*[:)\]]?\s*(\d{2,7}-\d{2}-\d)/i.exec(everything);
    if (labelled && isCas(labelled[1])) out.cas = labelled[1];
  }
  if (!out.purity) {
    const purity = /Purity\s*[:-]?\s*([≥>~]?\s?\d{1,3}(?:\.\d+)?\s?%)/i.exec(everything);
    if (purity) out.purity = purity[1];
  }
  const description = summary.filter(Boolean).sort((a, b) => b.length - a.length)[0];
  if (description) out.description = description;

  const limits = { full_name: 500, molecular_formula: 100, purity: 100, grade: 100, form: 100, ph: 50, pka: 50, density: 50, description: 2000 };
  for (const [key, max] of Object.entries(limits)) if (out[key]) out[key] = clip(out[key], max);
  return out;
}

// The catalogue number in a product page's address, when it shows one.
function catalogNumberFrom(address) {
  const url = new URL(address);
  const domain = web.supplierDomain(url.hostname);
  const patterns = {
    'sigmaaldrich.com': /\/product\/(?:sigma|aldrich|supelco|fluka|mm|sial)\/([^/]+)/i,
    'thermofisher.com': /\/catalog\/product\/([^/]+)/i,
    'tcichemicals.com': /\/p\/([^/]+)/i,
    'caymanchem.com': /\/product\/(\d+)/i,
    'abcam.com': /\b(ab\d{3,})\b/i,
    'alfa.com': /\/catalog\/product\/([^/]+)/i
  };
  if (domain === 'fluorochem.co.uk') return url.searchParams.get('code') || '';
  const found = patterns[domain] && patterns[domain].exec(url.pathname);
  if (!found) return '';
  try {
    const number = decodeURIComponent(found[1]);
    return domain === 'sigmaaldrich.com' ? number.toUpperCase() : number;
  } catch {
    return '';
  }
}

// The addresses to try for a supplier's catalogue number, or null for a
// supplier Lab does not know how to look up.
function catalogueUrls(supplier, catalogNumber) {
  const s = String(supplier).toLowerCase();
  const n = encodeURIComponent(catalogNumber);
  if (/sigma|merck|aldrich/.test(s)) {
    return ['sigma', 'aldrich', 'supelco', 'fluka'].map(brand => `https://www.sigmaaldrich.com/GB/en/product/${brand}/${n.toLowerCase()}`);
  }
  if (/thermo|fisher/.test(s)) return [`https://www.thermofisher.com/order/catalog/product/${n}`];
  if (/vwr|avantor/.test(s)) return [`https://uk.vwr.com/store/search?keyword=${n}`];
  if (/alfa|aesar/.test(s)) return [`https://www.alfa.com/en/catalog/product/${n}/`];
  if (/tci/.test(s)) return [`https://www.tcichemicals.com/GB/en/p/${n}`];
  if (/abcam/.test(s)) return [`https://www.abcam.com/products/${n}`];
  if (/fluorochem/.test(s)) return [`https://www.fluorochem.co.uk/products/product?code=${n}`];
  if (/cayman/.test(s)) return [`https://www.caymanchem.com/product/${n}`];
  return null;
}

// One page: { ok: true, html, url } or { ok: false, reason, message }.
async function fetchProductPage(address) {
  const supplier = web.SUPPLIERS[web.supplierDomain(new URL(address).hostname)] || 'The supplier';
  let response;
  try {
    response = await web.get(address);
  } catch (err) {
    if (!(err instanceof web.FetchError)) throw err;
    return {
      ok: false,
      reason: err.reason,
      message: err.reason === 'refused' ? err.message : `${supplier}'s site did not send the page (${err.message.replace(/\.$/, '').toLowerCase()}).`
    };
  }
  const title = /<title[^>]*>([\s\S]{0,300}?)<\/title>/i.exec(response.body);
  const refusal = /access denied|just a moment|attention required|are you a robot|captcha|request blocked|page not found|\b404\b/i;
  if (response.status === 404 || (title && /page not found|\b404\b/i.test(title[1]))) {
    return { ok: false, reason: 'not_found', message: `${supplier} has no page at that address.` };
  }
  if (response.status !== 200 || (title && refusal.test(title[1]))) {
    return { ok: false, reason: 'blocked', message: `${supplier}'s site does not let this server read its pages.` };
  }
  return { ok: true, html: response.body, url: response.url };
}

// DuckDuckGo wraps each result's address in its own.
function resultAddress(href) {
  try {
    const url = new URL(plain(href), 'https://duckduckgo.com');
    return url.searchParams.get('uddg') || url.href;
  } catch {
    return '';
  }
}

function searchResults(html) {
  const results = [];
  const seen = new Set();
  // Each piece starts at a result's link; whatever came before has no such start.
  const blocks = html.split(/(?=<a[^>]{0,300}class="result__a")/i)
    .filter(block => /^<a[^>]{0,300}class="result__a"/i.test(block));
  for (const block of blocks) {
    const link = /^<a([^>]{0,2000})>([\s\S]{0,600}?)<\/a>/i.exec(block);
    const href = link && /href="([^"]+)"/i.exec(link[1]);
    if (!href) continue;
    const url = resultAddress(href[1]);
    let domain;
    try {
      web.allowedUrl(url);
      domain = web.supplierDomain(new URL(url).hostname);
    } catch {
      continue;
    }
    if (!domain || seen.has(url)) continue;
    seen.add(url);
    const snippet = /class="result__snippet"[^>]*>([\s\S]{0,1500}?)<\/a>/i.exec(block);
    results.push({
      title: clip(plain(link[2]), 200),
      url,
      snippet: snippet ? clip(plain(snippet[1]), 300) : '',
      supplier: web.SUPPLIERS[domain]
    });
    if (results.length === 8) break;
  }
  return results;
}

// Supplier pages for a name, CAS or catalogue number. { results, error }.
async function search(query) {
  const address = `https://html.duckduckgo.com/html/?q=${encodeURIComponent(`${query} chemical supplier product`)}`;
  try {
    const response = await web.get(address);
    if (response.status !== 200 || (!response.body.includes('result__a') && /anomaly|challenge|captcha/i.test(response.body))) {
      return { results: [], error: 'The web search is not answering this server at the moment.' };
    }
    return { results: searchResults(response.body), error: '' };
  } catch (err) {
    if (!(err instanceof web.FetchError)) throw err;
    return { results: [], error: 'The web search could not be reached.' };
  }
}

module.exports = { readPage, catalogNumberFrom, catalogueUrls, fetchProductPage, search, searchResults, storageCondition, cleanTitle };
