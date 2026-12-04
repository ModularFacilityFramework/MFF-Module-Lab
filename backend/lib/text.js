// Small text helpers for the chemical lookups.
const NAMED = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', deg: '°', ge: '≥', le: '≤', micro: 'µ', plusmn: '±', reg: '®', trade: '™', ndash: '–', mdash: '—' };

function decodeEntities(text) {
  return text.replace(/&(#x[0-9a-f]{1,6}|#\d{1,7}|[a-z]{2,8});/gi, (whole, entity) => {
    if (entity[0] !== '#') return NAMED[entity.toLowerCase()] ?? whole;
    const code = entity[1].toLowerCase() === 'x' ? parseInt(entity.slice(2), 16) : Number(entity.slice(1));
    return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : whole;
  });
}

// What a piece of HTML says, on one line.
// Subscripts and superscripts join their word: C<sub>3</sub> is C3.
const plain = (html) => decodeEntities(String(html || '').replace(/<\/?su[bp](\s[^>]*)?>/gi, '').replace(/<[^>]*>/g, ' '))
  .replace(/\s+/g, ' ').trim();

// Shortened to fit its database column.
const clip = (text, max) => {
  const value = String(text ?? '').trim();
  return value.length > max ? `${value.slice(0, max - 1).trim()}…` : value;
};

// A CAS number whose check digit is right.
function isCas(text) {
  const match = /^(\d{2,7})-(\d{2})-(\d)$/.exec(String(text || '').trim());
  if (!match) return false;
  const digits = (match[1] + match[2]).split('').reverse();
  const sum = digits.reduce((total, digit, i) => total + Number(digit) * (i + 1), 0);
  return sum % 10 === Number(match[3]);
}

const findCas = (text) => (String(text || '').match(/\b\d{2,7}-\d{2}-\d\b/g) || []).find(isCas) || null;

module.exports = { decodeEntities, plain, clip, isCas, findCas };
