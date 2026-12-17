// Lab's line in core's daily report: what is broken, in maintenance or past its
// expiry date now. Everyone who can open Lab reads it, whatever pages they have,
// so it holds counts only, never names.
const { withConnection } = require('./db');

const LINK = { label: 'Lab', path: '/dashboard?tab=lab' };
// The kinds Lab has a page for.
const TOOLS = ['xray_puck', 'cryoem_puck', 'dry_shipper', 'puck_shelf'];

const count = (n, one, many) => `${n} ${n === 1 ? one : many}`;

// The server's date as YYYY-MM-DD, to compare with an expiry date.
function today() {
  const now = new Date();
  return [now.getFullYear(), now.getMonth() + 1, now.getDate()].map((n) => String(n).padStart(2, '0')).join('-');
}

// null when there is nothing to say.
async function buildReport(pool) {
  const { assets, expired } = await withConnection(pool, async (conn) => ({
    assets: await conn.query(
      `SELECT asset_type, status, COUNT(*) AS n FROM lab_assets
       WHERE status IN ('broken', 'maintenance') AND asset_type IN (?) GROUP BY asset_type, status`,
      [['equipment', ...TOOLS]]
    ),
    expired: Number((await conn.query('SELECT COUNT(*) AS n FROM lab_chemical_instances WHERE expiry_date < ?', [today()]))[0].n)
  }));

  const total = (match) => assets.filter(match).reduce((sum, row) => sum + Number(row.n), 0);
  const equipment = total((row) => row.status === 'broken' && row.asset_type === 'equipment');
  const tools = total((row) => row.status === 'broken' && row.asset_type !== 'equipment');
  const maintenance = total((row) => row.status === 'maintenance');

  const parts = [];
  if (equipment) parts.push(`${count(equipment, 'piece', 'pieces')} of equipment broken`);
  if (tools) parts.push(`${count(tools, 'tool', 'tools')} broken`);
  if (maintenance) parts.push(`${count(maintenance, 'item', 'items')} in maintenance`);
  if (expired) parts.push(`${count(expired, 'chemical bottle', 'chemical bottles')} past ${expired === 1 ? 'its' : 'their'} expiry date`);
  if (parts.length === 0) return null;

  // Only what somebody should act on; something in maintenance is already in hand.
  const needs = [];
  const broken = equipment + tools;
  if (broken) needs.push({ text: `Repair or retire ${count(broken, 'broken item', 'broken items')}.`, link: LINK });
  if (expired) needs.push({ text: `Check ${count(expired, 'bottle', 'bottles')} past the expiry date.`, link: LINK });

  const last = parts.pop();
  const list = parts.length ? `${parts.join(', ')} and ${last}` : last;
  return { light: needs.length ? 'watch' : 'ok', sentence: `Lab has ${list}.`, needs };
}

// An older core has no daily report.
function register(coreApi) {
  if (coreApi.registerDailyReport) coreApi.registerDailyReport(() => buildReport(coreApi.pool), { area: 'people' });
}

module.exports = { register, buildReport };
