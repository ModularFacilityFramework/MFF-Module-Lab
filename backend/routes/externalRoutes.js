// The calls core and other modules make through coreApi.callModule. They give the
// little that is needed to name a piece of equipment, and change nothing.
//   GET /external/equipment      -> [{ id, name, serial_number, status, roomId }]
//   GET /external/equipment/:id  -> { id, name, serial_number, status, roomId }
// roomId is the number of the item's room in core's list of rooms, or null.
// id is the item's lab_assets id. Retired equipment is listed too: the caller
// decides what to do with it. A user's own direct call needs the Equipment page
// and shows only what that user may see; core lets a declared calling module
// through (req.delegatedFrom).
const express = require('express');
const { withConnection, handle, fail } = require('../lib/db');
const { visibleIds, onlyVisible } = require('../lib/equipmentGroups');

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

  return router;
}

module.exports = buildRouter;
