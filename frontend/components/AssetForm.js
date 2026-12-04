// The add / edit form of an asset register. Its values live in the register's page
// state, so a half-filled form survives leaving the page and reloading.
import React, { useState } from 'react';
import { STATUSES } from './registers';
import * as styles from './styles';

// Core older than v0.1.303 has no help components.
const NoHelpTip = ({ children }) => children || null;

const wide = { gridColumn: '1 / -1' };
const actions = { display: 'flex', gap: '8px', marginTop: '12px' };

// children: more rows of the form, above Save.
function AssetForm({ coreApi, register, title, values, onChange, onSave, onCancel, saving, error, warning, children }) {
  const { DateInput } = coreApi.ui;
  const HelpTip = coreApi.ui.HelpTip || NoHelpTip;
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
      return <DateInput id={id} value={values[field.key]} style={styles.input} onChange={(value, info) => setDate(field.key, value, info)} />;
    }
    if (field.type === 'status') {
      return (
        <select id={id} value={values[field.key]} style={styles.input} onChange={e => set(field.key, e.target.value)}>
          {STATUSES.map(status => <option key={status.value} value={status.value}>{status.label}</option>)}
        </select>
      );
    }
    if (field.type === 'notes') {
      return <textarea id={id} rows={3} maxLength={field.max} value={values[field.key]} style={styles.input} onChange={e => set(field.key, e.target.value)} />;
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
        style={styles.input}
        onChange={e => set(field.key, e.target.value)}
      />
    );
  }

  return (
    <form style={styles.panel} onSubmit={submit} aria-label={title}>
      <div style={styles.panelTitle}>{title}</div>
      {warning && <div style={styles.warnText}>{warning}</div>}
      <div style={styles.fieldGrid}>
        {register.fields.map(field => (
          <div key={field.key} style={field.type === 'notes' ? wide : undefined}>
            <label htmlFor={`lab-${field.key}`} style={styles.fieldLabel}>
              <HelpTip module="lab" tab={register.page} tipKey={field.key}>
                {field.label}{field.required ? ' *' : ''}
              </HelpTip>
            </label>
            {control(field)}
          </div>
        ))}
      </div>
      {children}
      {error && <div style={styles.errorText} role="alert">{error}</div>}
      <div style={actions}>
        <button type="submit" style={styles.primaryButton} disabled={saving || hasBadDate}>{saving ? 'Saving...' : 'Save'}</button>
        <button type="button" style={styles.secondaryButton} onClick={onCancel} disabled={saving}>Cancel</button>
      </div>
    </form>
  );
}

export default AssetForm;
