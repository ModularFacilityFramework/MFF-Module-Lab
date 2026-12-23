// The asset registers: equipment, X-ray PUCKs, CryoEM PUCKs, PUCK shelves and dry
// shippers. Each item is a row in lab_assets plus a row in its own typed table.
// An item's id in these routes is its lab_assets id. Every route needs the Lab
// page the register is on (Setup > Preferences > Access); changing anything needs
// write access to it. Equipment also follows
// core's equipment groups (lib/equipmentGroups.js).
const express = require('express');
const { clean } = require('../lib/fields');
const { visibleIds, refuseIfUsed, withGroups, withRooms, withAdmins, setBookingNeeded, setGroups, setAdmins } = require('../lib/equipmentGroups');
const { withPeriods } = require('../lib/unavailable');
const { withComputers, listComputers, setComputer } = require('../lib/computers');
const { PUCK_KINDS, DEFAULT_KIND, wellsOf, listGridBoxes, withPuckInfo, positionsOf, savePositions } = require('../lib/cryoemPucks');
const { withConnection, withTransaction, insert, update, handle, fail, parseId } = require('../lib/db');

const STATUSES = ['available', 'in_use', 'maintenance', 'retired', 'broken'];

const ASSET_SPEC = {
  name: { type: 'text', max: 255, required: true, label: 'Name' },
  barcode: { type: 'text', max: 100, label: 'Barcode' },
  cost_gbp: { type: 'decimal', label: 'Cost' },
  manufacturer: { type: 'text', max: 255, label: 'Manufacturer' },
  distributor: { type: 'text', max: 255, label: 'Distributor' },
  website: { type: 'text', max: 500, label: 'Website' },
  purchase_date: { type: 'date', label: 'Purchase date' },
  status: { type: 'choice', choices: STATUSES, label: 'Status' },
  notes: { type: 'text', max: 16000, label: 'Notes' }
};

// A puck has no name of its own: its name is its puck number, filled in by the server.
const PUCK_ASSET_SPEC = { ...ASSET_SPEC, name: { ...ASSET_SPEC.name, required: false } };

const CAPACITY = { capacity: { type: 'int', label: 'Capacity' } };

// extraColumns are read with the list but set by other routes.
const KINDS = {
  equipment: {
    assetType: 'equipment',
    table: 'lab_equipment',
    page: 'equipment',
    asset: { ...ASSET_SPEC, life_years: { type: 'int', limit: 1000, label: 'Life (years)' } },
    child: { serial_number: { type: 'text', max: 255, label: 'Serial number' }, room_id: { type: 'int', label: 'Room' } },
    extraColumns: ['manual_file_path', 'sop_file_path', 'picture_file_path']
  },
  'xray-pucks': {
    assetType: 'xray_puck',
    table: 'lab_xray_pucks',
    page: 'tools',
    asset: PUCK_ASSET_SPEC,
    child: { ...CAPACITY, puck_number: { type: 'text', max: 50, required: true, label: 'Puck number' } }
  },
  'cryoem-pucks': {
    assetType: 'cryoem_puck',
    table: 'lab_cryoem_pucks',
    page: 'tools',
    asset: PUCK_ASSET_SPEC,
    // The capacity follows from the kind (12 or 11 wells); it is set here, never typed.
    extraColumns: ['capacity'],
    child: {
      kind: { type: 'choice', choices: Object.keys(PUCK_KINDS), label: 'Kind' },
      puck_number: { type: 'text', max: 50, required: true, label: 'Puck number' },
      storage: { type: 'text', max: 255, label: 'Storage' },
      shelf_asset_id: { type: 'int', label: 'Shelf' }
    }
  },
  'puck-shelves': { assetType: 'puck_shelf', table: 'lab_puck_shelves', page: 'tools', asset: ASSET_SPEC, child: CAPACITY },
  'dry-shippers': {
    assetType: 'dry_shipper',
    table: 'lab_dry_shippers',
    page: 'tools',
    asset: ASSET_SPEC,
    child: {
      lifetime: { type: 'int', label: 'Lifetime' },
      volume: { type: 'decimal', label: 'Volume' },
      weight: { type: 'decimal', label: 'Weight' },
      holding_time: { type: 'int', label: 'Holding time' },
      retirement_date: { type: 'date', label: 'Retirement date' },
      dls_code: { type: 'text', max: 30, label: 'Diamond dewar code' }
    }
  }
};

// Diamond's dewar facility code, as DLS-BI-1234 or DLS-MX-1234.
const DLS_CODE = /^DLS-(BI|MX)-[A-Z0-9]{1,12}$/;

const DUPLICATE_BARCODE = 'That barcode is already used by another item.';

