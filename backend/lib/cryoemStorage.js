// Where the CryoEM PUCKs are stored: the PUCK shelves with their slots (slot 1 is the
// bottom), the puck in each slot, and a free-text note of where a puck is now (for
// example "at Leeds facility over the break"). CryoEM's Storage tab reads and writes
// this through coreApi.callModule; Lab keeps it (pucks, shelves and positions have one source).
// A puck's slot is lab_cryoem_pucks.shelf_slot on its shelf (shelf_asset_id).
const { withConnection, withTransaction, insert, update, fail } = require('./db');
const { PUCK_KINDS, wellsOf, savePositions } = require('./cryoemPucks');
const { clean } = require('./fields');

// The statuses of a puck, as in its Edit window. 'in_use' means checked out.
const STATUSES = ['available', 'in_use', 'maintenance', 'retired', 'broken'];

const isoOf = (value) => (value ? new Date(value).toISOString() : null);

// Everything CryoEM needs of a puck: id (its lab_assets id), number (the puck number as
// entered, e.g. AG03148; a puck has no other name), kind, location note, version (for the conflict check) and its wells.
function describe(row, positionsOfPuck) {
  const wells = wellsOf(row.kind);
  const held = new Map((positionsOfPuck || []).map((entry) => [entry.position, entry]));
  return {
    id: row.id,
    number: row.puck_number || row.name,
    barcode: row.barcode || null,
    kind: row.kind,
    // 'in_use' is a puck that is checked out: it cannot be put in a slot.
    status: row.status,
    notes: row.notes || null,
    location: row.location || null,
    version: isoOf(row.updated_at),
    positions: Array.from({ length: wells }, (unused, index) => {
      const entry = held.get(index + 1);
      return { position: index + 1, boxId: entry ? entry.grid_box_id : null, boxNumber: entry ? entry.grid_box_label || null : null };
    })
  };
}

const PUCKS = `SELECT a.id, a.name, a.barcode, a.status, a.notes, a.updated_at, c.kind, c.puck_number, c.location, c.shelf_asset_id, c.shelf_slot
  FROM lab_assets a JOIN lab_cryoem_pucks c ON c.asset_id = a.id WHERE a.asset_type = 'cryoem_puck'`;

// { shelves: [{ id, name, slots: [{ slot, puck | null }] }], loose: [puck] }
// loose: the CryoEM PUCKs that are in no slot, to choose from when filling one.
// A shelf has as many slots as its capacity (or more, if a puck is in a higher slot).
async function readStorage(pool) {
  const { shelves, pucks, placed } = await withConnection(pool, async (conn) => ({
    shelves: Array.from(await conn.query(
      `SELECT a.id, a.name, s.capacity FROM lab_assets a JOIN lab_puck_shelves s ON s.asset_id = a.id
        WHERE a.asset_type = 'puck_shelf' ORDER BY a.name, a.id`
    )),
    pucks: Array.from(await conn.query(`${PUCKS} ORDER BY a.name, a.id`)),
    placed: Array.from(await conn.query('SELECT puck_asset_id, position, grid_box_id, grid_box_label FROM lab_cryoem_puck_positions WHERE removed_at IS NULL'))
  }));
  const byPuck = new Map();
  for (const row of placed) {
    if (!byPuck.has(row.puck_asset_id)) byPuck.set(row.puck_asset_id, []);
    byPuck.get(row.puck_asset_id).push(row);
  }
  const shelfIds = new Set(shelves.map((shelf) => shelf.id));
  const inSlot = (puck) => shelfIds.has(puck.shelf_asset_id) && Number.isInteger(puck.shelf_slot) && puck.shelf_slot >= 1;
  return {
    shelves: shelves.map((shelf) => {
      const here = pucks.filter((puck) => puck.shelf_asset_id === shelf.id && inSlot(puck));
      const count = Math.max(Number(shelf.capacity) || 0, ...here.map((puck) => puck.shelf_slot));
      return {
        id: shelf.id,
        name: shelf.name,
        slots: Array.from({ length: count }, (unused, index) => {
          const puck = here.find((entry) => entry.shelf_slot === index + 1);
          return { slot: index + 1, puck: puck ? describe(puck, byPuck.get(puck.id)) : null };
        })
      };
    }),
    loose: pucks.filter((puck) => !inSlot(puck)).map((puck) => describe(puck, byPuck.get(puck.id)))
  };
}

