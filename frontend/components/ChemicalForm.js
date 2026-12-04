// Adding a chemical (four steps), editing one, adding a bottle and editing a
// bottle. The whole form is the tab's page state (`draft`), so it survives
// leaving the page and reloading.
import React, { useEffect, useRef, useState } from 'react';
import ChemicalSearch from './ChemicalSearch';
import FieldGrid from './FieldGrid';
import { BOTTLE_FIELDS, CHEMICAL_FIELDS, isWebAddress, pubchemUrl } from './chemicals';
import * as styles from './styles';

const STEPS = { 1: 'Search', 2: 'Chemical data', 3: 'PubChem', 4: 'Bottle and location' };
const MODE_STEPS = { add: [1, 2, 3, 4], edit: [2, 3], bottle: [4], editBottle: [4] };

// What PubChem may fill, and what each is called.
const FROM_PUBCHEM = {
  iupac_name: 'IUPAC name', molecular_formula: 'molecular formula', molecular_weight: 'molecular weight', smiles: 'SMILES', inchi: 'InChI',
  inchikey: 'InChIKey', pka: 'pKa', density: 'density', melting_point: 'melting point', boiling_point: 'boiling point', synonyms: 'synonyms',
  ghs_hazards: 'hazards', pubchem_cid: 'PubChem number'
};

const actions = { display: 'flex', gap: '8px', marginTop: '12px', flexWrap: 'wrap' };
const stepLine = { display: 'flex', gap: '12px', flexWrap: 'wrap', marginBottom: '8px', fontSize: '12px' };
const chip = { display: 'inline-block', margin: '0 6px 6px 0', padding: '2px 6px', border: '1px solid var(--status-warn)', borderRadius: '3px', fontSize: '11px' };

const errorOf = (err, fallback) => (err && err.response && err.response.data && err.response.data.error) || fallback;
const isEmpty = (value) => (Array.isArray(value) ? value.length === 0 : value === '' || value === null || value === undefined);

export function Hazards({ list }) {
  return (
    <div>
      {list.map(hazard => <span key={hazard.code} style={chip} title={hazard.statement}>{hazard.code} {hazard.statement}</span>)}
    </div>
  );
}

