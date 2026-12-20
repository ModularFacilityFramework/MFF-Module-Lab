// The paper puck form of a CryoEM PUCK: 12 positions, each holding one grid box.
// The grid box is CryoEM's record (Lab asks it through coreApi.callModule, for the
// signed-in user, and never writes to it). Lab keeps which box sat in which
// position, and since when, so the history of the puck is kept.
const { withConnection, withTransaction, fail } = require('./db');

// The kinds of CryoEM puck and how many wells each has.
const PUCK_KINDS = {
  'mitegen-gen2-cryoem': { label: 'MiTeGen Gen 2.0', wells: 12 },
  'moldim-cryoem': { label: 'Molecular Dimensions', wells: 11 }
};
const DEFAULT_KIND = 'mitegen-gen2-cryoem';
const wellsOf = (kind) => (PUCK_KINDS[kind] || PUCK_KINDS[DEFAULT_KIND]).wells;

// The kind of a puck, from its own row.
async function kindOf(conn, puckId) {
  const rows = await conn.query('SELECT kind FROM lab_cryoem_pucks WHERE asset_id = ?', [puckId]);
  return rows.length > 0 ? rows[0].kind : DEFAULT_KIND;
}

async function ask(coreApi, req, path, params) {
  return coreApi.callModule(req.headers.authorization, 'cryoem', 'GET', path, params ? { params } : undefined);
}

const text = (value) => (value === null || value === undefined ? null : String(value));

// What a grid box shows on the form: its number, protein, user and lab.
const summary = (box) => ({
  id: Number(box.id),
  number: text(box.number),
  protein: text(box.protein),
  userName: text(box.userName),
  lab: text(box.lab),
  // CryoEM's colour for the box, "#RRGGBB" (and its name); null draws it grey.
  colour: text(box.colour),
  colourName: text(box.colour_name),
  // The grid positions (1 to 4 from the notch) that hold grids, as CryoEM gives them; passed on to core's box drawing.
  clipped: Array.isArray(box.clipped) ? box.clipped : [],
  unclipped: Array.isArray(box.unclipped) ? box.unclipped : []
});

// The grid boxes CryoEM offers: [{ id, number, protein, userName, lab }].
async function listGridBoxes(coreApi, req) {
  const result = await ask(coreApi, req, '/external/grid-boxes');
  if (!result.ok || !Array.isArray(result.data)) {
    if (result.status === 403) throw fail(403, 'You do not have access to the CryoEM grid boxes.');
    console.error('[lab] CryoEM did not answer:', result.error || result.status);
    throw fail(503, 'The grid boxes could not be read from CryoEM. Try again.');
  }
  return result.data.map(summary);
}

// Map of grid box id to its summary for these ids; null if CryoEM could not say.
async function gridBoxesById(coreApi, req, ids) {
  if (ids.length === 0) return new Map();
  try {
    const result = await ask(coreApi, req, '/external/grid-boxes', { ids: ids.join(',') });
    if (result.ok && Array.isArray(result.data)) return new Map(result.data.map((box) => [Number(box.id), summary(box)]));
    console.error('[lab] could not read grid boxes:', result.error || result.status);
  } catch (err) {
    console.error('[lab] could not read grid boxes:', err.message);
  }
  return null;
}

async function userNames(coreApi) {
  try {
    const users = await coreApi.listUsers();
    return new Map(users.map((user) => {
      const full = [user.first_name, user.last_name].filter(Boolean).join(' ');
      return [user.id, full ? `${full} (${user.username})` : user.username];
    }));
  } catch (err) {
    console.error('[lab] could not list users:', err.message);
    return new Map();
  }
}

// Stored as the server's local time, read back as text: "2026-12-19T10:12:00".
const stamp = (value) => (value ? String(value).replace(' ', 'T') : null);

// Each CryoEM puck in the list with the name of its shelf, how many of its
// positions are filled and which grid boxes (numbers as placed).
async function withPuckInfo(coreApi, pool, req, rows) {
  if (rows.length === 0) return rows;
  const [shelves, placed] = await withConnection(pool, async (conn) => [
    await conn.query("SELECT id, name FROM lab_assets WHERE asset_type = 'puck_shelf'"),
    await conn.query('SELECT puck_asset_id, position, grid_box_id, grid_box_label FROM lab_cryoem_puck_positions WHERE removed_at IS NULL ORDER BY position')
  ]);
  // CryoEM's colour for each grid box in a well; none when CryoEM cannot say.
  const boxes = await gridBoxesById(coreApi, req, [...new Set(Array.from(placed).map((row) => row.grid_box_id))]);
  const shelfName = new Map(Array.from(shelves).map((shelf) => [shelf.id, shelf.name]));
  const byPuck = new Map();
  for (const row of placed) {
    if (!byPuck.has(row.puck_asset_id)) byPuck.set(row.puck_asset_id, []);
    byPuck.get(row.puck_asset_id).push(row);
  }
  return rows.map((row) => {
    const inPuck = byPuck.get(row.id) || [];
    return {
      ...row,
      capacity: wellsOf(row.kind),
      kind_label: (PUCK_KINDS[row.kind] || PUCK_KINDS[DEFAULT_KIND]).label,
      shelf_name: row.shelf_asset_id ? shelfName.get(row.shelf_asset_id) || null : null,
      filled: inPuck.length,
      // The 12 positions for the puck diagram: the grid box number in each, or null.
      positions: Array.from({ length: wellsOf(row.kind) }, (unused, index) => {
        const box = inPuck.find((entry) => entry.position === index + 1);
        if (!box) return null;
        const known = boxes ? boxes.get(box.grid_box_id) : null;
        return {
          id: box.grid_box_id,
          label: box.grid_box_label || 'grid box',
          colour: known ? known.colour : null,
          protein: known ? known.protein : null,
          clipped: known ? known.clipped : [],
          unclipped: known ? known.unclipped : []
        };
      }),
      boxes_text: inPuck.map((box) => `${box.position}: ${box.grid_box_label || 'grid box'}`).join(', ')
    };
  });
}

