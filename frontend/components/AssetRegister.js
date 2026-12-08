// One asset register: its table, and the form for adding and editing. With read
// access only (canWrite false) an item can be viewed and its files downloaded;
// the server checks the same.
import React, { useCallback, useEffect, useRef, useState } from 'react';
import AssetForm from './AssetForm';
import CloudPicker from './CloudPicker';
import FileFields from './FileFields';
import { displayName, downloadFile, filesUrl, refusal, uploadFile } from './attachments';
import { REGISTERS, formValues, statusLabel } from './registers';
import * as styles from './styles';

export const message = (error, fallback) =>
  (error && error.response && error.response.data && error.response.data.error) || fallback;

const SORT_TYPES = { number: 'number', date: 'date' };
const GONE = 'That item no longer exists.';

const isDraft = (saved) => saved === null || !!(saved && saved.values && saved.start);

// Only a web address becomes a link.
const isWebAddress = (text) => /^https?:\/\//i.test(text);

// Older core has no way to hold off its reload after an update.
const noHold = () => {};

function AssetRegister({ coreApi, kind, canWrite = true }) {
  const register = REGISTERS[kind];
  const { api, usePageState, useSortedRows, dates } = coreApi;
  const { SortHeader } = coreApi.ui;
  const listed = register.fields.filter(field => field.list !== false);

  const [items, setItems] = useState(null);
  const [error, setError] = useState('');
  const [formError, setFormError] = useState('');
  const [busy, setBusy] = useState(false);
  const [cloudError, setCloudError] = useState('');
  // The open form: null, or { id (null when adding), base (the item's
  // updated_at when editing started), start (values then), values,
  // remove: { slot: true } files to take off on save, browse: slot of the open
  // cloud browser }.
  const [draft, setDraft, closeDraft] = usePageState(`lab.${kind}.draft`, null, isDraft);
  // The item a reader has open.
  const [viewed, setViewed] = usePageState(`lab.${kind}.view`, 0, value => Number.isInteger(value));
  // Files chosen but not sent yet: { slot: File }. A reload would lose them.
  const [chosen, setChosen] = useState({});
  const useHold = coreApi.useHoldReload || noHold;
  useHold(Object.keys(chosen).length > 0, 'A chosen file has not been sent yet. Save or cancel the form.');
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

  const columns = {};
  for (const field of listed) {
    columns[field.key] = {
      value: item => (field.type === 'status' ? statusLabel(item[field.key]) : item[field.key]),
      type: SORT_TYPES[field.type] || 'text'
    };
  }
  for (const file of files) {
    columns[file.column] = { value: item => displayName(item[file.column]), type: 'text' };
  }
  const sorted = useSortedRows(items || [], columns, { rememberAs: `lab.${kind}.table` });

  const removed = (draft && draft.remove) || {};
  const changed = !!draft && (
    JSON.stringify(draft.values) !== JSON.stringify(draft.start) ||
    Object.keys(chosen).length > 0 ||
    Object.values(removed).some(Boolean)
  );
  const mayDiscard = () => !changed || window.confirm('Discard your unsaved changes in the open form?');

  function resetForm() {
    setFormError('');
    setCloudError('');
    setChosen({});
  }

  function openForm(item) {
    if (!mayDiscard()) return;
    const values = formValues(register.fields, item);
    resetForm();
    setDraft({ id: item ? item.id : null, base: item ? item.updated_at : null, start: values, values });
  }

  function openCopy(item) {
    if (!mayDiscard()) return;
    // A barcode belongs to one item, so a copy starts without it.
    const values = { ...formValues(register.fields, item), name: `${item.name} (Copy)`.slice(0, 255), barcode: '' };
    resetForm();
    setDraft({ id: null, base: null, start: formValues(register.fields, null), values });
  }

  function cancel() {
    if (!mayDiscard()) return;
    resetForm();
    closeDraft();
  }

  // The details first, then the files, which need the item to exist.
  async function save() {
    setBusy(true);
    setFormError('');
    let id = draft.id;
    let saved = false;
    let slotName = '';
    try {
      if (id === null) {
        id = (await api.post(`/lab/${kind}`, draft.values)).data.id;
        added.current = id;
        // The form now edits the new item, so saving again does not add it twice.
        setDraft(open => (open ? { ...open, id, base: null, start: open.values } : open));
      } else {
        await api.put(`/lab/${kind}/${id}`, draft.values);
      }
      saved = true;
      for (const { slot, label } of files) {
        slotName = label;
        if (chosen[slot]) {
          await uploadFile(api, id, slot, chosen[slot]);
          setChosen(({ [slot]: sent, ...rest }) => rest);
        } else if (removed[slot]) {
          await api.delete(filesUrl(id, slot));
        }
      }
      resetForm();
      closeDraft();
      await load();
    } catch (err) {
      const why = message(err, 'It could not be saved.');
      if (saved) await load();
      if (mounted.current) setFormError(saved ? `The details were saved, but the ${slotName} file was not changed: ${why}` : why);
    } finally {
      if (mounted.current) setBusy(false);
    }
  }

  function chooseFile(slot, file) {
    setFormError(file ? refusal(file) : '');
    setChosen(({ [slot]: previous, ...rest }) => (file && !refusal(file) ? { ...rest, [slot]: file } : rest));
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
    const attached = files.some(file => item[file.column]) ? ' Its attached files are deleted too.' : '';
    if (!window.confirm(`Delete "${item.name}"? This cannot be undone.${attached}`)) return;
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
  const viewing = canWrite ? null : items.find(item => item.id === viewed);

  return (
    <div>
      {canWrite && (
        <div style={styles.toolbar}>
          <button type="button" style={styles.primaryButton} onClick={() => openForm(null)}>+ {register.addLabel}</button>
        </div>
      )}

      {viewing && (
        <div style={styles.panel} role="group" aria-label={viewing.name}>
          <div style={styles.panelTitle}>{viewing.name}</div>
          <div style={styles.fieldGrid}>
            {register.fields.map(field => (
              <div key={field.key} style={field.type === 'notes' ? { gridColumn: '1 / -1' } : undefined}>
                <div style={styles.fieldLabel}>{field.label}</div>
                <div style={{ fontSize: '13px', whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>{shown(field, viewing) || '—'}</div>
              </div>
            ))}
          </div>
          <div style={{ marginTop: '12px' }}>
            <button type="button" style={styles.secondaryButton} onClick={() => setViewed(0)}>Close</button>
          </div>
        </div>
      )}

      {canWrite && draft && !orphaned && (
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
        >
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
          title={`Browse cloud files (${files.find(file => file.slot === draft.browse).label})`}
          onSelect={attachFromCloud}
          onClose={() => browse(null)}
          busy={busy}
          error={cloudError}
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
                {files.map(file => (
                  <SortHeader key={file.slot} table={sorted} column={file.column} style={styles.headCell}>{file.label}</SortHeader>
                ))}
                <th style={styles.headCell}>{canWrite ? 'Actions' : 'Details'}</th>
              </tr>
            </thead>
            <tbody>
              {sorted.rows.map(item => (
                <tr key={item.id}>
                  {listed.map(field => <td key={field.key} style={styles.cell}>{shown(field, item)}</td>)}
                  {files.map(file => (
                    <td key={file.slot} style={styles.cell}>
                      {item[file.column] && (
                        <button
                          type="button"
                          style={styles.secondaryButton}
                          title={displayName(item[file.column])}
                          onClick={() => download(item, file.slot, item[file.column])}
                        >
                          Download
                        </button>
                      )}
                    </td>
                  ))}
                  <td style={styles.cell}>
                    {!canWrite ? (
                      <button type="button" style={styles.secondaryButton} aria-label={`View ${item.name}`} onClick={() => setViewed(item.id)}>View</button>
                    ) : (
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
