// The add / edit form of an asset register, in core's popup. Its values live in the
// register's page state, so a half-filled form survives leaving the page and reloading.
import React, { useState } from 'react';
import ShelfSelect from './ShelfSelect';
import { PUCK_KINDS, STATUSES } from './registers';

const wide = { gridColumn: '1 / -1' };

// children: more rows of the form, above Save.
function AssetForm({ coreApi, register, roomName, title, values, onChange, onSave, onCancel, saving, error, warning, children }) {
  const { DateInput, Dialog, HelpTip, RoomPicker } = coreApi.ui;
  // Date boxes holding text that is not a date. Saving then would lose what was there.
  const [badDates, setBadDates] = useState({});
  const hasBadDate = Object.values(badDates).some(Boolean);

  const set = (key, value) => onChange(key, value);

  function setDate(key, value, info) {
    const bad = value === '' && !!info && info.text.trim() !== '';
    setBadDates(previous => ({ ...previous, [key]: bad }));
    if (!bad) set(key, value);
  }

  function submit(event) {
    event.preventDefault();
    if (!hasBadDate && !saving) onSave();
  }

  function control(field) {
    const id = `lab-${field.key}`;
    if (field.type === 'date') {
      return <DateInput id={id} value={values[field.key]} className="mff-input mff-input-block" onChange={(value, info) => setDate(field.key, value, info)} />;
    }
    if (field.type === 'room') {
      return (
        <RoomPicker
          id={id}
          label=""
          value={values[field.key] === '' ? null : Number(values[field.key])}
          current={roomName}
          onChange={choice => set(field.key, choice ? String(choice.id) : '')}
        />
      );
    }
    if (field.type === 'shelf') {
      return <ShelfSelect id={id} api={coreApi.api} value={values[field.key]} onChange={value => set(field.key, value)} />;
    }
    if (field.type === 'kind') {
      return (
        <select id={id} value={values[field.key]} className="mff-input mff-input-block" onChange={e => set(field.key, e.target.value)}>
          {PUCK_KINDS.map(item => <option key={item.value} value={item.value}>{item.label}</option>)}
        </select>
      );
    }
    if (field.type === 'status') {
      return (
        <select id={id} value={values[field.key]} className="mff-input mff-input-block" onChange={e => set(field.key, e.target.value)}>
          {STATUSES.map(status => <option key={status.value} value={status.value}>{status.label}</option>)}
        </select>
      );
    }
    if (field.type === 'notes') {
      return <textarea id={id} rows={3} maxLength={field.max} value={values[field.key]} className="mff-input mff-input-block" onChange={e => set(field.key, e.target.value)} />;
    }
    return (
      <input
        id={id}
        type="text"
        inputMode={field.type === 'number' ? 'decimal' : field.type === 'url' ? 'url' : undefined}
        required={field.required}
        maxLength={field.max}
        placeholder={field.placeholder}
        value={values[field.key]}
        className="mff-input mff-input-block"
        onChange={e => set(field.key, e.target.value)}
      />
    );
  }

  return (
    <Dialog
      title={title}
      onClose={onCancel}
      width={820}
      actions={(
        <>
          <button type="submit" form="lab-asset-form" className="mff-btn mff-btn-primary" disabled={saving || hasBadDate}>{saving ? 'Saving...' : 'Save'}</button>
          <button type="button" className="mff-btn" onClick={onCancel} disabled={saving}>Cancel</button>
        </>
      )}
    >
      <form id="lab-asset-form" onSubmit={submit} aria-label={title}>
        {warning && <div className="mff-warning">{warning}</div>}
        <div className="mff-form-grid">
          {register.fields.filter(field => field.form !== false).map(field => (
            <div key={field.key} style={field.type === 'notes' ? wide : undefined}>
              <label htmlFor={`lab-${field.key}`} className="mff-label">
                <HelpTip module="lab" tab={register.page} tipKey={field.key}>
                  {field.label}{field.required ? ' *' : ''}
                </HelpTip>
              </label>
              {control(field)}
            </div>
          ))}
        </div>
        {children}
        {error && <div className="mff-error" role="alert">{error}</div>}
      </form>
    </Dialog>
  );
}

export default AssetForm;
