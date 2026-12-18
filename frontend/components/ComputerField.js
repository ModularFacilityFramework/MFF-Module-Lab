// The Computer row of the equipment popup: the Windows computer linked to the
// item. Fleet keeps the link; the choice is sent when the popup is saved.
import React, { useEffect, useState } from 'react';

function ComputerField({ coreApi, value, current, onChange, disabled }) {
  const { api } = coreApi;
  const { HelpTip } = coreApi.ui;
  // null while loading, then the computers, or { error }.
  const [computers, setComputers] = useState(null);

  useEffect(() => {
    let alive = true;
    api.get('/lab/equipment/computers')
      .then(response => { if (alive) setComputers(response.data); })
      .catch(err => {
        if (alive) setComputers({ error: (err.response && err.response.data && err.response.data.error) || 'The computers could not be read from Fleet.' });
      });
    return () => { alive = false; };
  }, [api]);

  const list = Array.isArray(computers) ? computers : [];
  // A computer already on another item is named with it; choosing it moves it here.
  const label = (computer) => (computer.equipmentName && Number(computer.id) !== Number(value) && !(current && current.id === computer.id)
    ? `${computer.name} (now on ${computer.equipmentName})`
    : computer.name);

  return (
    <div style={{ marginTop: '12px' }}>
      <label htmlFor="lab-computer" className="mff-label">
        <HelpTip module="lab" tab="equipment" tipKey="computer">Computer</HelpTip>
      </label>
      {computers && computers.error && <div className="mff-error" role="alert">{computers.error}</div>}
      <select
        id="lab-computer"
        className="mff-input mff-input-block"
        disabled={disabled || computers === null || !!(computers && computers.error)}
        value={value === null || value === undefined ? '' : String(value)}
        onChange={event => onChange(event.target.value === '' ? null : Number(event.target.value))}
      >
        <option value="">No computer</option>
        {/* A linked computer that is not in the list (renamed or gone) is still shown. */}
        {value !== null && value !== undefined && !list.some(computer => Number(computer.id) === Number(value)) && (
          <option value={String(value)}>{current ? current.name : `Computer ${value}`}</option>
        )}
        {list.map(computer => <option key={computer.id} value={String(computer.id)}>{label(computer)}</option>)}
      </select>
    </div>
  );
}

export default ComputerField;
