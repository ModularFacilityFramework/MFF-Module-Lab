// A tab that exists but has no content yet.
import React from 'react';

const emptyStyle = {
  padding: '20px',
  color: 'var(--ink-muted)',
  fontStyle: 'italic',
  border: '1px solid var(--line)',
  borderRadius: '4px'
};

function ComingLater() {
  return <div style={emptyStyle}>Not available yet.</div>;
}

export default ComingLater;
