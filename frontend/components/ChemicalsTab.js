// Chemicals: one row for each bottle, with the chemical's details under a row
// when its name is clicked. With read access only (canWrite false) nothing can be
// added or changed, and the details also list what the forms would show; the
// server checks the same. A chemical is never deleted; a bottle can be.
import React, { useCallback, useEffect, useRef, useState } from 'react';
import ChemicalForm, { Hazards } from './ChemicalForm';
import { CHEMICAL_FIELDS, bottleValues, chemicalValues, isWebAddress, pubchemUrl, storageLabel } from './chemicals';
import * as styles from './styles';

const NoHelpTip = ({ children }) => children || null;

const errorOf = (err, fallback) => (err && err.response && err.response.data && err.response.data.error) || fallback;

const nameButton = { background: 'none', border: 'none', padding: 0, cursor: 'pointer', color: 'var(--brand)', fontSize: '13px', textAlign: 'left' };
const locationBadge = { display: 'inline-block', padding: '1px 6px', border: '1px solid var(--line)', borderRadius: '3px', fontSize: '11px', whiteSpace: 'nowrap', background: 'var(--surface-alt)' };
const detailCell = { ...styles.cell, background: 'var(--surface-alt)', fontSize: '12px', overflowWrap: 'anywhere' };
const searchBox = { ...styles.input, width: 'auto', flex: '0 1 280px' };

const amount = (bottle) => (bottle && bottle.quantity !== null ? `${Number(bottle.quantity)}${bottle.unit ? ` ${bottle.unit}` : ''}` : '');

const COLUMNS = {
  short_name: { value: row => row.chemical.short_name, type: 'text' },
  full_name: { value: row => row.chemical.full_name, type: 'text' },
  cas: { value: row => row.chemical.cas, type: 'text' },
  supplier: { value: row => row.bottle && row.bottle.supplier, type: 'text' },
  catalog_number: { value: row => row.bottle && row.bottle.catalog_number, type: 'text' },
  location: { value: row => row.bottle && storageLabel(row.bottle.location), type: 'text' },
  lot_number: { value: row => row.bottle && row.bottle.lot_number, type: 'text' },
  expiry_date: { value: row => row.bottle && row.bottle.expiry_date, type: 'date' },
  quantity: { value: row => (row.bottle ? row.bottle.quantity : null), type: 'number' }
};
const HEADINGS = [
  ['short_name', 'Short name'], ['full_name', 'Full name'], ['cas', 'CAS'], ['supplier', 'Supplier'], ['catalog_number', 'Cat. No.'],
  ['location', 'Location'], ['lot_number', 'Lot'], ['expiry_date', 'Expiry'], ['quantity', 'Qty']
];

// Details a reader would otherwise miss: they are on the form, not in the table or
// the lines above them.
const SHOWN_ELSEWHERE = ['short_name', 'full_name', 'cas', 'molecular_formula', 'storage_condition', 'supplier_url'];
const MORE_FIELDS = CHEMICAL_FIELDS.filter(field => !SHOWN_ELSEWHERE.includes(field.key));

const isDraft = (saved) => saved === null || !!(saved && saved.mode && saved.chemical && saved.instance && saved.start);

// Which form a draft is: what it does, and to what.
const formKey = (draft) => `${draft.mode}:${draft.chemicalId || ''}:${draft.instanceId || ''}`;
const isAside = (saved) => !!saved && typeof saved === 'object' && Object.values(saved).every(kept => kept && isDraft(kept));

// One row for each bottle, and one for a chemical that has none.
const toRows = (chemicals) => chemicals.flatMap(chemical =>
  (chemical.instances.length ? chemical.instances : [null]).map(bottle => ({ key: `${chemical.id}:${bottle ? bottle.id : 0}`, chemical, bottle })));

function matches(row, text) {
  const needle = text.trim().toLowerCase();
  if (!needle) return true;
  return [row.chemical.short_name, row.chemical.full_name, row.chemical.cas, row.bottle && row.bottle.supplier]
    .some(value => value && value.toLowerCase().includes(needle));
}

