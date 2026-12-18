// Making an item of equipment unavailable for a while (kept by Bookings). Making
// and cancelling a period need write access to the Equipment page.
const express = require('express');
const unavailable = require('../lib/unavailable');
const { withConnection, handle, fail, parseId } = require('../lib/db');

function buildRouter(coreApi) {
  const router = express.Router();
  const { pool } = coreApi;
  const writer = [coreApi.authenticateToken, coreApi.requirePage('equipment', { level: 'write' })];

  async function nameOf(id) {
    const rows = await withConnection(pool, (conn) => conn.query(
      "SELECT name FROM lab_assets WHERE id = ? AND asset_type = 'equipment'", [id]
    ));
    if (rows.length === 0) throw fail(404, 'That item no longer exists.');
    return rows[0].name;
  }

  router.post('/equipment/:id/unavailable', writer, handle(async (req, res) => {
    const id = parseId(req.params.id);
    const made = await unavailable.create(coreApi, req, await nameOf(id), id);
    res.status(201).json({ id: made && made.id, affected: (made && made.affected) || [] });
  }));

  router.delete('/equipment/:id/unavailable/:periodId', writer, handle(async (req, res) => {
    const id = parseId(req.params.id);
    await nameOf(id);
    await unavailable.cancel(coreApi, req, id, req.params.periodId);
    res.json({ id: req.params.periodId });
  }));

  return router;
}

module.exports = buildRouter;
