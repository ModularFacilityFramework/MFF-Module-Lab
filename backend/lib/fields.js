// Checks and tidies what a request sends before it reaches the database.
// A "spec" is { column: { type, max?, required?, choices?, label } }.

const isBlank = (v) => v === undefined || v === null || (typeof v === 'string' && v.trim() === '');

function isDate(text) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(text)) return false;
  const date = new Date(`${text}T00:00:00Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === text;
}

function convert(rule, value) {
  switch (rule.type) {
    case 'text': {
      if (typeof value !== 'string' && typeof value !== 'number') return { error: 'must be text' };
      const text = String(value).trim();
      return text.length > (rule.max || 65535) ? { error: `is longer than ${rule.max} characters` } : { value: text };
    }
    case 'int':
    case 'decimal': {
      const number = Number(value);
      const limit = rule.limit || (rule.type === 'int' ? 2147483647 : 99999999.99);
      if (typeof value === 'boolean' || !Number.isFinite(number) || number < 0 || number > limit) return { error: 'must be a number, 0 or more' };
      if (rule.type === 'int' && !Number.isInteger(number)) return { error: 'must be a whole number' };
      return { value: number };
    }
    case 'date':
      return typeof value === 'string' && isDate(value) ? { value } : { error: 'is not a valid date' };
    case 'choice':
      return rule.choices.includes(value) ? { value } : { error: 'is not one of the choices' };
    default:
      return { error: 'cannot be set' };
  }
}

// partial: only the columns present in the body are taken (an update).
// Returns { values } or { error }. A blank value becomes NULL.
function clean(spec, body, { partial = false } = {}) {
  const values = {};
  const source = body && typeof body === 'object' ? body : {};
  for (const [column, rule] of Object.entries(spec)) {
    const present = Object.prototype.hasOwnProperty.call(source, column);
    if (partial && !present) continue;
    const raw = source[column];
    if (isBlank(raw)) {
      if (rule.required) return { error: `${rule.label} is required` };
      // A choice column with a database default is left out of an insert.
      if (rule.type === 'choice') {
        if (partial) return { error: `${rule.label} is required` };
        continue;
      }
      values[column] = null;
      continue;
    }
    const result = convert(rule, raw);
    if (result.error) return { error: `${rule.label} ${result.error}` };
    values[column] = result.value;
  }
  return { values };
}

module.exports = { clean };
