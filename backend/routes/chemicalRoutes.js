// Chemicals (a substance, one per CAS number), their bottles, and the lookups
// that help to fill them in. Every route needs the Chemicals page. A chemical is
// never deleted; a bottle can be.
const express = require('express');
const { clean } = require('../lib/fields');
const { withConnection, withTransaction, insert, update, handle, fail, parseId } = require('../lib/db');
const lookups = require('../lib/chemicalLookups');
const { parseBarcode } = require('../lib/barcode');

const STORAGE = ['RT', '4C', '-20C', '-80C'];

const text = (label, max) => ({ type: 'text', max, label });

const CHEMICAL_SPEC = {
  cas: text('CAS number', 20),
  short_name: { ...text('Short name', 100), required: true },
  full_name: { ...text('Full name', 500), required: true },
  iupac_name: text('IUPAC name', 500),
  synonyms: text('Synonyms', 16000),
  molecular_formula: text('Molecular formula', 100),
  molecular_weight: { type: 'decimal', limit: 999999, label: 'Molecular weight' },
  form: text('Form', 100),
  grade: text('Grade', 100),
  purity: text('Purity', 100),
  ph: text('pH', 50),
  pka: text('pKa', 50),
  density: text('Density', 50),
  melting_point: text('Melting point', 50),
  boiling_point: text('Boiling point', 50),
  storage_condition: { type: 'choice', choices: STORAGE, label: 'Storage condition' },
  description: text('Description', 16000),
  applications: text('Applications', 16000),
  smiles: text('SMILES', 16000),
  inchi: text('InChI', 16000),
  inchikey: text('InChIKey', 50),
  supplier_url: text('Supplier address', 500),
  pubchem_cid: { type: 'int', label: 'PubChem number' }
};

const INSTANCE_SPEC = {
  supplier: text('Supplier', 200),
  catalog_number: text('Catalogue number', 100),
  supplier_url: text('Supplier address', 500),
  lot_number: text('Lot number', 100),
  gtin: text('GTIN', 20),
  barcode_raw: text('Barcode', 500),
  quantity: { type: 'decimal', limit: 9999999, label: 'Quantity' },
  unit: text('Unit', 20),
  location: { type: 'choice', choices: STORAGE, required: true, label: 'Location' },
  location_detail: text('Location detail', 200),
  expiry_date: { type: 'date', label: 'Expiry date' },
  notes: text('Notes', 16000)
};

const CHEMICAL_COLUMNS = ['id', ...Object.keys(CHEMICAL_SPEC), 'ghs_hazards', 'pubchem_fetched_at', 'created_at', 'updated_at'];
const INSTANCE_COLUMNS = ['id', 'chemical_id', ...Object.keys(INSTANCE_SPEC), 'added_by', 'added_at', 'updated_at'];

function read(spec, body, partial) {
  const result = clean(spec, body, { partial });
  if (result.error) throw fail(400, result.error);
  return result.values;
}

// [{ code, statement }] as text for the database, null for none.
function hazardsText(list) {
  if (list === null || (Array.isArray(list) && list.length === 0)) return null;
  const bad = !Array.isArray(list) || list.length > 60 ||
    list.some(h => !h || typeof h.code !== 'string' || typeof h.statement !== 'string' || h.code.length > 60 || h.statement.length > 500);
  if (bad) throw fail(400, 'The hazard list is not valid.');
  return JSON.stringify(list.map(({ code, statement }) => ({ code, statement })));
}

function readChemical(body, partial) {
  const values = read(CHEMICAL_SPEC, body, partial);
  if (body && Object.prototype.hasOwnProperty.call(body, 'ghs_hazards')) values.ghs_hazards = hazardsText(body.ghs_hazards);
  if (body && body.pubchem_fetched === true) values.pubchem_fetched_at = new Date();
  return values;
}

function parsed(chemical) {
  let hazards = chemical.ghs_hazards;
  if (typeof hazards === 'string') {
    try {
      hazards = JSON.parse(hazards);
    } catch {
      hazards = null;
    }
  }
  return { ...chemical, ghs_hazards: Array.isArray(hazards) ? hazards : [] };
}

// A CAS number belongs to one chemical. The person is told which, so that the
// bottle can be added there instead.
async function refuseTakenCas(conn, cas, ownId = 0) {
  if (!cas) return;
  const rows = await conn.query('SELECT id, short_name FROM lab_chemicals WHERE cas = ? AND id <> ?', [cas, ownId]);
  if (rows.length > 0) {
    throw fail(409, `A chemical with this CAS number is already here: ${rows[0].short_name}.`, { code: 'cas_conflict', existing_id: rows[0].id });
  }
}

async function needChemical(conn, id) {
  const rows = await conn.query('SELECT id FROM lab_chemicals WHERE id = ? FOR UPDATE', [id]);
  if (rows.length === 0) throw fail(404, 'That chemical no longer exists.');
}

async function needInstance(conn, id) {
  const rows = await conn.query('SELECT id FROM lab_chemical_instances WHERE id = ? FOR UPDATE', [id]);
  if (rows.length === 0) throw fail(404, 'That bottle no longer exists.');
}

// A query parameter as one piece of text.
function parameter(req, name, label, max = 200) {
  const value = req.query[name];
  if (typeof value !== 'string' || value.trim() === '') throw fail(400, `${label} is required`);
  if (value.length > max) throw fail(400, `${label} is too long`);
  return value.trim();
}

const optional = (req, name) => (typeof req.query[name] === 'string' ? req.query[name].slice(0, 200) : '');

