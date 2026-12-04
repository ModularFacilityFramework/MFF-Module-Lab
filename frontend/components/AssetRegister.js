// One asset register: its table, and the form for adding and editing. Anyone who
// has the page may change it; the server checks the same page.
import React, { useCallback, useEffect, useRef, useState } from 'react';
import AssetForm from './AssetForm';
import { REGISTERS, formValues, statusLabel } from './registers';
import * as styles from './styles';

export const message = (error, fallback) =>
  (error && error.response && error.response.data && error.response.data.error) || fallback;

const SORT_TYPES = { number: 'number', date: 'date' };
const GONE = 'That item no longer exists.';

const isDraft = (saved) => saved === null || !!(saved && saved.values && saved.start);

// Only a web address becomes a link.
const isWebAddress = (text) => /^https?:\/\//i.test(text);

function AssetRegister({ coreApi, kind }) {
  const register = REGISTERS[kind];
  const { api, usePageState, useSortedRows, dates } = coreApi;
  const { SortHeader } = coreApi.ui;
  const listed = register.fields.filter(field => field.list !== false);

  const [items, setItems] = useState(null);
  const [error, setError] = useState('');
  const [formError, setFormError] = useState('');
  const [busy, setBusy] = useState(false);
  // The open form: null, or { id (null when adding), base (the item's
  // updated_at when editing started), start (values then), values }.
  const [draft, setDraft, closeDraft] = usePageState(`lab.${kind}.draft`, null, isDraft);
  const mounted = useRef(true);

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
  const orphaned = !!(draft && draft.id !== null && items && !editing);
  useEffect(() => {
    if (orphaned) closeDraft();
  }, [orphaned, closeDraft]);

  const columns = {};
  for (const field of listed) {
    columns[field.key] = {
      value: item => (field.type === 'status' ? statusLabel(item[field.key]) : item[field.key]),
      type: SORT_TYPES[field.type] || 'text'
    };
  }
  const sorted = useSortedRows(items || [], columns, { rememberAs: `lab.${kind}.table` });

  const changed = !!draft && JSON.stringify(draft.values) !== JSON.stringify(draft.start);
  const mayDiscard = () => !changed || window.confirm('Discard your unsaved changes in the open form?');

  function openForm(item) {
    if (!mayDiscard()) return;
    const values = formValues(register.fields, item);
    setFormError('');
    setDraft({ id: item ? item.id : null, base: item ? item.updated_at : null, start: values, values });
  }

  function openCopy(item) {
    if (!mayDiscard()) return;
    // A barcode belongs to one item, so a copy starts without it.
    const values = { ...formValues(register.fields, item), name: `${item.name} (Copy)`.slice(0, 255), barcode: '' };
    setFormError('');
    setDraft({ id: null, base: null, start: formValues(register.fields, null), values });
  }

  function cancel() {
    if (!mayDiscard()) return;
    setFormError('');
    closeDraft();
  }

  async function save() {
    setBusy(true);
    setFormError('');
    try {
      if (draft.id === null) await api.post(`/lab/${kind}`, draft.values);
      else await api.put(`/lab/${kind}/${draft.id}`, draft.values);
      closeDraft();
      await load();
    } catch (err) {
      if (mounted.current) setFormError(message(err, 'It could not be saved.'));
    } finally {
      if (mounted.current) setBusy(false);
    }
  }

  async function act(work) {
    setBusy(true);
    setError('');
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

  function setStatus(item, status, question) {
    if (!window.confirm(question)) return;
    act(async () => {
      await api.put(`/lab/${kind}/${item.id}`, { status });
      // An open form on the same item must not put the old status back.
      setDraft(open => (open && open.id === item.id
        ? { ...open, base: null, start: { ...open.start, status }, values: { ...open.values, status } }
        : open));
    });
  }

  function remove(item) {
    if (!window.confirm(`Delete "${item.name}"? This cannot be undone.`)) return;
    act(async () => {
      await api.delete(`/lab/${kind}/${item.id}`);
      if (draft && draft.id === item.id) closeDraft();
    });
  }

  function shown(field, item) {
    const value = item[field.key];
    if (value === null || value === undefined || value === '') return '';
    if (field.type === 'date') return dates.formatDate(value);
    if (field.type === 'status') return statusLabel(value);
    if (field.type === 'url') {
      return isWebAddress(value) ? <a href={value} target="_blank" rel="noopener noreferrer">Link</a> : value;
    }
    return value;
  }

  if (!items) {
    return error
      ? <div style={styles.errorText} role="alert">{error}</div>
      : <div style={styles.mutedText}>Loading...</div>;
  }

  const staleForm = editing && draft.base && editing.updated_at !== draft.base;

  return (
    <div>
      <div style={styles.toolbar}>
        <button type="button" style={styles.primaryButton} onClick={() => openForm(null)}>+ {register.addLabel}</button>
      </div>

      {draft && !orphaned && (
        <AssetForm
          // A new key for another item, so nothing typed in one form shows in the next.
          key={draft.id === null ? 'new' : draft.id}
          coreApi={coreApi}
          register={register}
          title={draft.id === null ? register.addLabel : `Edit ${register.noun}`}
          values={draft.values}
          onChange={(key, value) => setDraft(open => (open ? { ...open, values: { ...open.values, [key]: value } } : open))}
          onSave={save}
          onCancel={cancel}
          saving={busy}
          error={formError}
          warning={staleForm ? 'This item has been changed since you started editing it. Saving replaces those changes with what is in this form.' : ''}
        />
      )}

      {error && <div style={styles.errorText} role="alert">{error}</div>}

      {sorted.rows.length === 0 ? <div style={styles.mutedText}>{register.empty}</div> : (
        <div style={styles.tableBox}>
          <table style={styles.table}>
            <thead>
              <tr>
                {listed.map(field => (
                  <SortHeader key={field.key} table={sorted} column={field.key} style={styles.headCell}>
                    {field.column || field.label}
                  </SortHeader>
                ))}
                <th style={styles.headCell}>Actions</th>
              </tr>
            </thead>
            <tbody>
              {sorted.rows.map(item => (
                <tr key={item.id}>
                  {listed.map(field => <td key={field.key} style={styles.cell}>{shown(field, item)}</td>)}
                  <td style={styles.cell}>
                    <div style={styles.rowButtons}>
                      <button type="button" style={styles.secondaryButton} onClick={() => openForm(item)}>Edit</button>
                      <button type="button" style={styles.secondaryButton} onClick={() => openCopy(item)}>Copy</button>
                      <button
                        type="button"
                        style={styles.secondaryButton}
                        disabled={busy || item.status === 'in_use'}
                        onClick={() => setStatus(item, 'in_use', `Mark "${item.name}" as checked out (in use)?`)}
                      >
                        Check out
                      </button>
                      <button
                        type="button"
                        style={styles.secondaryButton}
                        disabled={busy || item.status === 'retired'}
                        onClick={() => setStatus(item, 'retired', `Archive "${item.name}" (mark as retired)?`)}
                      >
                        Archive
                      </button>
                      <button type="button" style={styles.dangerButton} disabled={busy} onClick={() => remove(item)}>Delete</button>
                    </div>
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
