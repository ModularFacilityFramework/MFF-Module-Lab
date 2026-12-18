// The Equipment tab: one card per item, with its picture, name, status, the
// equipment groups that use it and the buttons that go with it. The cards, buttons
// and chips are core's shared styles (mff-grid, mff-box, mff-btn, mff-chip).
import React, { useEffect, useState } from 'react';
import { displayName, filesUrl } from './attachments';
import { statusLabel } from './registers';

// The extra class of each kind of core button and chip.
const BUTTON = { secondary: 'mff-btn mff-btn-small', danger: 'mff-btn mff-btn-small mff-btn-danger' };
const CHIP = { available: 'mff-chip mff-chip-ok', in_use: 'mff-chip mff-chip-info', maintenance: 'mff-chip mff-chip-warn', retired: 'mff-chip mff-chip-muted', broken: 'mff-chip mff-chip-danger' };

const MIME = { '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.png': 'image/png', '.webp': 'image/webp' };
const mimeOf = (name) => MIME[(/\.[^.]+$/.exec(name) || [''])[0].toLowerCase()] || 'application/octet-stream';

// Three cards across on a wide screen, two on a narrower one, one on a phone.
const grid = { gridTemplateColumns: 'repeat(auto-fill, minmax(min(100%, 340px), 1fr))' };
// The picture is on the left, 40% of the card and as tall as the text block beside it.
const row = { display: 'flex', gap: '10px', alignItems: 'stretch' };
const text = { flex: '1 1 0', minWidth: 0 };
// Core has no picture class: a box that follows the height of the text, empty when there is
// no picture. The picture is shown whole inside it, never cut.
const frame = { flex: '0 0 40%', width: '40%', position: 'relative', minHeight: '100px', background: 'var(--surface-alt)', overflow: 'hidden', borderRadius: '6px' };
const image = { position: 'absolute', top: 0, left: 0, width: '100%', height: '100%', objectFit: 'contain', display: 'block' };

// The picture comes through the authenticated file route, so it is fetched and
// shown from the browser's own copy. No picture, or one that cannot be read,
// leaves the space empty.
function Picture({ api, item }) {
  const stored = item.picture_file_path;
  const [url, setUrl] = useState(null);

  useEffect(() => {
    if (!stored) {
      setUrl(null);
      return undefined;
    }
    let current = true;
    let made = null;
    api.get(filesUrl(item.id, 'picture'), { responseType: 'blob' })
      .then(response => {
        if (!current) return;
        made = window.URL.createObjectURL(new Blob([response.data], { type: mimeOf(stored) }));
        setUrl(made);
      })
      .catch((e) => { if (current) setUrl(null); });
    return () => {
      current = false;
      if (made) window.URL.revokeObjectURL(made);
    };
  }, [api, item.id, stored]);

  return (
    <div style={frame}>
      {url && <img src={url} alt={item.name} style={image} />}
    </div>
  );
}

// The administrators on a card: first names (and group names), at most four, with the
// rest counted. The hover has the full list and the computers they also run.
const FIRST = 4;
const names = (admins) => [...admins.users.map(user => user.name), ...admins.groups.map(group => group.name)];
const adminLine = (admins) => {
  if (!admins) return '';
  const all = names(admins);
  if (all.length === 0) return '';
  const firsts = all.map((name, i) => (i < admins.users.length ? name.split(' ')[0] : name));
  return firsts.length > FIRST ? `${firsts.slice(0, FIRST).join(', ')} +${firsts.length - FIRST}` : firsts.join(', ');
};
const adminHover = (admins) => {
  const lines = [...admins.users.map(user => user.name), ...admins.groups.map(group => `${group.name} (group)`)];
  if (admins.computers && admins.computers.length > 0) lines.push(`Also administrators of ${admins.computers.map(computer => computer.name).join(', ')}`);
  return lines.join('\n');
};

// The words of an unavailable period, on the card and in the search.
export const periodText = (dates, period) => (Date.parse(period.startsAt) > Date.now()
  ? `Unavailable from ${dates.formatDateTime(period.startsAt)} until ${dates.formatDateTime(period.endsAt)}: ${period.reason}`
  : `Unavailable: ${period.reason} until ${dates.formatDateTime(period.endsAt)}`);

// The order of the cards: which detail, and which way. Core keeps the choice.
function Order({ table, options }) {
  const column = (table.sort && table.sort.column) || '';
  const direction = (table.sort && table.sort.direction) || '';
  const choose = (next, way) => table.toggle(next, way);
  return (
    <div className="mff-toolbar" role="group" aria-label="Order of the equipment">
      <label htmlFor="lab-equipment-order" className="mff-label">Order by</label>
      <select
        id="lab-equipment-order"
        value={column}
        className="mff-input"
        onChange={event => event.target.value && choose(event.target.value, direction || 'asc')}
      >
        <option value="">As listed</option>
        {options.map(option => <option key={option.key} value={option.key}>{option.label}</option>)}
      </select>
      <button
        type="button"
        className={BUTTON.secondary}
        disabled={!column || direction === 'asc'}
        aria-label="Sort ascending"
        onClick={() => choose(column, 'asc')}
      >
        Ascending
      </button>
      <button
        type="button"
        className={BUTTON.secondary}
        disabled={!column || direction === 'desc'}
        aria-label="Sort descending"
        onClick={() => choose(column, 'desc')}
      >
        Descending
      </button>
    </div>
  );
}

