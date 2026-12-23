// One asset register: its table (cards for equipment), and the popup for adding and editing. With read
// access only (canWrite false) an item can be viewed and its files downloaded;
// the server checks the same.
import React, { useCallback, useEffect, useRef, useState } from 'react';
import AssetForm from './AssetForm';
import CloudPicker from './CloudPicker';
import EquipmentCards, { periodText } from './EquipmentCards';
import UnavailableDialog, { isUnavailableDraft } from './UnavailableDialog';
import ComputerField from './ComputerField';
import PuckPositions from './PuckPositions';
import PuckDrawing from './PuckDrawing';
import FileFields from './FileFields';
import { displayName, downloadFile, filesUrl, refusal, uploadFile } from './attachments';
import { REGISTERS, DEFAULT_PUCK_KIND, formValues, statusLabel, wellsOf } from './registers';

const message = (error, fallback) =>
  (error && error.response && error.response.data && error.response.data.error) || fallback;

// The picture on a card is 4:3; it is kept at most this many pixels wide.
const PICTURE_ASPECT = 4 / 3;
const PICTURE_WIDTH = 800;

const SORT_TYPES = { number: 'number', date: 'date' };
const GONE = 'That item no longer exists.';

const isDraft = (saved) => saved === null || !!(saved && saved.values && saved.start);

// Which form a draft is: a new item, a copy of one, or an item being edited.
const formKey = (draft) => (draft.id === null ? draft.copyOf || 'new' : String(draft.id));
const isAside = (saved) => !!saved && typeof saved === 'object' && Object.values(saved).every(kept => kept && isDraft(kept));

// Everything a card says, as one lowercase text for the search box: the details,
// the groups, the booking line, the unavailable periods and the file names.
function cardText(register, dates, item) {
  const parts = register.fields.map(field => {
    const value = item[field.listKey || field.key];
    if (value === null || value === undefined || value === '') return '';
    if (field.type === 'date') return `${dates.formatDate(value)} ${value}`;
    if (field.type === 'status') return `${statusLabel(value)} ${value}`;
    return String(value);
  });
  for (const group of item.groups || []) parts.push(group.name);
  if (item.room) parts.push(item.room.name);
  if (item.computer) parts.push(item.computer.name);
  if (item.admins) parts.push(...item.admins.users.map(user => user.name), ...item.admins.groups.map(group => group.name));
  if (item.booking && item.booking.needed) parts.push('Booking required');
  for (const period of item.unavailable || []) parts.push(periodText(dates, period), period.note || '');
  for (const file of register.files || []) if (item[file.column]) parts.push(file.label, displayName(item[file.column]));
  return parts.join(' ').toLowerCase();
}

// Only a web address becomes a link.
const isWebAddress = (text) => /^https?:\/\//i.test(text);

// The drawing of an X-ray PUCK: a Unipuck, all 16 positions empty.
const EMPTY_UNIPUCK = Array.from({ length: 16 }, () => null);

