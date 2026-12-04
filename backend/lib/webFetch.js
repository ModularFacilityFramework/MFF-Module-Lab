// The only way Lab reads the outside web (chemical lookups). Because a person can
// choose the address, it is limited:
//   - https on the standard port only;
//   - only the chemical suppliers, PubChem and the search page listed here,
//     checked again at every redirect;
//   - never an address on a private or local network;
//   - a size limit and a time limit.
const https = require('https');
const dns = require('dns');
const net = require('net');
const zlib = require('zlib');

// A supplier's domain and what it is called in Lab.
const SUPPLIERS = {
  'sigmaaldrich.com': 'Sigma-Aldrich',
  'merckgroup.com': 'Sigma-Aldrich',
  'thermofisher.com': 'Thermo Fisher',
  'fishersci.co.uk': 'Thermo Fisher',
  'fishersci.com': 'Thermo Fisher',
  'vwr.com': 'VWR',
  'alfa.com': 'Alfa Aesar',
  'tcichemicals.com': 'TCI Chemicals',
  'abcam.com': 'Abcam',
  'fluorochem.co.uk': 'Fluorochem',
  'caymanchem.com': 'Cayman Chemical'
};
// Exactly these hosts, with nothing added in front.
const OTHER_HOSTS = ['pubchem.ncbi.nlm.nih.gov', 'html.duckduckgo.com'];

// A plain program name: it does not pose as a browser, and says nothing about who
// is asking. A site that refuses it is reported to the user as refusing.
const USER_AGENT = 'chemical-lookup/1.0';
const MAX_REDIRECTS = 4;

const privateAddresses = new net.BlockList();
for (const [address, prefix] of [
  ['0.0.0.0', 8], ['10.0.0.0', 8], ['100.64.0.0', 10], ['127.0.0.0', 8], ['169.254.0.0', 16],
  ['172.16.0.0', 12], ['192.0.0.0', 24], ['192.168.0.0', 16], ['198.18.0.0', 15], ['224.0.0.0', 4], ['240.0.0.0', 4]
]) privateAddresses.addSubnet(address, prefix, 'ipv4');
for (const [address, prefix] of [['::', 128], ['::1', 128], ['fc00::', 7], ['fe80::', 10], ['ff00::', 8]]) {
  privateAddresses.addSubnet(address, prefix, 'ipv6');
}

function isPrivateAddress(address) {
  const family = net.isIP(address);
  if (family === 4) return privateAddresses.check(address, 'ipv4');
  // An IPv4 address written as IPv6 is refused whatever it is.
  if (family === 6) return address.toLowerCase().startsWith('::ffff:') || privateAddresses.check(address, 'ipv6');
  return true;
}

const supplierDomain = (host) =>
  Object.keys(SUPPLIERS).find(domain => host === domain || host.endsWith(`.${domain}`)) || null;

class FetchError extends Error {
  constructor(reason, message) {
    super(message);
    this.reason = reason; // 'refused' | 'timeout' | 'network' | 'toolarge'
  }
}

// The URL, or a FetchError when Lab may not read it.
function allowedUrl(text) {
  let url;
  try {
    url = new URL(text);
  } catch {
    throw new FetchError('refused', 'That is not a web address.');
  }
  const host = url.hostname.toLowerCase();
  if (url.protocol !== 'https:' || url.port !== '' || url.username || url.password ||
      !(supplierDomain(host) || OTHER_HOSTS.includes(host))) {
    throw new FetchError('refused', 'Only https pages of the listed chemical suppliers can be read.');
  }
  return url;
}

// Looks the name up and refuses it if any answer is a private address. This is the
// lookup the connection itself uses, so the answer cannot change in between.
function publicLookup(hostname, options, callback) {
  dns.lookup(hostname, { ...options, all: true }, (err, list) => {
    if (err) return callback(err);
    if (list.length === 0 || list.some(entry => isPrivateAddress(entry.address))) {
      return callback(new FetchError('refused', 'That address is not on the public internet.'));
    }
    return options && options.all ? callback(null, list) : callback(null, list[0].address, list[0].family);
  });
}

const DECODERS = { gzip: zlib.createGunzip, deflate: zlib.createInflate, br: zlib.createBrotliDecompress };

function once(url, { signal, maxBytes }) {
  return new Promise((resolve, reject) => {
    const failed = (err) => {
      if (err instanceof FetchError) return reject(err);
      if (signal.aborted) return reject(new FetchError('timeout', 'The site did not answer in time.'));
      return reject(new FetchError('network', 'The site could not be reached.'));
    };
    const request = https.get(url, {
      signal,
      // A fresh connection each time, so the address check below always applies.
      agent: false,
      lookup: publicLookup,
      headers: { 'User-Agent': USER_AGENT, Accept: 'text/html,application/json', 'Accept-Language': 'en-GB,en', 'Accept-Encoding': 'identity' }
    }, (response) => {
      const status = response.statusCode;
      if ([301, 302, 303, 307, 308].includes(status) && response.headers.location) {
        response.destroy();
        return resolve({ status, location: response.headers.location });
      }
      const encoding = response.headers['content-encoding'];
      const decoder = Object.prototype.hasOwnProperty.call(DECODERS, encoding) ? DECODERS[encoding] : null;
      const stream = decoder ? response.pipe(decoder()) : response;
      const chunks = [];
      let size = 0;
      stream.on('data', (chunk) => {
        size += chunk.length;
        if (size > maxBytes) {
          reject(new FetchError('toolarge', 'The page is too large to read.'));
          request.destroy();
          return;
        }
        chunks.push(chunk);
      });
      stream.on('end', () => resolve({ status, body: Buffer.concat(chunks).toString('utf8') }));
      stream.on('error', failed);
      response.on('error', failed);
      return undefined;
    });
    request.on('error', failed);
  });
}

// { status, url, body } after redirects. Throws FetchError.
async function get(address, { timeout = 12000, maxBytes = 4 * 1024 * 1024 } = {}) {
  const signal = AbortSignal.timeout(timeout);
  let url = allowedUrl(address);
  for (let hop = 0; hop <= MAX_REDIRECTS; hop += 1) {
    const response = await once(url, { signal, maxBytes });
    if (!response.location) return { status: response.status, url: url.href, body: response.body };
    url = allowedUrl(new URL(response.location, url).href);
  }
  throw new FetchError('network', 'The site redirected too many times.');
}

module.exports = { get, allowedUrl, isPrivateAddress, publicLookup, supplierDomain, SUPPLIERS, FetchError };