// update(change): change(draft) => draft. onSaved(): saved, reload and close.
function ChemicalForm({ coreApi, draft, update, onSaved, onCancel, onDeleteBottle, title, warning }) {
  const { api, dates } = coreApi;
  const [error, setError] = useState('');
  const [conflict, setConflict] = useState(null);
  const [busy, setBusy] = useState(false);
  const [fetched, setFetched] = useState('');
  const [badDates, setBadDates] = useState({});
  const alive = useRef(true);
  useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);

  const steps = MODE_STEPS[draft.mode];
  const step = steps.includes(draft.step) ? draft.step : steps[0];
  const last = step === steps[steps.length - 1];
  const { chemical, instance } = draft;
  const hasBadDate = Object.values(badDates).some(Boolean);
  const pastExpiry = instance.expiry_date && instance.expiry_date < dates.toIsoDate(new Date());

  const goTo = (next) => { setError(''); setConflict(null); setBadDates({}); update(open => ({ ...open, step: next })); };
  const type = (key, value) => update(open => ({ ...open, search: { ...open.search, [key]: value } }));

  const setChemical = (key, value) => update(open => {
    const { [key]: gone, ...sources } = open.sources || {};
    return { ...open, sources, chemical: { ...open.chemical, [key]: value } };
  });
  const setInstance = (key, value) => update(open => ({ ...open, instance: { ...open.instance, [key]: value } }));

  // Only what a lookup knows about the bottle; what was scanned stays.
  const withSupplier = (current, from) => {
    const next = { ...current };
    for (const [key, value] of Object.entries(from || {})) if (value && (key !== 'catalog_number' || !next.catalog_number)) next[key] = value;
    return next;
  };

  // A picked result replaces the chemical's boxes, so two substances never mix.
  function take(lookup) {
    update(open => {
      const values = { ...open.start.chemical };
      for (const [key, value] of Object.entries(lookup.data)) {
        if (key in values) values[key] = Array.isArray(value) ? value : String(value);
      }
      return {
        ...open,
        step: 2,
        chemical: values,
        sources: lookup.sources || {},
        fetched: Object.values(lookup.sources || {}).includes('pubchem'),
        messages: lookup.messages || [],
        pageUrl: lookup.url || '',
        instance: withSupplier(open.instance, lookup.instance)
      };
    });
  }

  function takeBarcode(parsed) {
    update(open => ({
      ...open,
      instance: {
        ...open.instance,
        gtin: parsed.gtin || '',
        barcode_raw: parsed.barcode_raw || '',
        catalog_number: parsed.catalog_number || open.instance.catalog_number,
        lot_number: parsed.lot_number || open.instance.lot_number,
        expiry_date: parsed.expiry_date || open.instance.expiry_date
      }
    }));
  }

  async function fetchPubchem() {
    setBusy(true);
    setError('');
    setFetched('');
    try {
      const { data } = (await api.get('/lab/chemicals/lookup/pubchem', { params: { cas: chemical.cas.trim() } })).data;
      if (!alive.current) return;
      const filled = Object.keys(FROM_PUBCHEM).filter(key => data[key] !== undefined && isEmpty(chemical[key]));
      update(open => {
        const values = { ...open.chemical };
        const sources = { ...open.sources };
        for (const key of filled) {
          values[key] = Array.isArray(data[key]) ? data[key] : String(data[key]);
          sources[key] = 'pubchem';
        }
        return { ...open, chemical: values, sources, fetched: true };
      });
      setFetched(filled.length ? `Filled: ${filled.map(key => FROM_PUBCHEM[key]).join(', ')}.` : 'There was nothing empty left to fill.');
    } catch (err) {
      if (alive.current) setError(errorOf(err, 'PubChem could not be read.'));
    } finally {
      if (alive.current) setBusy(false);
    }
  }

  async function send(work) {
    setBusy(true);
    setError('');
    setConflict(null);
    try {
      await work();
      await onSaved();
    } catch (err) {
      if (!alive.current) return;
      const body = (err.response && err.response.data) || {};
      if (body.code === 'cas_conflict') setConflict({ id: body.existing_id, text: body.error });
      else setError(errorOf(err, 'It could not be saved.'));
    } finally {
      if (alive.current) setBusy(false);
    }
  }

  const chemicalBody = () => ({ ...chemical, pubchem_fetched: !!draft.fetched });

  function save() {
    send(() => {
      if (draft.mode === 'add') return api.post('/lab/chemicals', { ...chemicalBody(), instance });
      if (draft.mode === 'edit') return api.put(`/lab/chemicals/${draft.chemicalId}`, chemicalBody());
      if (draft.mode === 'bottle') return api.post(`/lab/chemicals/${draft.chemicalId}/instances`, instance);
      return api.put(`/lab/chemicals/instances/${draft.instanceId}`, instance);
    });
  }

  function submit(event) {
    event.preventDefault();
    if (busy || hasBadDate) return;
    if (step === 2 && (!chemical.short_name.trim() || !chemical.full_name.trim())) {
      setError('Short name and full name are required.');
      return;
    }
    if (last) save();
    else goTo(steps[steps.indexOf(step) + 1]);
  }

  const back = steps.indexOf(step) > 0 && (
    <button type="button" style={styles.secondaryButton} onClick={() => goTo(steps[steps.indexOf(step) - 1])}>← Back</button>
  );
  const cancel = <button type="button" style={styles.secondaryButton} onClick={onCancel} disabled={busy}>Cancel</button>;

  return (
    <div style={styles.panel} role="group" aria-label={title}>
      <div style={styles.panelTitle}>{title}</div>
      {warning && <div style={styles.warnText}>{warning}</div>}
      {steps.length > 1 && (
        <div style={stepLine}>
          {steps.map((number, i) => (
            <span key={number} aria-current={number === step ? 'step' : undefined} style={{ fontWeight: number === step ? 600 : 'normal', color: number === step ? 'var(--brand)' : 'var(--ink-muted)' }}>
              {i + 1}. {STEPS[number]}
            </span>
          ))}
        </div>
      )}

      {step === 1 && (
        <>
          <ChemicalSearch
            coreApi={coreApi}
            typed={draft.search || {}}
            onType={type}
            onResult={take}
            onSupplier={from => update(open => ({ ...open, instance: withSupplier(open.instance, from) }))}
            onBarcode={takeBarcode}
            onSkip={() => goTo(2)}
          />
          <div style={actions}>{cancel}</div>
        </>
      )}

      {step !== 1 && (
        <form onSubmit={submit} noValidate>
          {step === 2 && (
            <>
              {(draft.messages || []).map(text => <div key={text} style={styles.warnText}>{text}</div>)}
              {isWebAddress(draft.pageUrl) && <div style={{ fontSize: '13px', marginBottom: '8px' }}><a href={draft.pageUrl} target="_blank" rel="noopener noreferrer">Open the page this came from</a></div>}
              <FieldGrid coreApi={coreApi} idPrefix="lab-chemical" fields={CHEMICAL_FIELDS} values={chemical} sources={draft.sources} onChange={setChemical} />
            </>
          )}

          {step === 3 && (
            <div style={{ fontSize: '13px' }}>
              <div style={actions}>
                <button type="button" style={styles.secondaryButton} disabled={busy || !chemical.cas.trim()} onClick={fetchPubchem}>Fetch PubChem data</button>
                {!chemical.cas.trim() && <span style={{ color: 'var(--ink-muted)' }}>Enter the CAS number under Chemical data first.</span>}
              </div>
              {fetched && <div style={{ margin: '8px 0' }} role="status">{fetched}</div>}
              {chemical.smiles && <div style={{ overflowWrap: 'anywhere' }}>SMILES: {chemical.smiles}</div>}
              {chemical.inchikey && <div>InChIKey: {chemical.inchikey}</div>}
              {chemical.ghs_hazards.length > 0 && <div style={{ marginTop: '8px' }}><div>GHS hazards:</div><Hazards list={chemical.ghs_hazards} /></div>}
              {chemical.pubchem_cid && <div style={{ marginTop: '8px' }}><a href={pubchemUrl(chemical.pubchem_cid)} target="_blank" rel="noopener noreferrer">View on PubChem</a></div>}
            </div>
          )}

          {step === 4 && (
            <>
              <FieldGrid
                coreApi={coreApi}
                idPrefix="lab-bottle"
                fields={BOTTLE_FIELDS}
                values={instance}
                onChange={setInstance}
                onBadDate={(key, bad) => setBadDates(previous => ({ ...previous, [key]: bad }))}
              />
              {pastExpiry && <div style={styles.warnText}>⚠ Past date</div>}
              {instance.barcode_raw && <div style={{ fontSize: '12px', color: 'var(--ink-muted)', marginTop: '8px' }}>Scanned barcode: {instance.barcode_raw}</div>}
            </>
          )}

          {error && <div style={styles.errorText} role="alert">{error}</div>}
          {conflict && (
            <div style={styles.warnText} role="alert">
              {conflict.text}{' '}
              {draft.mode === 'add' && (
                <button type="button" style={styles.secondaryButton} disabled={busy} onClick={() => send(() => api.post(`/lab/chemicals/${conflict.id}/instances`, instance))}>
                  Add this bottle to it instead
                </button>
              )}
            </div>
          )}

          <div style={actions}>
            {back}
            <button type="submit" style={styles.primaryButton} disabled={busy || hasBadDate}>
              {!last ? 'Next →' : busy ? 'Saving...' : draft.mode === 'add' || draft.mode === 'edit' ? 'Save chemical' : 'Save bottle'}
            </button>
            {cancel}
            {draft.mode === 'editBottle' && (
              <button type="button" style={{ ...styles.dangerButton, marginLeft: 'auto' }} disabled={busy} onClick={() => onDeleteBottle(draft.instanceId)}>Delete bottle</button>
            )}
          </div>
        </form>
      )}
    </div>
  );
}

export default ChemicalForm;