function AssetRegister({ coreApi, kind, canWrite = true }) {
  const register = REGISTERS[kind];
  const { api, usePageState, useSortedRows, dates } = coreApi;
  const { SortHeader, HelpTip, ImageCropper, SearchBox, EquipmentGroupBoxes, EquipmentAdminBoxes } = coreApi.ui;
  const listed = register.fields.filter(field => field.list !== false);

  const [items, setItems] = useState(null);
  const [error, setError] = useState('');
  const [formError, setFormError] = useState('');
  const [busy, setBusy] = useState(false);
  // An item that could not be deleted and can be retired instead.
  const [retirable, setRetirable] = useState(0);
  const [cloudError, setCloudError] = useState('');
  // The open form: null, or { id (null when adding), base (the item's
  // updated_at when editing started), start (values then), values,
  // remove: { slot: true } files to take off on save, browse: slot of the open
  // cloud browser }.
  const [draft, setDraft, closeDraft] = usePageState(`lab.${kind}.draft`, null, isDraft);
  // Forms with typing in them that another form has taken the place of, by
  // formKey. Opening one again brings it back.
  const [aside, setAside] = usePageState(`lab.${kind}.aside`, {}, isAside);
  // The item a reader has open.
  const [viewed, setViewed] = usePageState(`lab.${kind}.view`, 0, value => Number.isInteger(value));
  // The popup for making an item unavailable: null, or { id, values, done }.
  const [period, setPeriod, closePeriod] = usePageState(`lab.${kind}.unavailable`, null, isUnavailableDraft);
  // Files chosen but not sent yet: { slot: File }. A reload would lose them, so
  // core's silent reload after an update waits while their form is open.
  const [chosen, setChosen] = useState({});
  // The picture being cropped, before it joins the chosen files: null or a File.
  const [cropping, setCropping] = useState(null);
  coreApi.useHoldReload(canWrite && !!draft && (Object.keys(chosen).length > 0 || !!cropping), 'A chosen file has not been sent yet. Save or cancel the form.');
  const mounted = useRef(true);
  // An item just added, which the list on screen may not have yet.
  const added = useRef(null);
  const files = register.files || [];

  const load = useCallback(async () => {
    try {
      const response = await api.get(`/lab/${kind}`);
      if (!mounted.current) return;
      setItems(response.data);
      setError('');
    } catch (err) {
      if (mounted.current) setError(message(err, 'The list could not be loaded.'));
    }
  }, [api, kind]);

  useEffect(() => {
    mounted.current = true;
    load();
    return () => { mounted.current = false; };
  }, [load]);

  // A kept form for an item that has since been deleted is dropped.
  const editing = draft && draft.id !== null && items ? items.find(item => item.id === draft.id) : null;
  const orphaned = !!(draft && draft.id !== null && items && !editing && draft.id !== added.current);
  useEffect(() => {
    if (orphaned) closeDraft();
  }, [orphaned, closeDraft]);

  // A kept popup for an item that has since been deleted is dropped.
  const periodItem = period && items ? items.find(item => item.id === period.id) : null;
  const periodOrphaned = !!(period && items && !periodItem);
  useEffect(() => {
    if (periodOrphaned) closePeriod();
  }, [periodOrphaned, closePeriod]);

  const columns = {};
  for (const field of listed) {
    columns[field.key] = {
      value: item => (field.type === 'status' ? statusLabel(item[field.key]) : item[field.listKey || field.key]),
      type: SORT_TYPES[field.type] || 'text'
    };
  }
  // Core's search: every word typed must be on the card or in the row. Kept per user.
  const found = coreApi.useSearchedRows(items || [], { rememberAs: `lab.${kind}`, text: item => cardText(register, dates, item) });
  const sorted = useSortedRows(found.rows, columns, { rememberAs: `lab.${kind}.table` });

  const removed = (draft && draft.remove) || {};
  const changed = !!draft && (
    JSON.stringify(draft.values) !== JSON.stringify(draft.start) ||
    JSON.stringify(draft.groups || []) !== JSON.stringify(draft.startGroups || []) ||
    !!draft.booking !== !!draft.startBooking ||
    (draft.computer || null) !== (draft.startComputer || null) ||
    JSON.stringify(draft.admins || null) !== JSON.stringify(draft.startAdmins || null) ||
    JSON.stringify(draft.positions || null) !== JSON.stringify(draft.startPositions || null) ||
    Object.keys(chosen).length > 0 ||
    Object.values(removed).some(Boolean)
  );

  function resetForm() {
    setFormError('');
    setCloudError('');
    setChosen({});
  }

  // Shows another form at once. The open one is set aside if something was typed
  // in it, so nothing is lost and nothing needs asking.
  function show(next) {
    const key = formKey(next);
    if (draft && !orphaned && formKey(draft) === key) return;
    const { [key]: kept, ...others } = aside;
    if (draft && !orphaned && changed) others[formKey(draft)] = { ...draft, browse: null };
    setAside(others);
    resetForm();
    setDraft(kept || next);
  }

  // The groups that use an item and whether it must be booked, as the form starts.
  const groupsOf = (item) => (register.groups && item && item.groupIds ? item.groupIds : []);
  const bookingOf = (item) => !!(register.groups && item && item.booking && item.booking.needed);
  // null when core could not say who administers the item: the section is then left out.
  const adminsOf = (item) => (register.groups ? (item && item.admins ? { userIds: item.admins.userIds, groupIds: item.admins.groupIds } : item ? null : { userIds: [], groupIds: [] }) : null);
  const computerOf = (item) => (register.groups && item && item.computer ? item.computer.id : null);

  function openForm(item) {
    const values = formValues(register.fields, item);
    show({
      id: item ? item.id : null, base: item ? item.updated_at : null, start: values, values,
      groups: groupsOf(item), startGroups: groupsOf(item), booking: bookingOf(item), startBooking: bookingOf(item),
      computer: computerOf(item), startComputer: computerOf(item),
      admins: adminsOf(item), startAdmins: adminsOf(item),
      // The grid box in each position: known once the popup has read them.
      positions: null, startPositions: null
    });
  }

  function openCopy(item) {
    // A barcode belongs to one item, so a copy starts without it.
    const values = { ...formValues(register.fields, item), barcode: '' };
    // A puck is identified by its number, so a copy starts without one; anything else gets "(Copy)".
    if ('puck_number' in values) values.puck_number = '';
    else values.name = `${item.name} (Copy)`.slice(0, 255);
    // A group has one piece of equipment, so a copy starts in no group.
    show({ id: null, copyOf: `copy-${item.id}`, base: null, start: formValues(register.fields, null), values, groups: [], startGroups: [], booking: false, startBooking: false, computer: null, startComputer: null, admins: adminsOf(null), startAdmins: adminsOf(null), positions: null, startPositions: null });
  }

  function cancel() {
    resetForm();
    closeDraft();
  }

  // The details first (a new item needs its number), then everything else at once:
  // the groups with the booking flag, the administrators, the computer and the files.
  // The popup closes when all have answered. A part that fails is named, and the
  // parts that went through are not sent again if the person saves once more.
  async function save() {
    setBusy(true);
    setFormError('');
    let id = draft.id;
    let notDone = '';
    const failures = [];
    const sent = {};
    const part = async (name, work) => {
      try {
        await work();
      } catch (err) {
        failures.push(`${name} could not be changed: ${message(err, 'It could not be saved.')}`);
      }
    };
    try {
      try {
        if (id === null) {
          id = (await api.post(`/lab/${kind}`, draft.values)).data.id;
          added.current = id;
          // The form now edits the new item, so saving again does not add it twice.
          setDraft(open => (open ? { ...open, id, base: null, start: open.values } : open));
        } else if (JSON.stringify(draft.values) !== JSON.stringify(draft.start)) {
          await api.put(`/lab/${kind}/${id}`, draft.values);
        }
      } catch (err) {
        setFormError(message(err, 'It could not be saved.'));
        return;
      }

      const tasks = [];
      if (register.groups) {
        const groups = draft.groups || [];
        const groupsChanged = JSON.stringify(groups) !== JSON.stringify(draft.startGroups || []);
        const bookingChanged = !!draft.booking !== !!draft.startBooking;
        if (groupsChanged) {
          tasks.push(part('The equipment groups', async () => {
            await api.put(`/lab/${kind}/${id}/groups`, { groupIds: groups });
            sent.startGroups = groups;
          }));
        }
        // The flag goes after the groups: a group must use the item for it to be set.
        if (groups.length > 0 && (groupsChanged || bookingChanged)) {
          const chain = groupsChanged ? tasks.pop() : Promise.resolve();
          tasks.push(chain.then(() => (failures.some(text => text.startsWith('The equipment groups'))
            ? undefined
            : part('Whether a booking is required', async () => {
              await api.put(`/lab/${kind}/${id}/booking-needed`, { on: !!draft.booking });
              sent.startBooking = !!draft.booking;
            }))));
        }
        if (draft.admins && JSON.stringify(draft.admins) !== JSON.stringify(draft.startAdmins || null)) {
          tasks.push(part('The administrators', async () => {
            const result = await api.put(`/lab/${kind}/${id}/admins`, draft.admins);
            sent.startAdmins = draft.admins;
            // A computer that is off keeps the old people until it is on again.
            const waiting = ((result.data.admins && result.data.admins.computers) || []).filter(computer => computer.notDone && computer.notDone.length > 0);
            if (waiting.length > 0) notDone = `The administrators are saved, but ${waiting.map(computer => computer.name).join(', ')} did not take every change yet (is it off?).`;
          }));
        }
        // Only when the Computer row was changed.
        if ((draft.computer || null) !== (draft.startComputer || null)) {
          tasks.push(part('The computer', async () => {
            await api.put(`/lab/${kind}/${id}/computer`, { machineId: draft.computer || null, previous: draft.startComputer || null });
            sent.startComputer = draft.computer || null;
          }));
        }
      }
      // The grid boxes of a CryoEM PUCK: all 12 positions are sent, the server changes the ones that differ.
      if (register.positions && draft.positions && JSON.stringify(draft.positions) !== JSON.stringify(draft.startPositions || null)) {
        tasks.push(part('The grid boxes', async () => {
          // One entry for each well of the puck's kind (the kind may just have been changed).
          const wells = wellsOf(draft.values.kind);
          await api.put(`/lab/${kind}/${id}/positions`, { positions: Array.from({ length: wells }, (unused, index) => ({ position: index + 1, gridBoxId: draft.positions[index] || null })) });
          sent.startPositions = draft.positions;
        }));
      }
      for (const { slot, label } of files) {
        if (chosen[slot]) {
          tasks.push(part(`The ${label} file`, async () => {
            await uploadFile(api, id, slot, chosen[slot]);
            setChosen(({ [slot]: done, ...rest }) => rest);
          }));
        } else if (removed[slot]) {
          tasks.push(part(`The ${label} file`, async () => {
            await api.delete(filesUrl(id, slot));
            markRemoval(slot, false);
          }));
        }
      }
      await Promise.all(tasks);

      if (failures.length === 0) {
        resetForm();
        closeDraft();
        // The list is read again in the background; the popup does not wait for it.
        load().then(() => { if (notDone && mounted.current) setError(notDone); });
      } else {
        // What went through is not asked again; the popup stays open for the rest.
        setDraft(open => (open ? { ...open, ...sent, start: open.values } : open));
        load();
        if (mounted.current) setFormError(`The details were saved, but ${failures.join(' ')}`);
      }
    } finally {
      if (mounted.current) setBusy(false);
    }
  }

  function chooseFile(slot, file) {
    setFormError(file ? refusal(file, slot) : '');
    // A picture is cropped first; what is kept is the cropped part, scaled down.
    if (file && slot === 'picture' && !refusal(file, slot)) {
      setCropping(file);
      return;
    }
    setChosen(({ [slot]: previous, ...rest }) => (file && !refusal(file, slot) ? { ...rest, [slot]: file } : rest));
  }

  function pictureCropped(blob, name) {
    setCropping(null);
    setChosen(rest => ({ ...rest, picture: new File([blob], name, { type: blob.type }) }));
  }

  const markRemoval = (slot, mark) =>
    setDraft(open => (open ? { ...open, remove: { ...open.remove, [slot]: mark } } : open));

  function browse(slot) {
    setCloudError('');
    setDraft(open => (open ? { ...open, browse: slot } : open));
  }

  async function attachFromCloud(path) {
    const { id, browse: slot } = draft;
    setBusy(true);
    setCloudError('');
    try {
      await api.post(`${filesUrl(id, slot)}/from-cloud`, { path });
      // It replaces whatever was waiting for this slot.
      setChosen(({ [slot]: previous, ...rest }) => rest);
      setDraft(open => (open ? { ...open, browse: null, remove: { ...open.remove, [slot]: false } } : open));
      await load();
    } catch (err) {
      if (mounted.current) setCloudError(message(err, 'The file could not be attached.'));
    } finally {
      if (mounted.current) setBusy(false);
    }
  }

  async function download(item, slot, stored) {
    setError('');
    const why = await downloadFile(api, item.id, slot, stored);
    if (why && mounted.current) setError(why);
  }

  async function act(work) {
    setBusy(true);
    setError('');
    setRetirable(0);
    try {
      await work();
      await load();
    } catch (err) {
      const text = message(err, 'That did not work.');
      if (text === GONE) await load();
      if (mounted.current) setError(text);
    } finally {
      if (mounted.current) setBusy(false);
    }
  }

  function setStatus(item, status) {
    act(async () => {
      await api.put(`/lab/${kind}/${item.id}`, { status });
      // A form on the same item, open or set aside, must not put the old status back.
      const withStatus = form => (form && form.id === item.id
        ? { ...form, base: null, start: { ...form.start, status }, values: { ...form.values, status } }
        : form);
      setDraft(withStatus);
      setAside(kept => (kept[item.id] ? { ...kept, [item.id]: withStatus(kept[item.id]) } : kept));
    });
  }

  function openUnavailable(item) {
    if (period && period.id === item.id) return;
    const start = dates.toIsoDateTime(new Date());
    setPeriod({ id: item.id, values: { start, end: '', reason: '', note: '' } });
  }

  function cancelPeriod(item, found) {
    act(() => api.delete(`/lab/${kind}/${item.id}/unavailable/${found.id}`));
  }

  // Whether the item needs a booking is kept in core's equipment groups.
  function setBooking(item, on) {
    act(() => api.put(`/lab/${kind}/${item.id}/booking-needed`, { on }));
  }

  function remove(item) {
    const attached = files.some(file => item[file.column]) ? ' Its attached files are deleted too.' : '';
    if (!window.confirm(`Delete "${item.name}"? This cannot be undone.${attached}`)) return;
    act(async () => {
      try {
        await api.delete(`/lab/${kind}/${item.id}`);
      } catch (err) {
        // In use by an equipment group: the server says why and what can be done.
        if (err.response && err.response.data && err.response.data.offer === 'retire') setRetirable(item.id);
        throw err;
      }
      if (draft && draft.id === item.id) closeDraft();
      setAside(({ [item.id]: gone, ...kept }) => kept);
    });
  }

  function shown(field, item) {
    // A CryoEM PUCK shows its grid boxes as the puck seen from above.
    if (kind === 'cryoem-pucks' && field.key === 'boxes_text' && Array.isArray(item.positions)) {
      return (
        <PuckDrawing
          coreApi={coreApi}
          kind={item.kind || DEFAULT_PUCK_KIND}
          wells={item.positions}
          size={canWrite ? 170 : 220}
          stateKey={`lab.cryoem-pucks.box.${item.id}`}
        />
      );
    }
    const value = item[field.listKey || field.key];
    if (value === null || value === undefined || value === '') return '';
    if (field.type === 'date') return dates.formatDate(value);
    if (field.type === 'status') return statusLabel(value);
    if (field.type === 'url') {
      return isWebAddress(value) ? <a href={value} rel="noreferrer">Link</a> : value;
    }
    return value;
  }

  if (!items) {
    return error
      ? <div className="mff-error" role="alert">{error}</div>
      : <div className="mff-loading">Loading...</div>;
  }

  const staleForm = editing && draft.base && editing.updated_at !== draft.base;
  const viewing = canWrite ? null : items.find(item => item.id === viewed);

  return (
    <div>
      <div className="mff-toolbar">
        {canWrite && <button type="button" className="mff-btn mff-btn-primary" onClick={() => openForm(null)}>+ {register.addLabel}</button>}
        <SearchBox search={found} placeholder={register.cards ? 'Search equipment' : `Search ${register.noun}s`} />
        <HelpTip module="lab" tab={register.page} tipKey="search" />
      </div>

      {viewing && (
        <div className="mff-box" role="group" aria-label={viewing.name}>
          <div className="mff-box-head"><div className="mff-box-title">{viewing.name}</div></div>
          <div className="mff-form-grid">
            {register.fields.map(field => (
              <div key={field.key} style={field.type === 'notes' ? { gridColumn: '1 / -1' } : undefined}>
                <div className="mff-label">{field.label}</div>
                <div style={{ fontSize: '13px', whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>{shown(field, viewing) || '—'}</div>
              </div>
            ))}
          </div>
          {register.drawing && (
            <div style={{ marginTop: '12px' }}>
              <PuckDrawing coreApi={coreApi} kind={register.drawing} wells={EMPTY_UNIPUCK} size={220} stateKey={`lab.${kind}.box.${viewing.id}`} />
            </div>
          )}
          <div style={{ marginTop: '12px' }}>
            <button type="button" className="mff-btn" onClick={() => setViewed(0)}>Close</button>
          </div>
        </div>
      )}

      {canWrite && cropping && (
        <ImageCropper
          file={cropping}
          aspect={PICTURE_ASPECT}
          maxWidth={PICTURE_WIDTH}
          maxHeight={Math.round(PICTURE_WIDTH / PICTURE_ASPECT)}
          onDone={pictureCropped}
          onCancel={() => setCropping(null)}
        />
      )}

      {canWrite && draft && !orphaned && !cropping && !(editing && draft.browse) && (
        <AssetForm
          // A new key for another item, so nothing typed in one form shows in the next.
          key={draft.id === null ? 'new' : draft.id}
          coreApi={coreApi}
          register={register}
          roomName={editing && editing.room ? editing.room.name : undefined}
          title={draft.id === null ? register.addLabel : `Edit ${register.noun}`}
          values={draft.values}
          onChange={(key, value) => setDraft(open => (open ? { ...open, values: { ...open.values, [key]: value } } : open))}
          onSave={save}
          onCancel={() => { if (!busy) cancel(); }}
          saving={busy}
          error={formError}
          warning={staleForm ? 'This item has been changed since you started editing it. Saving replaces those changes with what is in this form.' : ''}
        >
          {register.groups && (
            <div style={{ marginTop: '12px' }}>
              <div className="mff-label">
                <HelpTip module="lab" tab={register.page} tipKey="groups">Equipment groups that use this item</HelpTip>
              </div>
              <EquipmentGroupBoxes
                value={draft.groups || []}
                disabled={busy}
                onChange={ids => setDraft(open => (open ? { ...open, groups: ids } : open))}
              />
              <label className="mff-check" style={{ display: 'block', marginTop: '8px' }}>
                <input
                  type="checkbox"
                  checked={!!draft.booking && (draft.groups || []).length > 0}
                  disabled={busy || (draft.groups || []).length === 0}
                  onChange={event => setDraft(open => (open ? { ...open, booking: event.target.checked } : open))}
                />
                {' '}<HelpTip module="lab" tab={register.page} tipKey="booking_needed">Booking required</HelpTip>
                {(draft.groups || []).length === 0 && <span className="mff-muted"> (choose a group first)</span>}
              </label>
            </div>
          )}
          {register.groups && draft.admins && (
            <div style={{ marginTop: '12px' }}>
              <div className="mff-label">
                <HelpTip module="lab" tab={register.page} tipKey="admins">Administrators</HelpTip>
              </div>
              <EquipmentAdminBoxes
                value={draft.admins}
                disabled={busy}
                onChange={value => setDraft(open => (open ? { ...open, admins: { userIds: value.userIds, groupIds: value.groupIds } } : open))}
              />
            </div>
          )}
          {register.groups && (
            <ComputerField
              coreApi={coreApi}
              value={draft.computer || null}
              current={editing ? editing.computer : null}
              disabled={busy || (editing && editing.computerKnown === false)}
              onChange={machineId => setDraft(open => (open ? { ...open, computer: machineId } : open))}
            />
          )}
          {register.positions && (
            <PuckPositions
              coreApi={coreApi}
              puckId={draft.id}
              kind={draft.values.kind || DEFAULT_PUCK_KIND}
              value={draft.positions || null}
              disabled={busy}
              canWrite={canWrite}
              onLoaded={positions => setDraft(open => (open && !open.positions ? { ...open, positions, startPositions: positions } : open))}
              onChange={(index, boxId) => setDraft(open => (open && open.positions ? { ...open, positions: Array.from({ length: Math.max(open.positions.length, index + 1) }, (unused, at) => (at === index ? boxId : open.positions[at] || null)) } : open))}
            />
          )}
          {register.drawing && (
            <div style={{ marginTop: '12px' }}>
              <PuckDrawing coreApi={coreApi} kind={register.drawing} wells={EMPTY_UNIPUCK} size={240} stateKey={`lab.${kind}.box.${draft.id === null ? 'new' : draft.id}`} />
            </div>
          )}
          {files.length > 0 && (
            <FileFields
              coreApi={coreApi}
              page={register.page}
              slots={files}
              item={draft.id === null ? null : editing}
              chosen={chosen}
              removed={removed}
              onChoose={chooseFile}
              onRemove={slot => markRemoval(slot, true)}
              onKeep={slot => markRemoval(slot, false)}
              onDownload={download}
              onBrowse={browse}
              busy={busy}
            />
          )}
        </AssetForm>
      )}

      {canWrite && editing && draft.browse && (
        <CloudPicker
          coreApi={coreApi}
          slot={draft.browse}
          title={`Browse cloud files (${files.find(file => file.slot === draft.browse).label})`}
          onSelect={attachFromCloud}
          onClose={() => browse(null)}
          busy={busy}
          error={cloudError}
        />
      )}

      {canWrite && periodItem && (
        <UnavailableDialog
          // Another item gets a form of its own.
          key={periodItem.id}
          coreApi={coreApi}
          item={periodItem}
          draft={period}
          setDraft={setPeriod}
          onClose={closePeriod}
          onSaved={load}
        />
      )}

      {error && <div className="mff-error" role="alert">{error}</div>}
      {error && canWrite && items.some(item => item.id === retirable && item.status !== 'retired') && (
        <div style={{ marginBottom: '8px' }}>
          <button type="button" className="mff-btn" disabled={busy} onClick={() => setStatus(items.find(item => item.id === retirable), 'retired')}>Mark it as retired</button>
        </div>
      )}

      {sorted.rows.length === 0 ? <div className="mff-empty">{items.length > 0 ? 'Nothing matches the search.' : register.empty}</div> : register.cards ? (
        <EquipmentCards
          coreApi={coreApi}
          table={sorted}
          orderOptions={listed.map(field => ({ key: field.key, label: field.column || field.label }))}
          files={files}
          canWrite={canWrite}
          busy={busy}
          onView={item => setViewed(item.id)}
          onEdit={openForm}
          onCopy={openCopy}
          onStatus={setStatus}
          onDelete={remove}
          onDownload={download}
          onBooking={setBooking}
          onUnavailable={openUnavailable}
          onCancelPeriod={cancelPeriod}
        />
      ) : (
        <div className="mff-table-wrap">
          <table className="mff-table">
            <thead>
              <tr>
                {listed.map(field => (
                  <SortHeader key={field.key} table={sorted} column={field.key}>
                    {field.column || field.label}
                  </SortHeader>
                ))}
                <th>{canWrite ? 'Actions' : 'Details'}</th>
              </tr>
            </thead>
            <tbody>
              {sorted.rows.map(item => (
                <tr key={item.id}>
                  {listed.map(field => <td key={field.key}>{shown(field, item)}</td>)}
                  <td>
                    {!canWrite ? (
                      <button type="button" className="mff-btn" aria-label={`View ${item.name}`} onClick={() => setViewed(item.id)}>View</button>
                    ) : (
                      <div className="mff-toolbar">
                        <button type="button" className="mff-btn" onClick={() => openForm(item)}>Edit</button>
                        <button type="button" className="mff-btn" onClick={() => openCopy(item)}>Copy</button>
                        <button
                          type="button"
                          className="mff-btn"
                          disabled={busy || item.status === 'in_use'}
                          onClick={() => setStatus(item, 'in_use')}
                        >
                          Check out
                        </button>
                        <button
                          type="button"
                          className="mff-btn"
                          disabled={busy || item.status === 'retired'}
                          onClick={() => setStatus(item, 'retired')}
                        >
                          Archive
                        </button>
                        <button type="button" className="mff-btn mff-btn-danger" disabled={busy} onClick={() => remove(item)}>Delete</button>
                      </div>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

export default AssetRegister;
