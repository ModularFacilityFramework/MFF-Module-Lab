// Step 1 of "Add chemical": find it by name, by a supplier page's address, by
// barcode or by supplier catalogue number. What is typed is kept with the form;
// the results are not.
import React, { useEffect, useRef, useState } from 'react';
import { SUPPLIERS, isWebAddress } from './chemicals';
import * as styles from './styles';

const NoHelpTip = ({ children }) => children || null;

const line = { display: 'flex', gap: '8px', flexWrap: 'wrap', alignItems: 'center', marginBottom: '8px' };
const grow = { ...styles.input, width: 'auto', flex: '1 1 260px' };
const narrow = { ...styles.input, width: 'auto' };
const hint = { color: 'var(--ink-muted)', fontSize: '13px', marginBottom: '8px' };
const resultButton = { display: 'block', width: '100%', textAlign: 'left', padding: '6px 8px', marginBottom: '4px', border: '1px solid var(--line)', borderRadius: '4px', background: 'var(--surface)', color: 'var(--ink)', cursor: 'pointer', fontSize: '13px' };
const small = { display: 'block', color: 'var(--ink-muted)', fontSize: '11px', overflowWrap: 'anywhere' };

const errorOf = (err, fallback) => (err && err.response && err.response.data && err.response.data.error) || fallback;

