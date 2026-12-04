import React, { useEffect, useState } from 'react';

// Colours are core's theme variables (docs/MFF-Core_module-ui-guide.md, "Colours" and "Table").
const wrapperStyle = { border: '1px solid var(--line)', borderRadius: '4px', overflow: 'auto', color: 'var(--ink)' };
const tableStyle = { width: '100%', borderCollapse: 'collapse' };
const theadStyle = { backgroundColor: 'var(--surface-alt)' };
const thStyle = { padding: '6px 12px', textAlign: 'left', borderBottom: '1px solid var(--line)', fontSize: '13px' };
const tdStyle = { padding: '6px 12px', textAlign: 'left', borderBottom: '1px solid var(--line)', fontSize: '13px' };
const loadingStyle = { textAlign: 'center', padding: '20px' };
const errorStyle = { textAlign: 'center', padding: '20px', color: 'var(--danger)', border: '1px solid var(--line)', borderRadius: '4px', margin: '8px 0' };
const hintStyle = { fontSize: '12px', color: 'var(--ink)', backgroundColor: 'var(--surface-alt)', border: '1px solid var(--status-warn)', borderRadius: '4px', padding: '8px 12px', display: 'inline-block', marginBottom: '8px' };
const saveButtonStyle = { padding: '5px 10px', color: 'var(--on-chrome)', border: 'none', borderRadius: '4px', cursor: 'pointer', fontSize: '12px', backgroundColor: 'var(--brand)', marginTop: '8px' };
const savedChipStyle = { display: 'inline-block', padding: '2px 6px', margin: '0 0 0 10px', borderRadius: '3px', fontSize: '11px', color: 'var(--on-chrome)', backgroundColor: 'var(--status-ok)' };

// Core older than v0.1.303 has no help components.
const NoHelpTip = ({ children }) => children || null;
// Field tips come from "## page-access" in docs/help/lab/tips.md.
const tip = { module: 'lab', tab: 'page-access', anchor: 'choose' };

function PageAccessTab({ coreApi }) {
  const { api, useSortedRows } = coreApi;
  const { SortHeader } = coreApi.ui;
  const HelpTip = coreApi.ui.HelpTip || NoHelpTip;
  // The server decides who may save (null while asking).
  const [canSave, setCanSave] = useState(null);
  const [pages, setPages] = useState([]);
  const [roles, setRoles] = useState([]);
  const [access, setAccess] = useState({});
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);

  // One sortable column per role as well as the page name: a role column sorts
  // by whether that role's box is ticked.
  const columns = { page: (page) => page.label };
  for (const role of roles) {
    columns[`role:${role}`] = { value: (page) => ((access[page.key] || []).includes(role) ? 1 : 0), type: 'number' };
  }
  const table = useSortedRows(pages, columns, { rememberAs: 'lab.pageAccess.table' });

  useEffect(() => {
    api.get('/lab/page-access')
      .then(res => { setPages(res.data.pages); setRoles(res.data.roles); setAccess(res.data.access); })
      .catch(err => setError(err.message))
      .finally(() => setLoading(false));
  }, [api]);

  useEffect(() => {
    api.get('/lab/page-access/can-save')
      .then(() => setCanSave(true))
      .catch(() => setCanSave(false));
  }, [api]);

  function toggleRole(pageKey, role) {
    if (!canSave) return;
    setSaved(false);
    setAccess(prev => {
      const current = prev[pageKey] || [];
      const next = current.includes(role) ? current.filter(r => r !== role) : [...current, role];
      return { ...prev, [pageKey]: next };
    });
  }

  function handleSave() {
    setSaving(true);
    setError('');
    api.put('/lab/page-access', { access })
      .then(() => setSaved(true))
      .catch(err => setError(err.message))
      .finally(() => setSaving(false));
  }

  if (loading || canSave === null) return <div style={loadingStyle}>Loading...</div>;
  if (error) return <div style={errorStyle}>{error}</div>;

  return (
    <div>
      {!canSave && <p style={hintStyle}>Read-only - you cannot change page access. <HelpTip {...tip} tipKey="read_only" /></p>}
      <div style={wrapperStyle}>
        <table style={tableStyle}>
          <thead style={theadStyle}>
            <tr>
              <SortHeader table={table} column="page" label="Page" style={thStyle}>
                <HelpTip {...tip} tipKey="page">Page</HelpTip>
              </SortHeader>
              {roles.map(role => (
                <SortHeader key={role} table={table} column={`role:${role}`} label={role} style={thStyle}>
                  <HelpTip {...tip} tipKey="role">{role}</HelpTip>
                </SortHeader>
              ))}
            </tr>
          </thead>
          <tbody>
            {table.rows.map(page => (
              <tr key={page.key}>
                <td style={tdStyle}>{page.label}</td>
                {roles.map(role => (
                  <td key={role} style={tdStyle}>
                    <input type="checkbox" checked={(access[page.key] || []).includes(role)} disabled={!canSave} onChange={() => toggleRole(page.key, role)} />
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {canSave && (
        <div>
          <button style={saveButtonStyle} onClick={handleSave} disabled={saving}>{saving ? 'Saving...' : 'Save'}</button>{' '}
          <HelpTip {...tip} tipKey="save" />
          {saved && <span style={savedChipStyle}>Saved</span>}
        </div>
      )}
    </div>
  );
}
export default PageAccessTab;