// The puck's 12 positions as they are now, and every row of its history, newest first.
// `box` is CryoEM's current record of the grid box, or null when CryoEM has no
// record or could not be asked (boxKnown false).
async function positionsOf(coreApi, pool, req, puckId) {
  const wells = wellsOf(await withConnection(pool, (conn) => kindOf(conn, puckId)));
  const rows = Array.from(await withConnection(pool, (conn) => conn.query(
    'SELECT id, position, grid_box_id, grid_box_label, placed_at, placed_by, removed_at, removed_by FROM lab_cryoem_puck_positions WHERE puck_asset_id = ? ORDER BY placed_at DESC, id DESC',
    [puckId]
  )));
  const boxes = await gridBoxesById(coreApi, req, [...new Set(rows.map((row) => row.grid_box_id))]);
  const names = await userNames(coreApi);
  const describe = (row) => ({
    id: row.id,
    position: row.position,
    gridBoxId: row.grid_box_id,
    number: row.grid_box_label,
    box: boxes ? boxes.get(row.grid_box_id) || null : null,
    boxKnown: !!boxes,
    placedAt: stamp(row.placed_at),
    placedBy: names.get(row.placed_by) || null,
    removedAt: stamp(row.removed_at),
    removedBy: names.get(row.removed_by) || null
  });
  const current = [];
  for (let position = 1; position <= wells; position += 1) {
    const row = rows.find((found) => found.position === position && !found.removed_at);
    current.push(row ? describe(row) : { position, gridBoxId: null, number: null, box: null, boxKnown: true });
  }
  return { positions: current, history: rows.map(describe), wells };
}

// Afterwards each position holds exactly the grid box given (null: empty). Only the
// positions that differ are touched: the old row is closed, the new one opened.
// `entries` is [{ position, gridBoxId }] for all 12 positions.
async function savePositions(coreApi, pool, req, puckId, entries) {
  const wells = wellsOf(await withConnection(pool, (conn) => kindOf(conn, puckId)));
  const ask12 = `Give the grid box of each of the ${wells} positions, or none.`;
  if (!Array.isArray(entries) || entries.length !== wells) throw fail(400, ask12);
  const wanted = new Map();
  for (const entry of entries) {
    const position = entry && entry.position;
    const id = entry ? entry.gridBoxId : undefined;
    if (!Number.isInteger(position) || position < 1 || position > wells || wanted.has(position)) throw fail(400, ask12);
    if (id !== null && !(Number.isInteger(id) && id > 0)) throw fail(400, 'Choose a grid box, or none, for each position.');
    wanted.set(position, id);
  }
  const used = [...wanted.values()].filter((id) => id !== null);
  if (new Set(used).size !== used.length) throw fail(400, 'A grid box can be in only one position.');

  await withTransaction(pool, async (conn) => {
    const open = Array.from(await conn.query(
      'SELECT id, position, grid_box_id FROM lab_cryoem_puck_positions WHERE puck_asset_id = ? AND removed_at IS NULL FOR UPDATE',
      [puckId]
    ));
    const nowIn = new Map(open.map((row) => [row.position, row]));
    const changes = [...wanted].filter(([position, id]) => {
      const row = nowIn.get(position);
      return (row ? row.grid_box_id : null) !== id;
    });
    if (changes.length === 0) return;

    // The boxes now being placed must exist in CryoEM.
    const placing = changes.map(([, id]) => id).filter((id) => id !== null);
    let boxes = new Map();
    if (placing.length > 0) {
      boxes = await gridBoxesById(coreApi, req, placing);
      if (!boxes) throw fail(503, 'CryoEM could not be reached, so the grid boxes were not changed. Try again.');
      for (const id of placing) if (!boxes.has(id)) throw fail(400, 'A grid box you chose no longer exists in CryoEM.');
      // One grid box is in one place: refuse one that is in another puck.
      const elsewhere = await conn.query(
        `SELECT p.position, a.name, p.grid_box_label FROM lab_cryoem_puck_positions p JOIN lab_assets a ON a.id = p.puck_asset_id
          WHERE p.removed_at IS NULL AND p.puck_asset_id <> ? AND p.grid_box_id IN (${placing.map(() => '?').join(',')}) LIMIT 1`,
        [puckId, ...placing]
      );
      if (elsewhere.length > 0) {
        const there = elsewhere[0];
        throw fail(409, `Grid box ${there.grid_box_label || ''} is already in position ${there.position} of ${there.name}. Take it out there first.`.replace('  ', ' '));
      }
    }
    for (const [position, id] of changes) {
      const row = nowIn.get(position);
      if (row) {
        await conn.query('UPDATE lab_cryoem_puck_positions SET removed_at = NOW(), removed_by = ? WHERE id = ?', [req.user.id, row.id]);
      }
      if (id !== null) {
        await conn.query(
          'INSERT INTO lab_cryoem_puck_positions (puck_asset_id, position, grid_box_id, grid_box_label, placed_by) VALUES (?, ?, ?, ?, ?)',
          [puckId, position, id, boxes.get(id).number, req.user.id]
        );
      }
    }
  });
}

module.exports = { PUCK_KINDS, DEFAULT_KIND, wellsOf, listGridBoxes, withPuckInfo, positionsOf, savePositions };