const isId = (value) => Number.isInteger(value) && value > 0;

// Puts a puck in a slot of a shelf (puckId), or empties the slot (null). A slot that
// holds another puck is refused: empty it first. A puck moves if it was somewhere else.
async function setSlot(pool, { shelfId, slot, puckId }) {
  if (!isId(shelfId) || !isId(slot) || slot > 200 || !(puckId === null || isId(puckId))) {
    throw fail(400, 'Give the shelf, the slot (1 is the bottom) and the puck, or null to empty the slot.');
  }
  await withTransaction(pool, async (conn) => {
    const shelf = await conn.query(
      "SELECT a.id, s.capacity FROM lab_assets a JOIN lab_puck_shelves s ON s.asset_id = a.id WHERE a.id = ? AND a.asset_type = 'puck_shelf' FOR UPDATE",
      [shelfId]
    );
    if (shelf.length === 0) throw fail(404, 'That shelf no longer exists.');
    const holder = await conn.query('SELECT asset_id FROM lab_cryoem_pucks WHERE shelf_asset_id = ? AND shelf_slot = ? FOR UPDATE', [shelfId, slot]);
    if (puckId === null) {
      if (holder.length > 0) await conn.query('UPDATE lab_cryoem_pucks SET shelf_asset_id = NULL, shelf_slot = NULL WHERE asset_id = ?', [holder[0].asset_id]);
      return;
    }
    const slots = Number(shelf[0].capacity) || 0;
    if (slot > slots) throw fail(400, `${slots === 0 ? 'This shelf has no slots yet. Set its capacity first.' : `This shelf has ${slots} slots.`}`);
    const puck = await conn.query(
      "SELECT a.status FROM lab_assets a JOIN lab_cryoem_pucks c ON c.asset_id = a.id WHERE a.id = ? AND a.asset_type = 'cryoem_puck' FOR UPDATE",
      [puckId]
    );
    if (puck.length === 0) throw fail(404, 'That CryoEM PUCK no longer exists.');
    if (puck[0].status === 'in_use') throw fail(409, 'This puck is checked out, so it cannot be put in storage. Check it back in first.', { code: 'checked_out' });
    if (holder.length > 0 && holder[0].asset_id !== puckId) throw fail(409, 'Another puck is in that slot. Take it out first.');
    await conn.query('UPDATE lab_cryoem_pucks SET shelf_asset_id = ?, shelf_slot = ? WHERE asset_id = ?', [shelfId, slot, puckId]);
  });
}

// Sets (or, with empty text, clears) the location note of a puck. `version` is what the
// caller last read; if the puck was changed since, nothing is saved (409).
async function setLocation(pool, puckId, { location, version }) {
  if (location !== null && typeof location !== 'string') throw fail(400, 'The location must be text, or null.');
  const text = location === null ? '' : location.trim();
  if (text.length > 255) throw fail(400, 'The location is longer than 255 characters.');
  const asked = version === undefined || version === null ? null : new Date(version).getTime();
  if (asked !== null && Number.isNaN(asked)) throw fail(400, 'The version is not one this puck gave.');
  return withTransaction(pool, async (conn) => {
    const rows = await conn.query(
      "SELECT a.updated_at FROM lab_assets a JOIN lab_cryoem_pucks c ON c.asset_id = a.id WHERE a.id = ? AND a.asset_type = 'cryoem_puck' FOR UPDATE",
      [puckId]
    );
    if (rows.length === 0) throw fail(404, 'That CryoEM PUCK no longer exists.');
    if (asked !== null && new Date(rows[0].updated_at).getTime() !== asked) throw fail(409, 'This puck has been changed since you read it. Read it again.');
    await conn.query('UPDATE lab_cryoem_pucks SET location = ? WHERE asset_id = ?', [text === '' ? null : text, puckId]);
    // Moves the puck's version on, so a caller holding the old one is refused.
    await conn.query('UPDATE lab_assets SET updated_at = NOW() WHERE id = ?', [puckId]);
    const after = await conn.query('SELECT updated_at FROM lab_assets WHERE id = ?', [puckId]);
    return { id: puckId, location: text === '' ? null : text, version: isoOf(after[0].updated_at) };
  });
}

