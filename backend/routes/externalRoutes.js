// The calls core and other modules make through coreApi.callModule. They give the
// little that is needed to name a piece of equipment, and change nothing.
//   GET /external/equipment      -> [{ id, name, serial_number, status, roomId }]
//   GET /external/equipment/:id  -> { id, name, serial_number, status, roomId }
//   GET /external/cryoem-puck-positions?boxIds=1,2,3 -> [{ boxId, puckId, puckName, position }]
// is where each CryoEM grid box sits now (none asked: every box that is in a puck);
// a box in no puck is not listed. puckId is the puck's lab_assets id, position is 1-12.
// roomId is the number of the item's room in core's list of rooms, or null.
// id is the item's lab_assets id. Retired equipment is listed too: the caller
// decides what to do with it. A user's own direct call needs the Equipment page
// and shows only what that user may see; core lets a declared calling module
// through (req.delegatedFrom).
const express = require('express');
const { withConnection, handle, fail } = require('../lib/db');
const { visibleIds, onlyVisible } = require('../lib/equipmentGroups');
const { readStorage, setSlot, setLocation, addShelf, editShelf, setWell, readPuck, editPuck } = require('../lib/cryoemStorage');

const SELECT = `SELECT a.id, a.name, e.serial_number, a.status, e.room_id AS roomId
  FROM lab_assets a JOIN lab_equipment e ON e.asset_id = a.id
  WHERE a.asset_type = 'equipment'`;

