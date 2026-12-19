// The Shelf row of a CryoEM PUCK: one of the PUCK shelves in the Tools page.
import React, { useEffect, useState } from 'react';

function ShelfSelect({ id, api, value, onChange }) {
  // null while loading, then the shelves, or { error }.
  const [shelves, setShelves] = useState(null);

  useEffect(() => {
    let alive = true;
    api.get('/lab/puck-shelves')
      .then(response => { if (alive) setShelves(response.data); })
      .catch(err => {
        if (alive) setShelves({ error: (err.response && err.response.data && err.response.data.error) || 'The shelves could not be loaded.' });
      });
    return () => { alive = false; };
  }, [api]);

  const list = Array.isArray(shelves) ? shelves : [];
  return (
    <>
      {shelves && shelves.error && <div className="mff-error" role="alert">{shelves.error}</div>}
      <select id={id} className="mff-input mff-input-block" value={value} disabled={shelves === null} onChange={event => onChange(event.target.value)}>
        <option value="">No shelf</option>
        {/* A shelf that is gone from the list is still shown while it is chosen. */}
        {value !== '' && !list.some(shelf => String(shelf.id) === String(value)) && <option value={value}>Shelf {value}</option>}
        {list.map(shelf => <option key={shelf.id} value={String(shelf.id)}>{shelf.name}</option>)}
      </select>
    </>
  );
}

export default ShelfSelect;
