// Core's equipment groups decide who may use an item. Lab asks core two things:
// which equipment a person may use, and which groups use an item. A core without
// equipment groups has neither, and Lab then behaves as before.
const { fail } = require('./db');

// These see every item, as does anyone with write on the Equipment page (they
// manage it). People who can only read it see what their groups give them.
const SEE_ALL = ['developer', 'administrator', 'facility_manager', 'facility_staff'];

// The ids of the equipment this request may see, or null for all of it. A call a
// module makes for someone (req.delegatedFrom) is not narrowed here.
async function visibleIds(coreApi, req) {
  if (!coreApi.equipment || req.delegatedFrom) return null;
  if ((req.user.roles || []).some((role) => SEE_ALL.includes(role))) return null;
  let mine;
  try {
    if (coreApi.hasPage && await coreApi.hasPage(req.user, 'equipment', { level: 'write' })) return null;
    mine = await coreApi.equipment.forUser(req.user);
  } catch (err) {
    console.error('[lab] could not check which equipment a user may use:', err.message);
    throw fail(503, 'Your equipment list could not be checked. Try again.');
  }
  return mine.all ? null : new Set(mine.equipment.map((item) => Number(item.equipmentId)));
}

// For a route on one item (:id): to anyone who may not see it, it is not there.
const onlyVisible = (coreApi) => async (req, res, next) => {
  try {
    const ids = await visibleIds(coreApi, req);
    if (ids && !ids.has(Number(req.params.id))) return res.status(404).json({ error: 'That item no longer exists.' });
    return next();
  } catch (err) {
    return res.status(err.status || 500).json({ error: err.status ? err.message : 'Something went wrong. Nothing was changed.' });
  }
};

// Throws, with the reason, when an item must not be deleted.
async function refuseIfUsed(coreApi, id) {
  if (!coreApi.equipment) return;
  let groups;
  try {
    groups = await coreApi.equipment.groupsUsing(id);
  } catch (err) {
    console.error('[lab] could not check the equipment groups of an item:', err.message);
    throw fail(503, 'Lab could not check whether an equipment group uses this item, so it was not deleted. Try again.');
  }
  if (groups.length === 0) return;
  const names = groups.map((group) => (group.archived ? `${group.name} (archived)` : group.name)).join(', ');
  const which = groups.length === 1 ? `equipment group ${names}` : `equipment groups ${names}`;
  throw fail(409, `This item is used by the ${which}, so it cannot be deleted. You can mark it as retired instead.`, { offer: 'retire' });
}

// Each item with `groups` (the names of the groups that use it, archived ones left
// out) and, when core can set it, `booking`: { grouped (some group uses it, archived
// or not), needed (a group that is not archived asks for a booking) }. A core
// without equipment groups, or one that cannot answer, gives neither: the list is
// still shown.
async function withGroups(coreApi, rows) {
  if (!coreApi.equipment || !coreApi.equipment.groupsUsing) return rows.map((row) => ({ ...row, groups: [] }));
  const canSet = typeof coreApi.equipment.setBookingNeeded === 'function';
  let failed = false;
  return Promise.all(rows.map(async (row) => {
    try {
      const used = await coreApi.equipment.groupsUsing(row.id);
      const active = used.filter((group) => !group.archived);
      const booking = canSet ? { grouped: used.length > 0, needed: active.some((group) => group.bookingNeeded === true) } : undefined;
      return { ...row, groups: active.map((group) => ({ id: group.id, name: group.name })), ...(booking ? { booking } : {}) };
    } catch (err) {
      if (!failed) console.error('[lab] could not read the equipment groups of the items:', err.message);
      failed = true;
      return { ...row, groups: [] };
    }
  }));
}

// Sets whether bookings are required for an item, in every group that uses it.
async function setBookingNeeded(coreApi, id, on, user) {
  if (!coreApi.equipment || typeof coreApi.equipment.setBookingNeeded !== 'function') {
    throw fail(503, 'Needs MFF-core 0.1.394 or later.');
  }
  try {
    await coreApi.equipment.setBookingNeeded(id, on, user);
  } catch (err) {
    if (err.status === 404) throw fail(404, 'This item is not in an equipment group.');
    console.error('[lab] could not set whether an item needs a booking:', err.message);
    throw fail(503, 'Whether this item needs a booking could not be changed. Try again.');
  }
}

module.exports = { visibleIds, onlyVisible, refuseIfUsed, withGroups, setBookingNeeded };