// onDelete: { <kind>: async (row) => void }, run after an item has been deleted.
function buildRouter(coreApi, { onDelete = {} } = {}) {
  const router = express.Router();
  const { pool } = coreApi;

  for (const [kind, def] of Object.entries(KINDS)) {
    const guard = [coreApi.authenticateToken, coreApi.requirePage(def.page)];
    // Adding, changing and deleting need write access to the page, not just read.
    const writer = [coreApi.authenticateToken, coreApi.requirePage(def.page, { level: 'write' })];
    const isEquipment = kind === 'equipment';
    const isPuck = kind === 'xray-pucks' || kind === 'cryoem-pucks';
    const columns = [
      ...['id', ...Object.keys(def.asset), 'created_at', 'updated_at'].map((column) => `a.${column}`),
      ...[...Object.keys(def.child), ...(def.extraColumns || [])].map((column) => `c.${column}`)
    ];

    // The typed row of an item of this kind, or a 404.
    async function findChild(conn, id) {
      const rows = await conn.query(
        `SELECT c.* FROM lab_assets a JOIN ${def.table} c ON c.asset_id = a.id WHERE a.id = ? AND a.asset_type = ? FOR UPDATE`,
        [id, def.assetType]
      );
      if (rows.length === 0) throw fail(404, 'That item no longer exists.');
      return rows[0];
    }

    function read(body, partial) {
      const asset = clean(def.asset, body, { partial });
      if (asset.error) throw fail(400, asset.error);
      const child = clean(def.child, body, { partial });
      if (child.error) throw fail(400, child.error);
      if (typeof child.values.dls_code === 'string') {
        child.values.dls_code = child.values.dls_code.toUpperCase().replace(/\s+/g, '');
        if (!DLS_CODE.test(child.values.dls_code)) throw fail(400, 'Diamond dewar code must look like DLS-BI-1234 or DLS-MX-1234.');
      }
      if (kind === 'cryoem-pucks') child.values.capacity = wellsOf(child.values.kind || (partial ? undefined : DEFAULT_KIND));
      if (kind === 'cryoem-pucks' && partial && !child.values.kind) delete child.values.capacity;
      if (isPuck && child.values.puck_number) asset.values.name = child.values.puck_number;
      else if (isPuck) delete asset.values.name;
      return { asset: asset.values, child: child.values };
    }

    // A puck that gets fewer wells must not have a grid box in a well that goes.
    async function checkWells(conn, id, child) {
      if (kind !== 'cryoem-pucks' || !child.kind) return;
      const wells = wellsOf(child.kind);
      const held = await conn.query('SELECT position FROM lab_cryoem_puck_positions WHERE puck_asset_id = ? AND removed_at IS NULL AND position > ? LIMIT 1', [id, wells]);
      if (held.length > 0) throw fail(400, `A ${PUCK_KINDS[child.kind].label} puck has ${wells} wells. Take the grid box out of position ${held[0].position} first and save, then change the kind.`);
    }

    // The shelf of a CryoEM PUCK must be one of the PUCK shelves.
    async function checkShelf(child) {
      if (kind !== 'cryoem-pucks' || child.shelf_asset_id === undefined || child.shelf_asset_id === null) return;
      const rows = await withConnection(pool, (conn) => conn.query("SELECT id FROM lab_assets WHERE id = ? AND asset_type = 'puck_shelf'", [child.shelf_asset_id]));
      if (rows.length === 0) throw fail(400, 'That shelf does not exist.');
    }

    // The room must be one of core's rooms.
    async function checkRoom(child) {
      if (!isEquipment || child.room_id === undefined || child.room_id === null) return;
      let room = null;
      try {
        room = await coreApi.rooms.item(child.room_id);
      } catch (err) {
        console.error('[lab] could not check a room:', err.message);
        throw fail(503, 'The room could not be checked. Try again.');
      }
      if (!room) throw fail(400, 'That room does not exist.');
    }

    router.get(`/${kind}`, guard, handle(async (req, res) => {
      const rows = await withConnection(pool, (conn) => conn.query(
        `SELECT ${columns.join(', ')} FROM lab_assets a JOIN ${def.table} c ON c.asset_id = a.id WHERE a.asset_type = ? ORDER BY a.name, a.id`,
        [def.assetType]
      ));
      const visible = isEquipment ? await visibleIds(coreApi, req) : null;
      let shown = Array.from(rows).filter((row) => !visible || visible.has(row.id));
      // A puck is shown by its number; one saved before the number was asked for shows its old name.
      if (isPuck) shown = shown.map((row) => ({ ...row, puck_number: row.puck_number || row.name }));
      if (kind === 'cryoem-pucks') return res.json(await withPuckInfo(coreApi, pool, req, shown));
      res.json(isEquipment ? await withPeriods(coreApi, req, await withComputers(coreApi, req, await withAdmins(coreApi, await withGroups(coreApi, await withRooms(coreApi, shown))))) : shown);
    }));

    router.post(`/${kind}`, writer, handle(async (req, res) => {
      const { asset, child } = read(req.body, false);
      await checkRoom(child);
      await checkShelf(child);
      const id = await withTransaction(pool, async (conn) => {
        const assetId = await insert(conn, 'lab_assets', { asset_type: def.assetType, ...asset });
        await insert(conn, def.table, { asset_id: assetId, ...child });
        return assetId;
      });
      res.status(201).json({ id });
    }, DUPLICATE_BARCODE));

    // Only what is sent is changed, so a status change touches nothing else.
    router.put(`/${kind}/:id`, writer, handle(async (req, res) => {
      const id = parseId(req.params.id);
      const { asset, child } = read(req.body, true);
      await checkRoom(child);
      await checkShelf(child);
      await withTransaction(pool, async (conn) => {
        const was = await findChild(conn, id);
        // A puck moved to another shelf in the form leaves its slot.
        if (kind === 'cryoem-pucks' && child.shelf_asset_id !== undefined && (child.shelf_asset_id || null) !== (was.shelf_asset_id || null)) child.shelf_slot = null;
        await checkWells(conn, id, child);
        await update(conn, 'lab_assets', asset, 'id', id);
        await update(conn, def.table, child, 'asset_id', id);
      });
      res.json({ id });
    }, DUPLICATE_BARCODE));

    // Equipment only: whether it must be booked, which core's equipment groups hold.
    if (isEquipment) {
      router.put('/equipment/:id/booking-needed', writer, handle(async (req, res) => {
        const id = parseId(req.params.id);
        const on = req.body && req.body.on;
        if (typeof on !== 'boolean') throw fail(400, 'Say whether a booking is required.');
        await withConnection(pool, (conn) => findChild(conn, id));
        await setBookingNeeded(coreApi, id, on, req.user);
        res.json({ id, on });
      }));

      // The administrators of the item: people and groups, which core keeps.
      router.put('/equipment/:id/admins', writer, handle(async (req, res) => {
        const id = parseId(req.params.id);
        const { userIds, groupIds } = req.body || {};
        const whole = (list) => Array.isArray(list) && list.every((value) => Number.isInteger(value) && value > 0);
        if (!whole(userIds) || !whole(groupIds)) throw fail(400, 'Say which people and groups administer this item.');
        await withConnection(pool, (conn) => findChild(conn, id));
        const result = await setAdmins(coreApi, id, [...new Set(userIds)], [...new Set(groupIds)], req.user);
        res.json({ id, admins: result });
      }));

      // The Windows computers Fleet offers, and the one linked to an item (Fleet holds the link).
      router.get('/equipment/computers', writer, handle(async (req, res) => {
        res.json(await listComputers(coreApi, req));
      }));

      router.put('/equipment/:id/computer', writer, handle(async (req, res) => {
        const id = parseId(req.params.id);
        const machineId = req.body ? req.body.machineId : undefined;
        if (machineId !== null && !(Number.isInteger(machineId) && machineId > 0)) throw fail(400, 'Choose a computer, or none.');
        await withConnection(pool, (conn) => findChild(conn, id));
        const previous = req.body.previous === undefined ? null : req.body.previous;
        if (previous !== null && !(Number.isInteger(previous) && previous > 0)) throw fail(400, 'Choose a computer, or none.');
        res.json({ id, computer: await setComputer(coreApi, req, id, machineId, previous) });
      }));

      // Which of core's equipment groups use the item; core holds this, not Lab.
      router.put('/equipment/:id/groups', writer, handle(async (req, res) => {
        const id = parseId(req.params.id);
        const ids = req.body && req.body.groupIds;
        if (!Array.isArray(ids) || !ids.every((groupId) => Number.isInteger(groupId) && groupId > 0)) throw fail(400, 'Say which groups use this item.');
        const [name] = await withConnection(pool, async (conn) => {
          await findChild(conn, id);
          return (await conn.query('SELECT name FROM lab_assets WHERE id = ?', [id])).map((row) => row.name);
        });
        const groups = await setGroups(coreApi, id, [...new Set(ids)], req.user, name);
        res.json({ id, groups });
      }));
    }

    // CryoEM PUCKs only: what is in each of the 12 positions (the grid boxes are CryoEM's).
    if (kind === 'cryoem-pucks') {
      router.get('/cryoem-pucks/grid-boxes', writer, handle(async (req, res) => {
        res.json(await listGridBoxes(coreApi, req));
      }));

      router.get('/cryoem-pucks/:id/positions', guard, handle(async (req, res) => {
        const id = parseId(req.params.id);
        await withConnection(pool, (conn) => findChild(conn, id));
        res.json(await positionsOf(coreApi, pool, req, id));
      }));

      router.put('/cryoem-pucks/:id/positions', writer, handle(async (req, res) => {
        const id = parseId(req.params.id);
        await withConnection(pool, (conn) => findChild(conn, id));
        await savePositions(coreApi, pool, req, id, req.body && req.body.positions);
        res.json({ id });
      }));
    }

    router.delete(`/${kind}/:id`, writer, handle(async (req, res) => {
      const id = parseId(req.params.id);
      if (isEquipment) await refuseIfUsed(coreApi, id);
      const row = await withTransaction(pool, async (conn) => {
        const found = await findChild(conn, id);
        // The typed row goes with it (ON DELETE CASCADE).
        await conn.query('DELETE FROM lab_assets WHERE id = ?', [id]);
        return found;
      });
      if (onDelete[kind]) await onDelete[kind](row);
      res.json({ id });
    }));
  }

  return router;
}

module.exports = buildRouter;
