// The Equipment tab: one card per item, with its picture, name, status, the
// equipment groups that use it and the buttons that go with it. The cards, buttons
// and chips are core's shared styles (mff-tiles, mff-tile, mff-btn, mff-chip).
import React, { useEffect, useState } from 'react';
import { displayName, filesUrl } from './attachments';
import { statusLabel } from './registers';
import * as styles from './styles';

// The extra class of each kind of core button and chip.
const BUTTON = { secondary: 'mff-btn', primary: 'mff-btn mff-btn-primary', danger: 'mff-btn mff-btn-danger' };
const CHIP = { available: 'mff-chip mff-chip-ok', in_use: 'mff-chip mff-chip-info', maintenance: 'mff-chip mff-chip-warn', broken: 'mff-chip mff-chip-danger' };

const MIME = { '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.png': 'image/png', '.webp': 'image/webp' };
const mimeOf = (name) => MIME[(/\.[^.]+$/.exec(name) || [''])[0].toLowerCase()] || 'application/octet-stream';

const frame = { width: '100%', aspectRatio: '4 / 3', background: 'var(--surface-alt)', overflow: 'hidden', borderRadius: '4px' };
const image = { width: '100%', height: '100%', objectFit: 'cover', display: 'block' };
const titleRow = { display: 'flex', gap: '8px', alignItems: 'center', justifyContent: 'space-between', marginTop: '8px' };
const wrapRow = { display: 'flex', gap: '6px', flexWrap: 'wrap', marginTop: '8px' };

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

// The order of the cards: which detail, and which way. Core keeps the choice.
function Order({ table, options }) {
  const column = (table.sort && table.sort.column) || '';
  const direction = (table.sort && table.sort.direction) || '';
  const choose = (next, way) => table.toggle(next, way);
  return (
    <div style={styles.toolbar} role="group" aria-label="Order of the equipment">
      <label htmlFor="lab-equipment-order" style={styles.fieldLabel}>Order by</label>
      <select
        id="lab-equipment-order"
        value={column}
        style={{ ...styles.input, width: 'auto' }}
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

function EquipmentCards({ coreApi, table, orderOptions, files, canWrite, busy, onView, onEdit, onCopy, onStatus, onDelete, onDownload }) {
  const { api } = coreApi;
  // The picture has its own place on the card, not a download button.
  const downloads = files.filter(file => file.slot !== 'picture');
  return (
    <div>
      <Order table={table} options={orderOptions} />
      <div className="mff-tiles">
        {table.rows.map(item => (
          <div key={item.id} className="mff-tile" role="group" aria-label={item.name}>
            <Picture api={api} item={item} />
            <div style={titleRow}>
              <div style={{ fontWeight: 600, fontSize: '14px', overflowWrap: 'anywhere' }}>{item.name}</div>
              <span className={CHIP[item.status] || 'mff-chip'}>{statusLabel(item.status)}</span>
            </div>
            {item.groups && item.groups.length > 0 && (
              <div style={wrapRow} aria-label="Equipment groups">
                {item.groups.map(group => <span key={group.id} className="mff-chip">{group.name}</span>)}
              </div>
            )}
            <div style={wrapRow}>
              {!canWrite && (
                <button type="button" className={BUTTON.secondary} aria-label={`View ${item.name}`} onClick={() => onView(item)}>View</button>
              )}
              {canWrite && (
                <>
                  <button type="button" className={BUTTON.secondary} onClick={() => onEdit(item)}>Edit</button>
                  <button type="button" className={BUTTON.secondary} onClick={() => onCopy(item)}>Copy</button>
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
        ))}
      </div>
    </div>
  );
}

export default EquipmentCards;