function buildRouter(coreApi) {
  const router = express.Router();
  const { pool } = coreApi;
  const guard = [coreApi.authenticateToken, coreApi.requirePage('chemicals')];
  // The lookups only fill in the add form.
  const writer = [coreApi.authenticateToken, coreApi.requirePage('chemicals', { level: 'write' })];
  const CAS_TAKEN = 'A chemical with this CAS number is already here.';

  // "First Last (username)" by core user id; no names if core cannot list them.
  async function userNames() {
    try {
      const users = await coreApi.listUsers();
      return new Map(users.map(u => {
        const full = [u.first_name, u.last_name].filter(Boolean).join(' ');
        return [u.id, full ? `${full} (${u.username})` : u.username];
      }));
    } catch (err) {
      console.error('[lab] could not list users:', err.message);
      return new Map();
    }
  }

  // All chemicals, or the one with this id, each with its bottles.
  async function withBottles(id) {
    const params = id ? [id] : [];
    const [chemicals, instances] = await withConnection(pool, async (conn) => [
      await conn.query(`SELECT ${CHEMICAL_COLUMNS.join(', ')} FROM lab_chemicals ${id ? 'WHERE id = ?' : ''} ORDER BY short_name, id`, params),
      await conn.query(`SELECT ${INSTANCE_COLUMNS.join(', ')} FROM lab_chemical_instances ${id ? 'WHERE chemical_id = ?' : ''} ORDER BY added_at, id`, params)
    ]);
    const names = await userNames();
    const byChemical = new Map();
    for (const instance of instances) {
      if (!byChemical.has(instance.chemical_id)) byChemical.set(instance.chemical_id, []);
      byChemical.get(instance.chemical_id).push({ ...instance, added_by_name: names.get(instance.added_by) || null });
    }
    return chemicals.map(chemical => ({ ...parsed(chemical), instances: byChemical.get(chemical.id) || [] }));
  }

  // --- Lookups (before /chemicals/:id) ---

  router.get('/chemicals/lookup/search', writer, handle(async (req, res) => {
    res.json(await lookups.search(parameter(req, 'q', 'Something to search for')));
  }));

  router.get('/chemicals/lookup/scrape', writer, handle(async (req, res) => {
    const url = parameter(req, 'url', 'The page address', 2000);
    res.json(await lookups.fromAddress(url, { title: optional(req, 'title'), query: optional(req, 'q') }));
  }));

  router.get('/chemicals/lookup/barcode', writer, handle(async (req, res) => {
    res.json(parseBarcode(parameter(req, 'code', 'A barcode', 500)));
  }));

  router.get('/chemicals/lookup/supplier', writer, handle(async (req, res) => {
    res.json(await lookups.fromCatalogue(parameter(req, 'supplier', 'A supplier'), parameter(req, 'catno', 'A catalogue number', 61)));
  }));

  router.get('/chemicals/lookup/pubchem', writer, handle(async (req, res) => {
    const found = await lookups.fromPubchem(parameter(req, 'cas', 'A CAS number or name'));
    if (!found) throw fail(404, 'PubChem does not know that CAS number or name.');
    res.json(found);
  }));

  // --- Chemicals and bottles ---

  router.get('/chemicals', guard, handle(async (req, res) => {
    res.json(await withBottles());
  }));

  router.get('/chemicals/:id', guard, handle(async (req, res) => {
    const [chemical] = await withBottles(parseId(req.params.id));
    if (!chemical) throw fail(404, 'That chemical no longer exists.');
    res.json(chemical);
  }));

  // A new chemical with its first bottle.
  router.post('/chemicals', guard, handle(async (req, res) => {
    const chemical = readChemical(req.body, false);
    const instance = read(INSTANCE_SPEC, req.body && req.body.instance, false);
    const created = await withTransaction(pool, async (conn) => {
      await refuseTakenCas(conn, chemical.cas);
      const id = await insert(conn, 'lab_chemicals', chemical);
      const instanceId = await insert(conn, 'lab_chemical_instances', { ...instance, chemical_id: id, added_by: req.user.id });
      return { id, instance_id: instanceId };
    });
    res.status(201).json(created);
  }, CAS_TAKEN));

  router.put('/chemicals/:id', guard, handle(async (req, res) => {
    const id = parseId(req.params.id);
    const chemical = readChemical(req.body, true);
    await withTransaction(pool, async (conn) => {
      await needChemical(conn, id);
      await refuseTakenCas(conn, chemical.cas, id);
      await update(conn, 'lab_chemicals', chemical, 'id', id);
    });
    res.json({ id });
  }, CAS_TAKEN));

  router.post('/chemicals/:id/instances', guard, handle(async (req, res) => {
    const id = parseId(req.params.id);
    const instance = read(INSTANCE_SPEC, req.body, false);
    const instanceId = await withTransaction(pool, async (conn) => {
      await needChemical(conn, id);
      return insert(conn, 'lab_chemical_instances', { ...instance, chemical_id: id, added_by: req.user.id });
    });
    res.status(201).json({ id: instanceId });
  }));

  router.put('/chemicals/instances/:iid', guard, handle(async (req, res) => {
    const id = parseId(req.params.iid);
    const instance = read(INSTANCE_SPEC, req.body, true);
    await withTransaction(pool, async (conn) => {
      await needInstance(conn, id);
      await update(conn, 'lab_chemical_instances', instance, 'id', id);
    });
    res.json({ id });
  }));

  router.delete('/chemicals/instances/:iid', guard, handle(async (req, res) => {
    const id = parseId(req.params.iid);
    await withTransaction(pool, async (conn) => {
      await needInstance(conn, id);
      await conn.query('DELETE FROM lab_chemical_instances WHERE id = ?', [id]);
    });
    res.json({ id });
  }));

  return router;
}

module.exports = buildRouter;
