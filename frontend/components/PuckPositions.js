// The wells (12, or 11 for a Molecular Dimensions puck) of a CryoEM PUCK in its popup: one CryoEM grid box in each,
// shown with the box's number, protein, user and lab (CryoEM keeps those). Below
// them the history of what was in which position. The choice is sent when the
// popup is saved.
import React, { useEffect, useState } from 'react';
import PuckDrawing from './PuckDrawing';
import { wellsOf } from './registers';

const message = (error, fallback) =>
  (error && error.response && error.response.data && error.response.data.error) || fallback;

const dash = (text) => text || '—';

function History({ coreApi, rows }) {
  const { SortHeader, SearchBox } = coreApi.ui;
  const { dates } = coreApi;
  const columns = {
    position: { value: row => row.position, type: 'number' },
    box: { value: row => row.number || '', type: 'text' },
    protein: { value: row => (row.box ? row.box.protein : ''), type: 'text' },
    user: { value: row => (row.box ? row.box.userName : ''), type: 'text' },
    lab: { value: row => (row.box ? row.box.lab : ''), type: 'text' },
    placed: { value: row => row.placedAt, type: 'date' },
    removed: { value: row => row.removedAt, type: 'date' }
  };
  const text = row => [
    row.position, row.number, row.box && row.box.protein, row.box && row.box.userName, row.box && row.box.lab,
    row.placedAt && dates.formatDateTime(row.placedAt), row.placedBy, row.removedAt && dates.formatDateTime(row.removedAt), row.removedBy
  ].filter(Boolean).join(' ').toLowerCase();
  const found = coreApi.useSearchedRows(rows, { rememberAs: 'lab.cryoem-pucks.history', text });
  const sorted = coreApi.useSortedRows(found.rows, columns, { rememberAs: 'lab.cryoem-pucks.history.table' });

  if (rows.length === 0) return <div className="mff-empty">Nothing has been placed in this puck yet.</div>;
  return (
    <div>
      <div className="mff-toolbar"><SearchBox search={found} placeholder="Search the history" /></div>
      {sorted.rows.length === 0 ? <div className="mff-empty">Nothing matches the search.</div> : (
        <div className="mff-table-wrap">
          <table className="mff-table">
            <thead>
              <tr>
                <SortHeader table={sorted} column="position">Position</SortHeader>
                <SortHeader table={sorted} column="box">Grid box</SortHeader>
                <SortHeader table={sorted} column="protein">Protein</SortHeader>
                <SortHeader table={sorted} column="user">User</SortHeader>
                <SortHeader table={sorted} column="lab">Lab</SortHeader>
                <SortHeader table={sorted} column="placed">Placed</SortHeader>
                <SortHeader table={sorted} column="removed">Taken out</SortHeader>
              </tr>
            </thead>
            <tbody>
              {sorted.rows.map(row => (
                <tr key={row.id}>
                  <td>{row.position}</td>
                  <td>{dash(row.number)}</td>
                  <td>{dash(row.box && row.box.protein)}</td>
                  <td>{dash(row.box && row.box.userName)}</td>
                  <td>{dash(row.box && row.box.lab)}</td>
                  <td>{dates.formatDateTime(row.placedAt)}{row.placedBy ? ` by ${row.placedBy}` : ''}</td>
                  <td>{row.removedAt ? `${dates.formatDateTime(row.removedAt)}${row.removedBy ? ` by ${row.removedBy}` : ''}` : 'Still there'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

// puckId: null while the puck is being added. value: the grid box id in each
// position (12 entries, null for empty), or null until it is known.
function PuckPositions({ coreApi, puckId, kind, value, onLoaded, onChange, disabled, canWrite }) {
  const { api, usePageState } = coreApi;
  const { HelpTip } = coreApi.ui;
  // null while loading, then { positions, history }, or { error }.
  const [data, setData] = useState(null);
  // null while loading, then the grid boxes CryoEM offers, or { error }.
  const [boxes, setBoxes] = useState(null);
  const [historyOpen, setHistoryOpen] = usePageState('lab.cryoem-pucks.history.open', false, saved => typeof saved === 'boolean');

  useEffect(() => {
    let alive = true;
    if (puckId === null) {
      setData({ positions: Array.from({ length: 12 }, (unused, index) => ({ position: index + 1, gridBoxId: null })), history: [] });
      return undefined;
    }
    setData(null);
    api.get(`/lab/cryoem-pucks/${puckId}/positions`)
      .then(response => { if (alive) setData(response.data); })
      .catch(err => { if (alive) setData({ error: message(err, 'The positions could not be loaded.') }); });
    return () => { alive = false; };
  }, [api, puckId]);

  useEffect(() => {
    let alive = true;
    if (!canWrite) {
      setBoxes([]);
      return undefined;
    }
    api.get('/lab/cryoem-pucks/grid-boxes')
      .then(response => { if (alive) setBoxes(response.data); })
      .catch(err => { if (alive) setBoxes({ error: message(err, 'The grid boxes could not be read from CryoEM.') }); });
    return () => { alive = false; };
  }, [api, canWrite]);

  // Once the positions are known they become what the popup starts from.
  useEffect(() => {
    if (data && !data.error && value === null) onLoaded(data.positions.map(entry => entry.gridBoxId));
  }, [data, value, onLoaded]);

  if (!data) return <div className="mff-loading">Loading the positions...</div>;
  if (data.error) return <div className="mff-error" role="alert">{data.error}</div>;

  // Everything known about each grid box: CryoEM's list, and the boxes already in the puck.
  const known = new Map();
  for (const entry of [...data.history, ...data.positions]) {
    if (entry.gridBoxId) known.set(entry.gridBoxId, entry.box ? { ...entry.box, number: entry.number || entry.box.number } : { id: entry.gridBoxId, number: entry.number });
  }
  const offered = Array.isArray(boxes) ? boxes : [];
  for (const box of offered) known.set(box.id, box);
  // One entry for each well of the kind chosen in the popup.
  const wells = wellsOf(kind);
  const chosen = Array.from({ length: wells }, (unused, index) => (value || data.positions.map(entry => entry.gridBoxId))[index] || null);
  const labelOf = box => `${box.number || `Grid box ${box.id}`}${box.protein ? ` · ${box.protein}` : ''}`;
  const list = [...offered].sort((a, b) => String(a.number || '').localeCompare(String(b.number || ''), undefined, { numeric: true, sensitivity: 'base' }));

  return (
    <div style={{ marginTop: '12px' }}>
      <div className="mff-label">
        <HelpTip module="lab" tab="tools" tipKey="positions">Positions (one grid box in each)</HelpTip>
      </div>
      {boxes && boxes.error && <div className="mff-error" role="alert">{boxes.error}</div>}
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: '16px', alignItems: 'flex-start' }}>
      <div style={{ flex: '1 1 420px', minWidth: 0 }}>
      <div style={{ display: 'grid', gridTemplateColumns: '2.5em minmax(0, 1.4fr) minmax(0, 1fr) minmax(0, 1fr) minmax(0, 1fr)', gap: '4px 8px', alignItems: 'center' }}>
        <div className="mff-label">No.</div>
        <div className="mff-label">Grid box</div>
        <div className="mff-label">Protein</div>
        <div className="mff-label">User</div>
        <div className="mff-label">Lab</div>
        {chosen.map((boxId, index) => {
          const box = boxId ? known.get(boxId) : null;
          return (
            <React.Fragment key={index}>
              <div>{index + 1}</div>
              <select
                aria-label={`Grid box in position ${index + 1}`}
                className="mff-input mff-input-block"
                disabled={disabled || !canWrite || boxes === null}
                value={boxId ? String(boxId) : ''}
                onChange={event => onChange(index, event.target.value === '' ? null : Number(event.target.value))}
              >
                <option value="">Empty</option>
                {/* A box that CryoEM does not list now (deleted, or CryoEM not answering) stays shown while chosen. */}
                {boxId && !list.some(item => item.id === boxId) && <option value={String(boxId)}>{labelOf(box || { id: boxId })}</option>}
                {list.map(item => (
                  <option key={item.id} value={String(item.id)} disabled={chosen.includes(item.id) && item.id !== boxId}>{labelOf(item)}</option>
                ))}
              </select>
              <div>{box ? dash(box.protein) : ''}</div>
              <div>{box ? dash(box.userName) : ''}</div>
              <div>{box ? dash(box.lab) : ''}</div>
            </React.Fragment>
          );
        })}
      </div>
      </div>
      <div style={{ flex: '0 0 auto' }}>
        <PuckDrawing
          coreApi={coreApi}
          kind={kind}
          size={240}
          stateKey={`lab.cryoem-pucks.box.${puckId === null ? 'new' : puckId}`}
          wells={chosen.map(boxId => {
            if (!boxId) return null;
            const box = known.get(boxId);
            return { id: boxId, label: (box && box.number) || `Grid box ${boxId}`, colour: (box && box.colour) || null, protein: box ? box.protein : null, clipped: box ? box.clipped : [], unclipped: box ? box.unclipped : [] };
          })}
        />
      </div>
      </div>

      {puckId !== null && (
        <div style={{ marginTop: '12px' }}>
          <button type="button" className="mff-btn mff-btn-small" aria-expanded={historyOpen} onClick={() => setHistoryOpen(!historyOpen)}>
            {historyOpen ? 'Hide history' : `Show history (${data.history.length})`}
          </button>
          {historyOpen && <History coreApi={coreApi} rows={data.history} />}
        </div>
      )}
    </div>
  );
}

export default PuckPositions;
