// The boxes of the chemical and bottle forms.
import React from 'react';
import { STORAGE } from './chemicals';
import * as styles from './styles';

const NoHelpTip = ({ children }) => children || null;

const wide = { gridColumn: '1 / -1' };
const badge = { marginLeft: '6px', padding: '0 4px', border: '1px solid var(--line)', borderRadius: '3px', fontSize: '11px', color: 'var(--ink-muted)' };

// sources: { key: 'supplier' | 'pubchem' } for boxes filled by a lookup.
// onBadDate(key, bad): a date box holds text that is not a date.
function FieldGrid({ coreApi, idPrefix, fields, values, sources = {}, onChange, onBadDate }) {
  const { DateInput } = coreApi.ui;
  const HelpTip = coreApi.ui.HelpTip || NoHelpTip;

  function setDate(key, value, info) {
    const bad = value === '' && !!info && info.text.trim() !== '';
    if (onBadDate) onBadDate(key, bad);
    // A half-typed date must not wipe the one already there.
    if (!bad) onChange(key, value);
  }

  function control(field, id) {
    const value = values[field.key] || '';
    const change = (event) => onChange(field.key, event.target.value);
    if (field.type === 'date') {
      return <DateInput id={id} value={value} style={styles.input} onChange={(next, info) => setDate(field.key, next, info)} />;
    }
    if (field.type === 'storage') {
      return (
        <select id={id} value={value} required={field.required} style={styles.input} onChange={change}>
          {STORAGE.map(item => <option key={item.value} value={item.value}>{item.label}</option>)}
        </select>
      );
    }
    if (field.type === 'choice') {
      const choices = value && !field.choices.includes(value) ? [value, ...field.choices] : field.choices;
      return (
        <select id={id} value={value} style={styles.input} onChange={change}>
          <option value="">—</option>
          {choices.map(choice => <option key={choice} value={choice}>{choice}</option>)}
        </select>
      );
    }
    if (field.type === 'notes') {
      return <textarea id={id} rows={3} maxLength={field.max} value={value} style={styles.input} onChange={change} />;
    }
    return (
      <input
        id={id}
        type="text"
        inputMode={field.type === 'number' ? 'decimal' : undefined}
        required={field.required}
        maxLength={field.max}
        placeholder={field.placeholder}
        value={value}
        style={styles.input}
        onChange={change}
      />
    );
  }

  return (
    <div style={styles.fieldGrid}>
      {fields.map(field => {
        const id = `${idPrefix}-${field.key}`;
        return (
          <div key={field.key} style={field.type === 'notes' ? wide : undefined}>
            <label htmlFor={id} style={styles.fieldLabel}>
              <HelpTip module="lab" tab="chemicals" tipKey={field.key}>{field.label}{field.required ? ' *' : ''}</HelpTip>
            </label>
            {control(field, id)}
            {sources[field.key] && <span style={badge}>from {sources[field.key] === 'pubchem' ? 'PubChem' : 'supplier'}</span>}
          </div>
        );
      })}
    </div>
  );
}

export default FieldGrid;