// onResult(lookup): take it and go on. onSupplier(instance): only the bottle's
// supplier details are known. onBarcode(parsed).
function ChemicalSearch({ coreApi, typed, onType, onResult, onSupplier, onBarcode, onSkip }) {
  const { api } = coreApi;
  const HelpTip = coreApi.ui.HelpTip || NoHelpTip;
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const [note, setNote] = useState(null); // { text, url }
  const [found, setFound] = useState(null);
  const alive = useRef(true);
  useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);

  // Runs one lookup, saying what is happening; ignores the answer if the form has gone.
  async function run(working, failure, work) {
    setBusy(working);
    setError('');
    setNote(null);
    try {
      await work();
    } catch (err) {
      if (alive.current) setError(errorOf(err, failure));
    } finally {
      if (alive.current) setBusy('');
    }
  }

  const get = (name, params) => api.get(`/lab/chemicals/lookup/${name}`, { params }).then(response => response.data);

  const openPage = (url, title = '') => run('⏳ Fetching page and searching PubChem…', '✗ Could not read that page.', async () => {
    const data = await get('scrape', { url, title, q: (typed.q || '').slice(0, 200) });
    if (alive.current) onResult(data);
  });

  const openName = (name) => run('⏳ Searching PubChem…', 'PubChem could not be read.', async () => {
    const data = await get('pubchem', { cas: name });
    if (alive.current) onResult(data);
  });

  function search(text) {
    const q = text.trim();
    if (!q) return undefined;
    if (isWebAddress(q)) return openPage(q);
    setFound(null);
    return run('⏳ Searching…', 'Search failed. Check your connection.', async () => {
      const data = await get('search', { q });
      if (alive.current) setFound(data);
    });
  }

  function scan(event) {
    event.preventDefault();
    const code = (typed.code || '').trim();
    if (!code) return;
    run('⏳ Reading the barcode…', 'The barcode could not be read.', async () => {
      const parsed = await get('barcode', { code });
      if (!alive.current) return;
      onBarcode(parsed);
      const q = parsed.catalog_number || parsed.barcode_raw;
      onType('q', q);
      setBusy('⏳ Searching…');
      const data = await get('search', { q: q.slice(0, 200) });
      if (!alive.current) return;
      setFound(data);
      const read = [
        parsed.catalog_number && `catalogue number ${parsed.catalog_number}`,
        parsed.gtin && `GTIN ${parsed.gtin}`,
        parsed.lot_number && `lot ${parsed.lot_number}`,
        parsed.expiry_date && `expiry ${coreApi.dates.formatDate(parsed.expiry_date)}`
      ].filter(Boolean);
      setNote({ text: `Read from the barcode: ${read.join(', ') || 'plain text'}. It is filled in on the last step.` });
    });
  }

  function catalogue(event) {
    event.preventDefault();
    const supplier = typed.supplier || '';
    const catno = (typed.catno || '').trim();
    if (!supplier || !catno) {
      setError('Choose the supplier and type the catalogue number.');
      return;
    }
    run('⏳ Reading the supplier’s page…', 'The supplier lookup failed.', async () => {
      const data = await get('supplier', { supplier, catno });
      if (!alive.current) return;
      if (data.data.full_name || data.data.cas) onResult(data);
      else {
        onSupplier(data.instance);
        setNote({ text: data.messages.join(' '), url: data.url });
      }
    });
  }

  const results = (found && found.results) || [];
  const names = (found && found.pubchem) || [];

  return (
    <div>
      <div style={hint}>Type a chemical name, CAS number or supplier page address — or scan a barcode, or give a supplier and catalogue number.</div>

      <form style={line} onSubmit={event => { event.preventDefault(); search(typed.q || ''); }}>
        <HelpTip module="lab" tab="chemicals" tipKey="search_lookup"><span>Search</span></HelpTip>
        <input aria-label="Name, CAS number or page address" type="text" style={grow} placeholder="e.g. MES buffer, 4432-31-9, M3671…" value={typed.q || ''} onChange={e => onType('q', e.target.value)} />
        <button type="submit" style={styles.primaryButton} disabled={!!busy}>Search</button>
      </form>

      <form style={line} onSubmit={scan}>
        <HelpTip module="lab" tab="chemicals" tipKey="barcode_scan"><span>Barcode</span></HelpTip>
        <input aria-label="Barcode" type="text" style={grow} placeholder="Or scan barcode here…" value={typed.code || ''} onChange={e => onType('code', e.target.value)} />
        <button type="submit" style={styles.secondaryButton} disabled={!!busy}>Scan</button>
      </form>

      <form style={line} onSubmit={catalogue}>
        <HelpTip module="lab" tab="chemicals" tipKey="supplier_lookup"><span>Supplier catalogue</span></HelpTip>
        <select aria-label="Supplier to look up" style={narrow} value={typed.supplier || ''} onChange={e => onType('supplier', e.target.value)}>
          <option value="">Supplier…</option>
          {SUPPLIERS.filter(name => name !== 'Other').map(name => <option key={name} value={name}>{name}</option>)}
        </select>
        <input aria-label="Catalogue number to look up" type="text" style={narrow} placeholder="Catalogue number" value={typed.catno || ''} onChange={e => onType('catno', e.target.value)} />
        <button type="submit" style={styles.secondaryButton} disabled={!!busy}>Look up</button>
      </form>

      {busy && <div style={hint} role="status">{busy}</div>}
      {error && <div style={styles.errorText} role="alert">{error}</div>}
      {note && (
        <div style={styles.warnText} role="status">
          {note.text}
          {isWebAddress(note.url) && <> <a href={note.url} target="_blank" rel="noopener noreferrer">Open the supplier’s page</a></>}
        </div>
      )}

      {found && found.web_error && <div style={styles.warnText}>{found.web_error} You can still pick a PubChem name, or paste a supplier page’s address in the search box.</div>}
      {found && !busy && results.length === 0 && names.length === 0 && <div style={hint}>No results found. Try different terms.</div>}
      {results.length > 0 && (
        <div>
          <div style={hint}>{results.length} web results — click the best match:</div>
          {results.map(result => (
            <button key={result.url} type="button" style={resultButton} disabled={!!busy} onClick={() => openPage(result.url, result.title)}>
              <strong>{result.title}</strong>
              <span style={small}>{result.url}</span>
              <span style={small}>{result.snippet}</span>
            </button>
          ))}
        </div>
      )}
      {names.length > 0 && (
        <div style={line}>
          <span style={hint}>In PubChem:</span>
          {names.map(name => (
            <button key={name} type="button" style={styles.secondaryButton} disabled={!!busy} onClick={() => openName(name)}>{name}</button>
          ))}
        </div>
      )}

      <button type="button" style={styles.secondaryButton} onClick={onSkip}>Skip and fill manually</button>
    </div>
  );
}

export default ChemicalSearch;