// The name and capacity of a shelf, checked.
function shelfFields({ name, capacity }) {
  const title = typeof name === 'string' ? name.trim() : '';
  if (title === '' || title.length > 255) throw fail(400, 'Give the shelf a name of up to 255 characters.');
  if (!Number.isInteger(capacity) || capacity < 1 || capacity > 200) throw fail(400, 'Give the number of slots, from 1 to 200.');
  return { title, capacity };
}

// Adds a PUCK shelf with this many slots (its capacity). Answers as the shelf is in readStorage.
async function addShelf(pool, body) {
  const { title, capacity } = shelfFields(body);
  const id = await withTransaction(pool, async (conn) => {
    const assetId = await insert(conn, 'lab_assets', { asset_type: 'puck_shelf', name: title });
    await insert(conn, 'lab_puck_shelves', { asset_id: assetId, capacity });
    return assetId;
  });
  const { shelves } = await readStorage(pool);
  return shelves.find((shelf) => shelf.id === Number(id));
}

// Changes a shelf's name and number of slots. Fewer slots than the highest one that
// holds a puck is refused (409).
async function editShelf(pool, shelfId, body) {
  const { title, capacity } = shelfFields(body);
  await withTransaction(pool, async (conn) => {
    const shelf = await conn.query("SELECT id FROM lab_assets WHERE id = ? AND asset_type = 'puck_shelf' FOR UPDATE", [shelfId]);
    if (shelf.length === 0) throw fail(404, 'That shelf no longer exists.');
    const top = await conn.query('SELECT MAX(shelf_slot) AS slot FROM lab_cryoem_pucks WHERE shelf_asset_id = ?', [shelfId]);
    const highest = top.length > 0 && top[0].slot !== null ? Number(top[0].slot) : 0;
    if (capacity < highest) throw fail(409, `Slot ${highest} holds a puck, so the shelf needs at least ${highest} slots. Take that puck out first.`, { code: 'slot_in_use', highest });
    await conn.query('UPDATE lab_assets SET name = ? WHERE id = ?', [title, shelfId]);
    await conn.query('UPDATE lab_puck_shelves SET capacity = ? WHERE asset_id = ?', [capacity, shelfId]);
  });
  const { shelves } = await readStorage(pool);
  return shelves.find((shelf) => shelf.id === shelfId);
}

// One puck as readStorage gives it, or a 404.
async function readPuck(pool, puckId) {
  const { rows, placed } = await withConnection(pool, async (conn) => ({
    rows: Array.from(await conn.query(`${PUCKS} AND a.id = ?`, [puckId])),
    placed: Array.from(await conn.query('SELECT position, grid_box_id, grid_box_label FROM lab_cryoem_puck_positions WHERE puck_asset_id = ? AND removed_at IS NULL', [puckId]))
  }));
  if (rows.length === 0) throw fail(404, 'That CryoEM PUCK no longer exists.');
  return describe(rows[0], placed);
}

// Puts a grid box in one well of a puck, or empties the well (boxId null), with the same
// checks and history as the puck's Edit window. `version` is what the caller last read; a
// puck changed since is refused (409), and the puck's version moves on after a change.
async function setWell(coreApi, pool, req, puckId, position, { boxId, version }) {
  if (!Number.isInteger(position) || position < 1) throw fail(400, 'Give the well number, counted from 1.');
  if (!(boxId === null || (Number.isInteger(boxId) && boxId > 0))) throw fail(400, 'Choose a grid box, or none.');
  const asked = version === undefined || version === null ? null : new Date(version).getTime();
  if (asked !== null && Number.isNaN(asked)) throw fail(400, 'The version is not one this puck gave.');
  const now = await readPuck(pool, puckId);
  if (position > now.positions.length) throw fail(400, `A ${now.kind === 'moldim-cryoem' ? 'Molecular Dimensions' : 'MiTeGen Gen 2.0'} puck has ${now.positions.length} wells.`);
  if (asked !== null && new Date(now.version).getTime() !== asked) throw fail(409, 'This puck has been changed since you read it. Read it again.', { code: 'changed' });
  const entries = now.positions.map((well) => ({ position: well.position, gridBoxId: well.position === position ? boxId : well.boxId }));
  await savePositions(coreApi, pool, req, puckId, entries);
  await withConnection(pool, (conn) => conn.query('UPDATE lab_assets SET updated_at = NOW() WHERE id = ?', [puckId]));
  return readPuck(pool, puckId);
}

