// Periods when an item of equipment cannot be used. Bookings keeps them; Lab asks
// it (coreApi.callModule, on behalf of the signed-in user) and checks write access
// to the Equipment page itself, because Bookings does not.
const { fail } = require('./db');

const REASONS = ['Maintenance', 'Training', 'Malfunctioning', 'Calibration', 'Repair', 'Other'];
const MAX_NOTE = 500;
const keyFor = (id) => `lab:${id}`;

// The call to Bookings: its result, or { ok: false, status: 0 } when it cannot be reached.
async function ask(coreApi, req, method, path, opts) {
  if (typeof coreApi.callModule !== 'function') return { ok: false, status: 0, error: 'Bookings could not be reached.' };
  return coreApi.callModule(req.headers.authorization, 'bookings', method, path, opts);
}

// The running and coming periods of one item, or null when Bookings cannot say.
async function periodsOf(coreApi, req, id) {
  const result = await ask(coreApi, req, 'GET', '/external/unavailable', { params: { equipmentKey: keyFor(id) } });
  return result.ok && Array.isArray(result.data) ? result.data : null;
}

// Each item with `unavailable`: its periods. Bookings not installed or not
// answering gives none; the list is still shown.
async function withPeriods(coreApi, req, rows) {
  let failed = false;
  return Promise.all(rows.map(async (row) => {
    try {
      const periods = await periodsOf(coreApi, req, row.id);
      return { ...row, unavailable: periods || [] };
    } catch (err) {
      if (!failed) console.error('[lab] could not read the unavailable periods:', err.message);
      failed = true;
      return { ...row, unavailable: [] };
    }
  }));
}

// What Bookings is sent, or why it must not be.
function readPeriod(body, itemName, id) {
  const { start, end, reason } = body || {};
  const note = typeof body.note === 'string' ? body.note.trim() : '';
  const from = typeof start === 'string' ? new Date(start) : null;
  const to = typeof end === 'string' ? new Date(end) : null;
  if (!from || !to || Number.isNaN(from.getTime()) || Number.isNaN(to.getTime())) throw fail(400, 'Give a start and an end.');
  if (to <= from) throw fail(400, 'The end must be after the start.');
  if (!REASONS.includes(reason)) throw fail(400, 'Choose a reason.');
  if (reason === 'Other' && note === '') throw fail(400, 'Say what the reason is in the note.');
  if (note.length > MAX_NOTE) throw fail(400, `The note can be ${MAX_NOTE} characters at most.`);
  return {
    equipmentKey: keyFor(id),
    equipmentName: itemName,
    start: from.toISOString(),
    end: to.toISOString(),
    reason,
    ...(note ? { note } : {})
  };
}

// Bookings' own refusal is passed on in its words; anything else is "not reached".
function refused(result, fallback) {
  if (result.status >= 400 && result.status < 500 && result.error) return fail(result.status === 404 ? 404 : 400, result.error);
  console.error('[lab] Bookings did not answer:', result.error || result.status);
  return fail(503, fallback);
}

async function create(coreApi, req, itemName, id) {
  const period = readPeriod(req.body, itemName, id);
  const result = await ask(coreApi, req, 'POST', '/external/unavailable', { body: period });
  if (!result.ok) throw refused(result, 'Bookings could not be reached, so nothing was saved. Try again.');
  return result.data;
}

// Only a period of this item can be cancelled here.
async function cancel(coreApi, req, id, periodId) {
  const periods = await periodsOf(coreApi, req, id);
  if (periods === null) throw fail(503, 'Bookings could not be reached, so nothing was cancelled. Try again.');
  if (!periods.some((period) => String(period.id) === String(periodId))) throw fail(404, 'That period no longer exists.');
  const result = await ask(coreApi, req, 'DELETE', `/external/unavailable/${encodeURIComponent(periodId)}`);
  if (!result.ok && result.status !== 404) throw refused(result, 'Bookings could not be reached, so nothing was cancelled. Try again.');
}

module.exports = { REASONS, withPeriods, create, cancel };
