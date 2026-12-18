// The Windows computer linked to an item of equipment. Fleet keeps the link (the
// computer's equipment); Lab asks it (coreApi.callModule, for the signed-in user)
// and checks write access to the Equipment page itself, because Fleet does not.
const { fail } = require('./db');

async function ask(coreApi, req, method, path, opts) {
  return coreApi.callModule(req.headers.authorization, 'fleet', method, path, opts);
}

// Fleet's own refusal is passed on in its words; anything else is "not reached".
function refused(result, fallback) {
  if ([400, 404, 409].includes(result.status) && result.error) return fail(result.status, result.error);
  console.error('[lab] Fleet did not answer:', result.error || result.status);
  return fail(503, fallback);
}

// Each item with `computer`: { id, name } or null, and `computerKnown`: false when
// Fleet could not say (not installed or not answering). The list is still shown.
async function withComputers(coreApi, req, rows) {
  if (rows.length === 0) return rows;
  let found = null;
  try {
    const result = await ask(coreApi, req, 'GET', '/external/by-equipment', { params: { ids: rows.map((row) => row.id).join(',') } });
    if (result.ok && Array.isArray(result.data)) found = new Map(result.data.map((entry) => [Number(entry.equipmentId), entry]));
    else console.error('[lab] could not read the computers of the items:', result.error || result.status);
  } catch (err) {
    console.error('[lab] could not read the computers of the items:', err.message);
  }
  return rows.map((row) => {
    if (!found) return { ...row, computer: null, computerKnown: false };
    const entry = found.get(Number(row.id));
    return { ...row, computer: entry ? { id: entry.machineId, name: entry.name } : null, computerKnown: true };
  });
}

// The Windows computers that can be linked: [{ id, name, equipmentId, equipmentName }].
async function listComputers(coreApi, req) {
  const result = await ask(coreApi, req, 'GET', '/external/windows-pcs');
  if (!result.ok || !Array.isArray(result.data)) throw refused(result, 'The list of computers could not be read from Fleet. Try again.');
  return result.data;
}

// Links the computer to the item, or clears the item's link (machineId null).
// Fleet refuses a second computer on one item, so another computer already on it is unlinked first.
async function setComputer(coreApi, req, id, machineId) {
  if (machineId !== null) {
    const now = await ask(coreApi, req, 'GET', '/external/by-equipment', { params: { ids: String(id) } });
    if (!now.ok || !Array.isArray(now.data)) throw refused(now, 'Fleet could not be reached, so the computer was not changed. Try again.');
    const other = now.data.find((entry) => Number(entry.equipmentId) === Number(id) && Number(entry.machineId) !== machineId);
    if (other) {
      const cleared = await ask(coreApi, req, 'PUT', `/external/equipment/${id}/machine`, { body: { machineId: null } });
      if (!cleared.ok) throw refused(cleared, 'Fleet could not be reached, so the computer was not changed. Try again.');
    }
  }
  const result = await ask(coreApi, req, 'PUT', `/external/equipment/${id}/machine`, { body: { machineId } });
  if (!result.ok) throw refused(result, 'Fleet could not be reached, so the computer was not changed. Try again.');
  return result.data;
}

module.exports = { withComputers, listComputers, setComputer };
