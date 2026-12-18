// Browses the server's cloud files folder to pick a file to attach. The folder
// last open and the sort order are remembered.
import React, { useEffect, useState } from 'react';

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
  const { HelpTip } = coreApi.ui;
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
    <div className="mff-box" role="group" aria-label={title}>
      <div className="mff-toolbar">
        <span className="mff-box-title">
          <HelpTip module="lab" tab="equipment" tipKey="cloud_browse">{title}</HelpTip>
        </span>
        <span className="mff-muted">Cloud files{folder ? ` / ${folder.split('/').join(' / ')}` : ''}</span>
        <span className="mff-spacer" />
        {folder !== '' && (
          <button type="button" className="mff-btn" onClick={() => setFolder(folder.split('/').slice(0, -1).join('/'))}>← Back</button>
        )}
        <button type="button" className="mff-btn" onClick={onClose}>Close</button>
      </div>
      {error && <div className="mff-error" role="alert">{error}</div>}
      {!ready && <div className="mff-loading">Loading...</div>}
      {ready && listing.error && <div className="mff-error" role="alert">{listing.error}</div>}
      {ready && !listing.error && sorted.rows.length === 0 && <div className="mff-empty">No files found in this folder</div>}
      {ready && sorted.rows.length > 0 && (
        <div className="mff-table-wrap" style={{ maxHeight: '360px', overflowY: 'auto' }}>
          <table className="mff-table">
            <thead>
              <tr>
                <SortHeader table={sorted} column="name">Name</SortHeader>
                <SortHeader table={sorted} column="type">Type</SortHeader>
                <SortHeader table={sorted} column="size">Size</SortHeader>
                <SortHeader table={sorted} column="modified">Modified</SortHeader>
                <th>Action</th>
              </tr>
            </thead>
            <tbody>
              {sorted.rows.map(item => (
                <tr key={item.name}>
                  <td>
                    {item.type === 'directory'
                      ? <button type="button" className="mff-btn mff-btn-link" onClick={() => setFolder(into(item.name))}>📁 {item.name}</button>
                      : <span>📄 {item.name}</span>}
                  </td>
                  <td>{item.type === 'directory' ? 'Folder' : 'File'}</td>
                  <td>{size(item.size)}</td>
                  <td>{dates.formatDateTime(item.modified)}</td>
                  <td>
                    {item.type === 'file' && (
                      <button type="button" className="mff-btn" disabled={busy} onClick={() => onSelect(into(item.name))}>Select</button>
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
