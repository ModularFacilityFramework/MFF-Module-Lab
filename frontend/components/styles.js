// Shared inline styles. Colours are core's theme variables only
// (docs/MFF-Core_module-ui-guide.md, "Colours" and "Buttons").
const button = {
  padding: '4px 10px',
  fontSize: '12px',
  borderRadius: '4px',
  cursor: 'pointer'
};

export const primaryButton = { ...button, border: '1px solid var(--brand)', background: 'var(--brand)', color: 'var(--on-chrome)' };
export const secondaryButton = { ...button, border: '1px solid var(--line)', background: 'transparent', color: 'var(--ink)' };
export const dangerButton = { ...button, border: '1px solid var(--danger)', background: 'transparent', color: 'var(--danger)' };

export const rowButtons = { display: 'flex', gap: '6px', whiteSpace: 'nowrap' };

export const toolbar = { display: 'flex', gap: '8px', alignItems: 'center', flexWrap: 'wrap', marginBottom: '8px' };

export const tableBox = { overflowX: 'auto', border: '1px solid var(--line)', borderRadius: '4px' };
export const table = { width: '100%', borderCollapse: 'collapse', fontSize: '13px', background: 'var(--surface)' };
export const headCell = { padding: '8px 12px', textAlign: 'left', background: 'var(--surface-alt)', borderBottom: '1px solid var(--line)', whiteSpace: 'nowrap' };
export const cell = { padding: '8px 12px', borderBottom: '1px solid var(--line)', verticalAlign: 'top' };

export const panel = { border: '1px solid var(--line)', borderRadius: '4px', background: 'var(--surface)', padding: '12px', marginBottom: '8px' };
export const panelTitle = { fontWeight: 600, fontSize: '13px', marginBottom: '8px' };
export const fieldGrid = { display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(220px, 1fr))', gap: '8px 12px' };
export const fieldLabel = { display: 'block', fontSize: '12px', color: 'var(--ink-muted)', marginBottom: '2px' };
export const input = {
  width: '100%',
  boxSizing: 'border-box',
  padding: '4px 8px',
  fontSize: '13px',
  border: '1px solid var(--line)',
  borderRadius: '4px',
  background: 'var(--surface)',
  color: 'var(--ink)'
};

export const errorText = { color: 'var(--danger)', fontSize: '13px', margin: '8px 0' };
export const warnText = { color: 'var(--status-warn)', fontSize: '13px', margin: '8px 0' };
export const mutedText = { color: 'var(--ink-muted)', fontSize: '13px', padding: '12px' };