// The fields of a puck's Edit window that CryoEM's Storage tab changes: only what is sent is
// changed. number is the puck number (a puck has no other name); barcode and notes empty clear them.
const EDIT_SPEC = {
  puck_number: { type: 'text', max: 50, required: true, label: 'The puck number' },
  barcode: { type: 'text', max: 100, label: 'The barcode' },
  kind: { type: 'choice', choices: Object.keys(PUCK_KINDS), label: 'The kind' },
  status: { type: 'choice', choices: STATUSES, label: 'The status' },
  notes: { type: 'text', max: 16000, label: 'The notes' }
};

// Changes a puck as its Edit window does. `version` is what the caller last read; a puck changed
// since is refused (409 code 'changed'). A kind with fewer wells than a filled well is refused (400);
// a barcode another item has is refused (409 code 'duplicate_barcode'). Answers with the puck.
async function editPuck(pool, puckId, body) {
  const given = body && typeof body === 'object' ? body : {};
  const { version } = given;
  const asked = version === undefined || version === null ? null : new Date(version).getTime();
  if (asked !== null && Number.isNaN(asked)) throw fail(400, 'The version is not one this puck gave.');
  const sent = { ...given };
  if ('number' in sent) sent.puck_number = sent.number;
  const cleaned = clean(EDIT_SPEC, sent, { partial: true });
  if (cleaned.error) throw fail(400, cleaned.error);
  const values = cleaned.values;
  try {
    await withTransaction(pool, async (conn) => {
      const rows = await conn.query(
        "SELECT a.updated_at FROM lab_assets a JOIN lab_cryoem_pucks c ON c.asset_id = a.id WHERE a.id = ? AND a.asset_type = 'cryoem_puck' FOR UPDATE",
        [puckId]
      );
      if (rows.length === 0) throw fail(404, 'That CryoEM PUCK no longer exists.');
      if (asked !== null && new Date(rows[0].updated_at).getTime() !== asked) throw fail(409, 'This puck has been changed since you read it. Read it again.', { code: 'changed' });
      const child = {};
      const asset = {};
      if (values.puck_number !== undefined) { child.puck_number = values.puck_number; asset.name = values.puck_number; }
      if (values.kind !== undefined) {
        const wells = wellsOf(values.kind);
        const held = await conn.query('SELECT position FROM lab_cryoem_puck_positions WHERE puck_asset_id = ? AND removed_at IS NULL AND position > ? LIMIT 1', [puckId, wells]);
        if (held.length > 0) throw fail(400, `A ${PUCK_KINDS[values.kind].label} puck has ${wells} wells. Take the grid box out of position ${held[0].position} first, then change the kind.`, { code: 'wells_in_use' });
        child.kind = values.kind;
        child.capacity = wells;
      }
      if (values.barcode !== undefined) asset.barcode = values.barcode;
      if (values.status !== undefined) asset.status = values.status;
      if (values.notes !== undefined) asset.notes = values.notes;
      await update(conn, 'lab_cryoem_pucks', child, 'asset_id', puckId);
      await update(conn, 'lab_assets', { ...asset, updated_at: new Date() }, 'id', puckId);
    });
  } catch (err) {
    if (err.code === 'ER_DUP_ENTRY') throw fail(409, 'That barcode is already used by another item.', { code: 'duplicate_barcode' });
    throw err;
  }
  return readPuck(pool, puckId);
}

module.exports = { editPuck, STATUSES, readPuck, setWell, readStorage, setSlot, setLocation, addShelf, editShelf };
