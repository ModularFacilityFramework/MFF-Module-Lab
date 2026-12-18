// Browses the server's cloud files folder to pick a file to attach. The folder
// last open and the sort order are remembered.
import React, { useEffect, useState } from 'react';
import * as styles from './styles';

const NoHelpTip = ({ children }) => children || null;

const header = { display: 'flex', gap: '8px', alignItems: 'center', flexWrap: 'wrap', marginBottom: '8px' };
const folderButton = { background: 'none', border: 'none', padding: 0, cursor: 'pointer', color: 'var(--brand)', fontSize: '13px' };
const spacer = { marginLeft: 'auto' };

function size(bytes) {
  if (bytes === null || bytes === undefined) return '';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

const COLUMNS = {
  name: { value: item => item.name, type: 'text' },
  type: { value: item => (item.type === 'directory' ? 'Folder' : 'File'), type: 'text' },
  size: { value: item => item.size, type: 'number' },
  modified: { value: item => item.modified, type: 'date' }
};

function CloudPicker({ coreApi, slot, title, onSelect, onClose, busy, error }) {
  const { api, usePageState, useSortedRows, dates } = coreApi;
  const { SortHeader } = coreApi.ui;
  const HelpTip = coreApi.ui.HelpTip || NoHelpTip;
  const [folder, setFolder] = usePageState('lab.equipment.cloudFolder', '', value => typeof value === 'string');
  // { folder, items } or { folder, error }
  const [listing, setListing] = useState(null);

  useEffect(() => {
    let current = true;
    api.get('/lab/equipment/cloud-files', { params: { path: folder, slot } })
      .then(response => { if (current) setListing({ folder, items: response.data.items }); })
      .catch(err => {
        if (!current) return;
        const response = err.response || {};
        // A remembered folder that has gone: start again from the top.
        if (folder !== '' && [400, 403, 404].includes(response.status)) setFolder('');
        else setListing({ folder, error: (response.data && response.data.error) || 'The folder could not be listed.' });
      });
    return () => { current = false; };
  }, [api, folder, slot, setFolder]);

  const ready = listing && listing.folder === folder;
  const sorted = useSortedRows((ready && listing.items) || [], COLUMNS, { rememberAs: 'lab.equipment.cloudFiles' });
  const into = (name) => (folder ? `${folder}/${name}` : name);

  return (
    <div style={styles.panel} role="group" aria-label={title}>
      <div style={header}>
        <span style={{ ...styles.panelTitle, marginBottom: 0 }}>
          <HelpTip module="lab" tab="equipment" tipKey="cloud_browse">{title}</HelpTip>
        </span>
        <span style={{ color: 'var(--ink-muted)', fontSize: '12px' }}>Cloud files{folder ? ` / ${folder.split('/').join(' / ')}` : ''}</span>
        <span style={spacer} />
        {folder !== '' && (
          <button type="button" style={styles.secondaryButton} onClick={() => setFolder(folder.split('/').slice(0, -1).join('/'))}>← Back</button>
        )}
        <button type="button" style={styles.secondaryButton} onClick={onClose}>Close</button>
      </div>
      {error && <div style={styles.errorText} role="alert">{error}</div>}
      {!ready && <div style={styles.mutedText}>Loading...</div>}
      {ready && listing.error && <div style={styles.errorText} role="alert">{listing.error}</div>}
      {ready && !listing.error && sorted.rows.length === 0 && <div style={styles.mutedText}>No files found in this folder</div>}
      {ready && sorted.rows.length > 0 && (
        <div style={{ ...styles.tableBox, maxHeight: '360px', overflowY: 'auto' }}>
          <table style={styles.table}>
            <thead>
              <tr>
                <SortHeader table={sorted} column="name" style={styles.headCell}>Name</SortHeader>
                <SortHeader table={sorted} column="type" style={styles.headCell}>Type</SortHeader>
                <SortHeader table={sorted} column="size" style={styles.headCell}>Size</SortHeader>
                <SortHeader table={sorted} column="modified" style={styles.headCell}>Modified</SortHeader>
                <th style={styles.headCell}>Action</th>
              </tr>
            </thead>
            <tbody>
              {sorted.rows.map(item => (
                <tr key={item.name}>
                  <td style={styles.cell}>
                    {item.type === 'directory'
                      ? <button type="button" style={folderButton} onClick={() => setFolder(into(item.name))}>📁 {item.name}</button>
                      : <span>📄 {item.name}</span>}
                  </td>
                  <td style={styles.cell}>{item.type === 'directory' ? 'Folder' : 'File'}</td>
                  <td style={styles.cell}>{size(item.size)}</td>
                  <td style={styles.cell}>{dates.formatDateTime(item.modified)}</td>
                  <td style={styles.cell}>
                    {item.type === 'file' && (
                      <button type="button" style={styles.secondaryButton} disabled={busy} onClick={() => onSelect(into(item.name))}>Select</button>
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

export default CloudPicker;
