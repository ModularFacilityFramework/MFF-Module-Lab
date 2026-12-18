// Core's equipment groups decide who may use an item. Lab asks core two things:
// which equipment a person may use, and which groups use an item.
const { fail } = require('./db');

// The ids of the equipment this request may see, or null for all of it. A call a
// module makes for someone (req.delegatedFrom) is not narrowed here.
async function visibleIds(coreApi, req) {
  // Staff see every item, as does anyone with write on the Equipment page (they
  // manage it). People who can only read it see what their groups give them.
  if (req.delegatedFrom || coreApi.isStaff(req.user)) return null;
  let mine;
  try {
    if (await coreApi.hasPage(req.user, 'equipment', { level: 'write' })) return null;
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
  let failed = false;
  return Promise.all(rows.map(async (row) => {
    try {
      const used = await coreApi.equipment.groupsUsing(row.id);
      const active = used.filter((group) => !group.archived);
      const booking = { grouped: used.length > 0, needed: active.some((group) => group.bookingNeeded === true) };
      // groupIds holds archived groups too, so editing the groups keeps them.
      return { ...row, groups: active.map((group) => ({ id: group.id, name: group.name })), groupIds: used.map((group) => group.id), booking };
    } catch (err) {
      if (!failed) console.error('[lab] could not read the equipment groups of the items:', err.message);
      failed = true;
      return { ...row, groups: [], groupIds: [] };
    }
  }));
}

// Sets whether bookings are required for an item, in every group that uses it.
async function setBookingNeeded(coreApi, id, on, user) {
  try {
    await coreApi.equipment.setBookingNeeded(id, on, user);
  } catch (err) {
    if (err.status === 404) throw fail(404, 'This item is not in an equipment group.');
    console.error('[lab] could not set whether an item needs a booking:', err.message);
    throw fail(503, 'Whether this item needs a booking could not be changed. Try again.');
  }
}

// Makes exactly these groups use the item. Core refuses, with a plain message, a
// group that already has another piece of equipment.
async function setGroups(coreApi, id, groupIds, user, name) {
  try {
    return await coreApi.equipment.setGroupsUsing(id, groupIds, user, name);
  } catch (err) {
    if ([400, 403, 404, 409].includes(err.status)) throw fail(err.status, err.message);
    console.error('[lab] could not set the equipment groups of an item:', err.message);
    throw fail(503, 'The equipment groups of this item could not be changed. Try again.');
  }
}

// Each item with `room`: { id, name } from core's rooms, or null when it has none
// or core cannot say. The id stays on the row either way.
async function withRooms(coreApi, rows) {
  let names = null;
  try {
    names = new Map((await coreApi.rooms.list()).map((room) => [Number(room.id), room.name]));
  } catch (err) {
    console.error('[lab] could not read the rooms:', err.message);
  }
  return rows.map((row) => {
    const name = names && row.room_id !== null && row.room_id !== undefined ? names.get(Number(row.room_id)) : undefined;
    return { ...row, room: name === undefined ? null : { id: row.room_id, name } };
  });
}

// Each item with `admins`: { users, groups, computers (the attached Windows computers),
// userIds, groupIds }, or null when core cannot say. Core keeps the one list.
async function withAdmins(coreApi, rows) {
  let failed = false;
  return Promise.all(rows.map(async (row) => {
    try {
      const found = await coreApi.equipment.adminsOf(row.id);
      return {
        ...row,
        admins: { ...found, userIds: found.users.map((user) => user.id), groupIds: found.groups.map((group) => group.id) }
      };
    } catch (err) {
      if (!failed) console.error('[lab] could not read the administrators of the items:', err.message);
      failed = true;
      return { ...row, admins: null };
    }
  }));
}

// Makes exactly these people and groups the administrators of the item. Core
// refuses with a plain message (400, 403, 409); that is passed on.
async function setAdmins(coreApi, id, userIds, groupIds, user) {
  try {
    return await coreApi.equipment.setAdmins(id, { userIds, groupIds }, user);
  } catch (err) {
    if ([400, 403, 404, 409].includes(err.status)) throw fail(err.status, err.message);
    console.error('[lab] could not set the administrators of an item:', err.message);
    throw fail(503, 'The administrators of this item could not be changed. Try again.');
  }
}

module.exports = { withAdmins, setAdmins, visibleIds, onlyVisible, refuseIfUsed, withGroups, withRooms, setBookingNeeded, setGroups };