function ChemicalsTab({ coreApi, canWrite = true }) {
  const { api, usePageState, useSortedRows, dates } = coreApi;
  const { SortHeader } = coreApi.ui;
  const HelpTip = coreApi.ui.HelpTip || NoHelpTip;
  const [chemicals, setChemicals] = useState(null);
  const [error, setError] = useState('');
  const [search, setSearch] = usePageState('lab.chemicals.search', '', value => typeof value === 'string');
  // The row whose chemical is open, as "chemical:bottle".
  const [openRow, setOpenRow] = usePageState('lab.chemicals.open', '', value => typeof value === 'string');
  const [draft, setDraft, closeDraft] = usePageState('lab.chemicals.draft', null, isDraft);
  // Forms with typing in them that another form has taken the place of, by
  // formKey. Opening one again brings it back.
  const [aside, setAside] = usePageState('lab.chemicals.aside', {}, isAside);
  const mounted = useRef(true);

  const load = useCallback(async () => {
    try {
      const response = await api.get('/lab/chemicals');
      if (!mounted.current) return;
      setChemicals(response.data);
      setError('');
    } catch (err) {
      if (mounted.current) setError(errorOf(err, 'The list could not be loaded.'));
    }
  }, [api]);

  useEffect(() => {
    mounted.current = true;
    load();
    return () => { mounted.current = false; };
  }, [load]);

  // A kept form for something that has since gone is dropped.
  const chemical = draft && chemicals ? chemicals.find(item => item.id === draft.chemicalId) : null;
  const bottle = draft && chemical ? chemical.instances.find(item => item.id === draft.instanceId) : null;
  const orphaned = !!(draft && chemicals && draft.mode !== 'add' && (!chemical || (draft.mode === 'editBottle' && !bottle)));
  useEffect(() => {
    if (orphaned) closeDraft();
  }, [orphaned, closeDraft]);

  const rows = toRows(chemicals || []).filter(row => matches(row, search));
  const sorted = useSortedRows(rows, COLUMNS, { rememberAs: 'lab.chemicals.table' });
  const shownOpen = sorted.rows.find(row => row.key === openRow) ||
    sorted.rows.find(row => openRow && row.key.split(':')[0] === openRow.split(':')[0]);

  // Whether the open form holds anything worth keeping. When adding, something
  // typed into the search counts too.
  const altered = !!draft && JSON.stringify([draft.chemical, draft.instance]) !== JSON.stringify([draft.start.chemical, draft.start.instance]);
  const searched = !!draft && draft.mode === 'add' && Object.values(draft.search || {}).some(Boolean);

  // Shows the form at once. The open one is set aside if something was typed in
  // it, so nothing is lost and nothing needs asking.
  function open(mode, ofChemical = null, ofBottle = null) {
    const start = { chemical: chemicalValues(ofChemical), instance: bottleValues(ofBottle) };
    const record = mode === 'edit' ? ofChemical : mode === 'editBottle' ? ofBottle : null;
    const next = {
      mode,
      step: { add: 1, edit: 2, bottle: 4, editBottle: 4 }[mode],
      chemicalId: ofChemical ? ofChemical.id : null,
      instanceId: ofBottle ? ofBottle.id : null,
      base: record ? record.updated_at : null,
      // A new form for the same thing starts empty, not with what the last one showed.
      serial: Date.now(),
      start,
      ...start,
      search: {},
      sources: {},
      messages: [],
      pageUrl: '',
      fetched: false
    };
    const key = formKey(next);
    if (draft && !orphaned && formKey(draft) === key) return;
    const { [key]: kept, ...others } = aside;
    if (draft && !orphaned && (altered || searched)) others[formKey(draft)] = draft;
    setAside(others);
    setDraft(kept || next);
  }

  const update = useCallback((change) => setDraft(open_ => (open_ ? change(open_) : open_)), [setDraft]);

  async function saved() {
    closeDraft();
    await load();
  }

  async function deleteBottle(id) {
    if (!window.confirm('Delete this bottle? This cannot be undone.')) return;
    try {
      await api.delete(`/lab/chemicals/instances/${id}`);
      closeDraft();
    } catch (err) {
      setError(errorOf(err, 'The bottle could not be deleted.'));
    }
    await load();
  }

  if (!chemicals) {
    return error
      ? <div style={styles.errorText} role="alert">{error}</div>
      : <div style={styles.mutedText}>Loading...</div>;
  }

  const record = draft && (draft.mode === 'edit' ? chemical : draft.mode === 'editBottle' ? bottle : null);
  const stale = record && draft.base && record.updated_at !== draft.base;
  const titles = {
    add: 'Add chemical',
    edit: chemical && `Edit ${chemical.short_name}`,
    bottle: chemical && `Add a bottle of ${chemical.short_name}`,
    editBottle: chemical && `Edit a bottle of ${chemical.short_name}`
  };
  const today = dates.toIsoDate(new Date());

  function detail(row) {
    const c = row.chemical;
    const b = row.bottle;
    const page = [c.supplier_url, b && b.supplier_url].find(isWebAddress);
    return (
      <tr key={`${row.key}-detail`}>
        <td colSpan={HEADINGS.length + (canWrite ? 1 : 0)} style={detailCell}>
          <div>Storage: {storageLabel(c.storage_condition)}</div>
          {c.molecular_formula && <div>Molecular formula: {c.molecular_formula}</div>}
          {c.smiles && <div>SMILES: {c.smiles}</div>}
          {c.inchikey && <div>InChIKey: {c.inchikey}</div>}
          {c.ghs_hazards.length > 0 && <div>GHS: <Hazards list={c.ghs_hazards} /></div>}
          {!canWrite && MORE_FIELDS.filter(field => c[field.key] !== null && c[field.key] !== undefined && c[field.key] !== '').map(field => (
            <div key={field.key} style={{ whiteSpace: 'pre-wrap' }}>{field.label}: {c[field.key]}</div>
          ))}
          {b && (
            <div>
              This bottle: {[b.location_detail, b.notes, `added ${dates.formatDate(b.added_at)}${b.added_by_name ? ` by ${b.added_by_name}` : ''}`].filter(Boolean).join(' · ')}
            </div>
          )}
          <div style={{ ...styles.rowButtons, flexWrap: 'wrap', alignItems: 'center', marginTop: '8px', gap: '12px' }}>
            {page && <a href={page} target="_blank" rel="noopener noreferrer">Supplier page</a>}
            {c.pubchem_cid && <a href={pubchemUrl(c.pubchem_cid)} target="_blank" rel="noopener noreferrer">PubChem</a>}
            {canWrite && <button type="button" style={styles.secondaryButton} onClick={() => open('edit', c)}>Edit chemical</button>}
            {canWrite && <button type="button" style={styles.secondaryButton} onClick={() => open('bottle', c)}>+ Add bottle</button>}
          </div>
        </td>
      </tr>
    );
  }

  return (
    <div>
      <div style={styles.toolbar}>
        {canWrite && <button type="button" style={styles.primaryButton} onClick={() => open('add')}>+ Add chemical</button>}
        <input
          type="search"
          aria-label="Search chemicals"
          placeholder="Search by name, CAS, supplier…"
          style={searchBox}
          value={search}
          onChange={event => setSearch(event.target.value)}
        />
        <HelpTip module="lab" tab="chemicals" tipKey="list_search" />
      </div>

      {canWrite && draft && !orphaned && (
        <ChemicalForm
          key={`${draft.mode}-${draft.serial}`}
          coreApi={coreApi}
          draft={draft}
          update={update}
          onSaved={saved}
          onCancel={closeDraft}
          onDeleteBottle={deleteBottle}
          title={titles[draft.mode]}
          warning={stale ? 'This has been changed since you started editing it. Saving replaces those changes with what is in this form.' : ''}
        />
      )}

      {error && <div style={styles.errorText} role="alert">{error}</div>}

      {sorted.rows.length === 0 ? (
        <div style={styles.mutedText}>{chemicals.length === 0 ? 'No chemicals yet.' : 'Nothing matches the search.'}</div>
      ) : (
        <div style={styles.tableBox}>
          <table style={styles.table}>
            <thead>
              <tr>
                {HEADINGS.map(([key, label]) => <SortHeader key={key} table={sorted} column={key} style={styles.headCell}>{label}</SortHeader>)}
                {canWrite && <th style={styles.headCell}>Actions</th>}
              </tr>
            </thead>
            <tbody>
              {sorted.rows.map(row => {
                const { bottle: b, chemical: c } = row;
                const isOpen = shownOpen && shownOpen.key === row.key;
                return [
                  <tr key={row.key}>
                    <td style={styles.cell}>
                      <button type="button" style={nameButton} aria-expanded={!!isOpen} onClick={() => setOpenRow(isOpen ? '' : row.key)}>
                        {isOpen ? '▾' : '▸'} {c.short_name}
                      </button>
                    </td>
                    <td style={styles.cell}>{c.full_name}</td>
                    <td style={styles.cell}>{c.cas}</td>
                    <td style={styles.cell}>{b && b.supplier}</td>
                    <td style={styles.cell}>{b && b.catalog_number}</td>
                    <td style={styles.cell}>{b && <span style={locationBadge}>{storageLabel(b.location)}</span>}</td>
                    <td style={styles.cell}>{b && b.lot_number}</td>
                    <td style={{ ...styles.cell, color: b && b.expiry_date && b.expiry_date < today ? 'var(--status-warn)' : undefined }}>
                      {b && b.expiry_date ? dates.formatDate(b.expiry_date) : ''}
                    </td>
                    <td style={styles.cell}>{amount(b)}</td>
                    {canWrite && (
                      <td style={styles.cell}>
                        {b && <button type="button" style={styles.secondaryButton} aria-label={`Edit this bottle of ${c.short_name}`} onClick={() => open('editBottle', c, b)}>✏ Edit bottle</button>}
                      </td>
                    )}
                  </tr>,
                  isOpen ? detail(row) : null
                ];
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

export default ChemicalsTab;