function EquipmentCards({ coreApi, table, orderOptions, files, canWrite, busy, onView, onEdit, onCopy, onStatus, onDelete, onDownload, onBooking, onUnavailable, onCancelPeriod }) {
  const { api, dates } = coreApi;
  const { HelpTip } = coreApi.ui;
  // The picture has its own place on the card, not a download button.
  const downloads = files.filter(file => file.slot !== 'picture');
  return (
    <div>
      <Order table={table} options={orderOptions} />
      <div className="mff-grid" style={grid}>
        {table.rows.map(item => (
          <div key={item.id} className="mff-box" role="group" aria-label={item.name}>
            <div style={row}>
              <Picture api={api} item={item} />
              <div style={text}>
                <div className="mff-card-title">{item.name}</div>
                {item.room && <div className="mff-meta" style={{ overflowWrap: 'anywhere' }}>Room: {item.room.name}</div>}
                {adminLine(item.admins) && (
                  <div className="mff-meta" style={{ overflowWrap: 'anywhere' }} title={adminHover(item.admins)}>
                    Administrators: {adminLine(item.admins)}
                  </div>
                )}
                {item.computer && <div className="mff-meta" style={{ overflowWrap: 'anywhere' }}>Computer: {item.computer.name}</div>}
                {(item.serial_number || item.manufacturer) && (
                  <div className="mff-meta" style={{ overflowWrap: 'anywhere' }}>
                    {[item.serial_number && `Serial ${item.serial_number}`, item.manufacturer].filter(Boolean).join(' · ')}
                  </div>
                )}
                <div className="mff-toolbar">
                  <span className={CHIP[item.status] || 'mff-chip'}>{statusLabel(item.status)}</span>
                  {item.groups && item.groups.map(group => <span key={group.id} className="mff-chip mff-chip-outline" title="Equipment group">{group.name}</span>)}
                </div>
                {item.booking && (
                  <div className="mff-toolbar">
                    {canWrite && item.booking.grouped && (
                      <label>
                        <input
                          type="checkbox"
                          checked={item.booking.needed}
                          disabled={busy}
                          onChange={event => onBooking(item, event.target.checked)}
                        />
                        {' '}<HelpTip module="lab" tab="equipment" tipKey="booking_needed">Booking required</HelpTip>
                      </label>
                    )}
                    {canWrite && !item.booking.grouped && <span className="mff-muted">Not in an equipment group</span>}
                    {!canWrite && item.booking.needed && <span className="mff-chip mff-chip-info">Booking required</span>}
                  </div>
                )}
                {item.unavailable && item.unavailable.map(period => (
                  <div key={period.id} className="mff-toolbar">
                    <span className="mff-chip mff-chip-warn">{periodText(dates, period)}</span>
                    {canWrite && (
                      <button type="button" className={BUTTON.secondary} disabled={busy} onClick={() => onCancelPeriod(item, period)}>Cancel</button>
                    )}
                  </div>
                ))}
                <div className="mff-toolbar">
                  {!canWrite && (
                    <button type="button" className={BUTTON.secondary} aria-label={`View ${item.name}`} onClick={() => onView(item)}>View</button>
                  )}
                  {canWrite && (
                    <>
                      <button type="button" className={BUTTON.secondary} onClick={() => onEdit(item)}>Edit</button>
                      <button type="button" className={BUTTON.secondary} onClick={() => onCopy(item)}>Copy</button>
                      <button type="button" className={BUTTON.secondary} disabled={busy} onClick={() => onUnavailable(item)}>Make unavailable</button>
                      <button type="button" className={BUTTON.secondary} disabled={busy || item.status === 'in_use'} onClick={() => onStatus(item, 'in_use')}>Check out</button>
                      <button type="button" className={BUTTON.secondary} disabled={busy || item.status === 'retired'} onClick={() => onStatus(item, 'retired')}>Archive</button>
                      <button type="button" className={BUTTON.danger} disabled={busy} onClick={() => onDelete(item)}>Delete</button>
                    </>
                  )}
                  {downloads.filter(file => item[file.column]).map(file => (
                    <button
                      key={file.slot}
                      type="button"
                      className={BUTTON.secondary}
                      title={displayName(item[file.column])}
                      onClick={() => onDownload(item, file.slot, item[file.column])}
                    >
                      {file.label}
                    </button>
                  ))}
                </div>
              </div>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

export default EquipmentCards;