function buildRouter(coreApi) {
  const router = express.Router();
  const { pool } = coreApi;
  const guard = [coreApi.authenticateToken, coreApi.requirePage('equipment')];

  router.get('/external/equipment', guard, handle(async (req, res) => {
    const rows = await withConnection(pool, (conn) => conn.query(`${SELECT} ORDER BY a.name, a.id`));
    const visible = await visibleIds(coreApi, req);
    res.json(Array.from(rows).filter((row) => !visible || visible.has(row.id)));
  }));

  // Asked before the visibility check, so a wrong id is 400 for everyone.
  const isId = (req, res, next) => (/^[1-9]\d{0,9}$/.test(req.params.id) ? next() : res.status(400).json({ error: 'That is not an equipment id.' }));

  router.get('/external/equipment/:id', [...guard, isId, onlyVisible(coreApi)], handle(async (req, res) => {
    const rows = await withConnection(pool, (conn) => conn.query(`${SELECT} AND a.id = ?`, [Number(req.params.id)]));
    if (rows.length === 0) throw fail(404, 'No equipment has that id.');
    res.json(rows[0]);
  }));

  // Where CryoEM grid boxes are stored. The Tools page, and a declared calling module.
  const tools = [coreApi.authenticateToken, coreApi.requirePage('tools')];
  router.get('/external/cryoem-puck-positions', tools, handle(async (req, res) => {
    let ids = null;
    if (typeof req.query.boxIds === 'string' && req.query.boxIds !== '') {
      ids = req.query.boxIds.split(',').map((text) => text.trim());
      if (ids.length > 1000 || !ids.every((text) => /^[1-9]\d{0,9}$/.test(text))) throw fail(400, 'boxIds must be grid box numbers separated by commas.');
      ids = ids.map(Number);
    }
    const rows = await withConnection(pool, (conn) => conn.query(
      `SELECT p.grid_box_id AS boxId, p.puck_asset_id AS puckId, a.name AS puckName, p.position
         FROM lab_cryoem_puck_positions p JOIN lab_assets a ON a.id = p.puck_asset_id
        WHERE p.removed_at IS NULL${ids ? ` AND p.grid_box_id IN (${ids.map(() => '?').join(',')})` : ''}
        ORDER BY p.grid_box_id`,
      ids || []
    ));
    res.json(Array.from(rows));
  }));

  // CryoEM's Storage tab: the PUCK shelves with their slots (1 is the bottom), the puck in each
  // slot with its note of where it is and its wells, and the pucks in no slot.
  //   GET /external/cryoem-storage -> { shelves: [{ id, name, slots: [{ slot, puck: { id, number, barcode, kind,
  //     location, version, positions: [{ position, boxId, boxNumber }] } | null }] }], loose: [puck] }
  //   PUT /external/cryoem-storage/slots { shelfId, slot, puckId | null } puts a puck in a slot, or empties it
  //   POST /external/cryoem-storage/shelves { name, capacity } adds a PUCK shelf with that many slots -> the shelf, as in the GET
  //   PUT /external/cryoem-storage/shelves/:id { name, capacity } changes a shelf -> the shelf; fewer slots than
  //     the highest one holding a puck is 409 { code: 'slot_in_use' }
  //   A puck's `status` is in the GET; 'in_use' (checked out) cannot go in a slot: 409 { code: 'checked_out' }
  //   PUT /external/cryoem-pucks/:id/positions/:position { boxId | null, version } puts a grid box in a well, or
  //     empties it (null) -> the puck as in the GET; same checks and history as the Edit window: a box already in
  //     another puck's well is 409 naming that puck and well; a box CryoEM no longer has is 400; a version that is
  //     not the puck's now is 409 { code: 'changed' }
  //   GET /external/cryoem-pucks/:id -> the puck as in the storage GET, with its `notes`
  //   PUT /external/cryoem-pucks/:id { number, barcode, kind, status, notes, version } changes a puck as its Edit window
  //     does (only what is sent) -> the puck; statuses: available, in_use (checked out), maintenance, retired, broken;
  //     kinds: mitegen-gen2-cryoem, moldim-cryoem; refusals: 400 empty/over-long number, a kind with fewer wells than a
  //     filled well { code: 'wells_in_use' }, 409 { code: 'changed' } stale version, 409 { code: 'duplicate_barcode' }
  //   PUT /external/cryoem-pucks/:id/location { location, version } sets the note (null or "" clears it);
  //     a version that is not the puck's now is refused with 409
  const writer = [coreApi.authenticateToken, coreApi.requirePage('tools', { level: 'write' })];
  router.get('/external/cryoem-storage', tools, handle(async (req, res) => {
    res.json(await readStorage(pool));
  }));

  router.put('/external/cryoem-storage/slots', writer, handle(async (req, res) => {
    await setSlot(pool, req.body || {});
    res.json(await readStorage(pool));
  }));

  router.post('/external/cryoem-storage/shelves', writer, handle(async (req, res) => {
    res.status(201).json(await addShelf(pool, req.body || {}));
  }));

  router.put('/external/cryoem-storage/shelves/:id', writer, handle(async (req, res) => {
    if (!/^[1-9]\d{0,9}$/.test(req.params.id)) throw fail(400, 'That is not a shelf id.');
    res.json(await editShelf(pool, Number(req.params.id), req.body || {}));
  }));

  router.put('/external/cryoem-pucks/:id/positions/:position', writer, handle(async (req, res) => {
    if (!/^[1-9]\d{0,9}$/.test(req.params.id) || !/^[1-9]\d{0,2}$/.test(req.params.position)) throw fail(400, 'That is not a puck and well number.');
    const body = req.body || {};
    res.json(await setWell(coreApi, pool, req, Number(req.params.id), Number(req.params.position), { boxId: body.boxId === undefined ? null : body.boxId, version: body.version }));
  }));

  router.get('/external/cryoem-pucks/:id', tools, handle(async (req, res) => {
    if (!/^[1-9]\d{0,9}$/.test(req.params.id)) throw fail(400, 'That is not a puck id.');
    res.json(await readPuck(pool, Number(req.params.id)));
  }));

  router.put('/external/cryoem-pucks/:id', writer, handle(async (req, res) => {
    if (!/^[1-9]\d{0,9}$/.test(req.params.id)) throw fail(400, 'That is not a puck id.');
    res.json(await editPuck(pool, Number(req.params.id), req.body));
  }));

  router.put('/external/cryoem-pucks/:id/location', writer, handle(async (req, res) => {
    if (!/^[1-9]\d{0,9}$/.test(req.params.id)) throw fail(400, 'That is not a puck id.');
    const body = req.body || {};
    res.json(await setLocation(pool, Number(req.params.id), { location: body.location === undefined ? null : body.location, version: body.version }));
  }));

  return router;
}

module.exports = buildRouter;
