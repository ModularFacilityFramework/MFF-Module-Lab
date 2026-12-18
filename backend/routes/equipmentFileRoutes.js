// The manual, SOP and picture attached to an item of equipment, and the cloud files
// they can be copied from. Reading needs the Equipment page; attaching, replacing
// and removing a file need write access to it. An item's id here is
// its lab_assets id, as in assetRoutes.js.
const express = require('express');
const files = require('../lib/files');
const { onlyVisible } = require('../lib/equipmentGroups');
const { withConnection, withTransaction, handle, fail, parseId } = require('../lib/db');

const COLUMNS = { manual: 'manual_file_path', sop: 'sop_file_path', picture: 'picture_file_path' };

function columnFor(slot) {
  if (!Object.prototype.hasOwnProperty.call(COLUMNS, slot)) throw fail(404, 'Not found.');
  return COLUMNS[slot];
}

function buildRouter(coreApi) {
  const router = express.Router();
  const { pool } = coreApi;
  const config = () => coreApi.getModuleConfig();
  const guard = [coreApi.authenticateToken, coreApi.requirePage('equipment')];
  // Everything that attaches, replaces or removes a file, and the listing of the
  // shared folder it can be attached from.
  const writer = [coreApi.authenticateToken, coreApi.requirePage('equipment', { level: 'write' })];

  async function findEquipment(conn, id, lock = '') {
    const rows = await conn.query(
      `SELECT c.id, c.manual_file_path, c.sop_file_path, c.picture_file_path FROM lab_assets a JOIN lab_equipment c ON c.asset_id = a.id
       WHERE a.id = ? AND a.asset_type = 'equipment' ${lock}`,
      [id]
    );
    if (rows.length === 0) throw fail(404, 'That item no longer exists.');
    return rows[0];
  }

  // A file is removed only when no item points at it any more.
  async function removeUnused(name) {
    if (!name) return;
    const rows = await withConnection(pool, (conn) => conn.query(
      'SELECT COUNT(*) AS n FROM lab_equipment WHERE manual_file_path = ? OR sop_file_path = ? OR picture_file_path = ?', [name, name, name]
    ));
    if (Number(rows[0].n) === 0) await files.remove(config(), name);
  }

  // Points one slot of an item at `name` (or nothing) and drops the old file.
  async function setFile(id, column, name) {
    const previous = await withTransaction(pool, async (conn) => {
      const item = await findEquipment(conn, id, 'FOR UPDATE');
      await conn.query(`UPDATE lab_equipment SET ${column} = ? WHERE id = ?`, [name, item.id]);
      return item[column];
    });
    if (previous !== name) await removeUnused(previous);
  }

  // Stores new contents and attaches them; nothing is left behind if that fails.
  async function attach(id, slot, originalName, data) {
    const column = columnFor(slot);
    await withConnection(pool, (conn) => findEquipment(conn, id));
    const name = await files.save(config(), slot, originalName, data);
    try {
      await setFile(id, column, name);
    } catch (err) {
      await files.remove(config(), name);
      throw err;
    }
    return { file: name };
  }

  router.get('/equipment/cloud-files', writer, handle(async (req, res) => {
    if (req.query.slot !== undefined) columnFor(req.query.slot);
    res.json(await files.cloudList(config(), req.query.path === undefined ? '' : req.query.path, req.query.slot));
  }));

  router.post('/equipment/:id/files/:slot/from-cloud', writer, handle(async (req, res) => {
    const id = parseId(req.params.id);
    columnFor(req.params.slot);
    const source = await files.cloudRead(config(), req.body && req.body.path, req.params.slot);
    res.json(await attach(id, req.params.slot, source.name, source.data));
  }));

  // The file itself is the request body; ?name= is what it was called.
  const readBody = express.raw({ type: 'application/octet-stream', limit: files.MAX_BYTES });
  function body(req, res, next) {
    readBody(req, res, (err) => {
      if (!err) return next();
      const refused = err.type === 'entity.too.large' ? files.tooLarge() : fail(400, 'The file did not arrive. Try again.');
      return res.status(refused.status).json({ error: refused.message });
    });
  }

  router.post('/equipment/:id/files/:slot', writer, body, handle(async (req, res) => {
    const id = parseId(req.params.id);
    if (!Buffer.isBuffer(req.body)) throw fail(400, 'That file is empty.');
    res.json(await attach(id, req.params.slot, req.query.name, req.body));
  }));

  router.get('/equipment/:id/files/:slot', [...guard, onlyVisible(coreApi)], handle(async (req, res) => {
    const id = parseId(req.params.id);
    const column = columnFor(req.params.slot);
    const item = await withConnection(pool, (conn) => findEquipment(conn, id));
    if (!item[column]) throw fail(404, 'No file is attached.');
    const { handle: file, size } = await files.openStored(config(), item[column]);
    const name = files.downloadName(item[column]);
    const plain = name.replace(/[^\x20-\x7e]|["\\]/g, '_');
    const encoded = encodeURIComponent(name).replace(/['()*]/g, c => `%${c.charCodeAt(0).toString(16).toUpperCase()}`);
    // Always a download: the browser must not open an attached file as a page.
    res.set({
      'Content-Type': 'application/octet-stream',
      'Content-Length': String(size),
      'Content-Disposition': `attachment; filename="${plain}"; filename*=UTF-8''${encoded}`,
      'X-Content-Type-Options': 'nosniff'
    });
    const stream = file.createReadStream();
    stream.on('error', () => res.destroy());
    res.on('close', () => stream.destroy());
    stream.pipe(res);
  }));

  router.delete('/equipment/:id/files/:slot', writer, handle(async (req, res) => {
    const id = parseId(req.params.id);
    await setFile(id, columnFor(req.params.slot), null);
    res.json({ file: null });
  }));

  // For assetRoutes: the files of a deleted item go too.
  async function removeAll(row) {
    await removeUnused(row.manual_file_path);
    await removeUnused(row.sop_file_path);
    await removeUnused(row.picture_file_path);
  }

  return { router, removeAll };
}

module.exports = buildRouter;
