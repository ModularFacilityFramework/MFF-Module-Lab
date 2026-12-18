// One row of tabs with a "?" for the tab that is showing. Used for Lab's tabs and
// for inner tabs (sub). The tabs and their look are core's (mff-tabs, mff-tab).
import React from 'react';

// tabs: [{ key, label, help: { page, anchor? } }]
function TabBar({ coreApi, tabs, current, onSelect, sub = false }) {
  const { HelpIcon } = coreApi.ui;
  return (
    <div className={sub ? 'mff-tabs mff-subtabs' : 'mff-tabs'} role="tablist">
      {tabs.map(tab => (
        <button
          key={tab.key}
          type="button"
          role="tab"
          className="mff-tab"
          aria-selected={tab.key === current.key}
          onClick={() => onSelect(tab.key)}
        >
          {tab.label}
        </button>
      ))}
      {current.help && (
        <>
          <span className="mff-spacer" />
          <HelpIcon module="lab" page={current.help.page} anchor={current.help.anchor} label={current.label} />
        </>
      )}
    </div>
  );
}

export default TabBar;
