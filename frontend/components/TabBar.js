// One row of tabs with a "?" for the tab that is showing. Used for Lab's tabs and
// for inner tabs. Colours are core's theme variables (docs/MFF-Core_module-ui-guide.md,
// "Theme and layout" and "Tab").
import React from 'react';

const tabBarStyle = {
  display: 'flex',
  flexWrap: 'wrap',
  borderBottom: '1px solid var(--line)',
  marginBottom: '8px',
  backgroundColor: 'var(--surface-alt)'
};

function tabStyle(isActive) {
  return {
    padding: '6px 14px',
    cursor: 'pointer',
    backgroundColor: isActive ? 'var(--surface)' : 'transparent',
    borderBottom: isActive ? '2px solid var(--brand)' : '2px solid transparent',
    color: isActive ? 'var(--brand)' : 'var(--ink)',
    fontWeight: isActive ? 600 : 'normal',
    fontSize: '13px'
  };
}

const helpIconStyle = { marginLeft: 'auto', marginRight: '8px', alignSelf: 'center' };

// Core older than v0.1.303 has no help components.
const NoHelpIcon = () => null;

// tabs: [{ key, label, help: { page, anchor? } }]
function TabBar({ coreApi, tabs, current, onSelect }) {
  const HelpIcon = (coreApi.ui && coreApi.ui.HelpIcon) || NoHelpIcon;
  return (
    <div style={tabBarStyle} role="tablist">
      {tabs.map(tab => (
        <div
          key={tab.key}
          role="tab"
          aria-selected={tab.key === current.key}
          style={tabStyle(tab.key === current.key)}
          onClick={() => onSelect(tab.key)}
        >
          {tab.label}
        </div>
      ))}
      {current.help && (
        <span style={helpIconStyle}>
          <HelpIcon module="lab" page={current.help.page} anchor={current.help.anchor} label={current.label} />
        </span>
      )}
    </div>
  );
}

export default TabBar;
