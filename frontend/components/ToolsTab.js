// Tools: an inner tab for each kind of tool. The chosen one is remembered.
import React from 'react';
import TabBar from './TabBar';
import ComingLater from './ComingLater';

const TOOL_TABS = [
  { key: 'xray_pucks', label: 'X-ray PUCKs', component: ComingLater },
  { key: 'cryoem_pucks', label: 'CryoEM PUCKs', component: ComingLater },
  { key: 'puck_shelves', label: 'PUCK shelves', component: ComingLater },
  { key: 'dry_shippers', label: 'Dry shippers', component: ComingLater }
];
const TOOL_KEYS = TOOL_TABS.map(tab => tab.key);

function ToolsTab({ coreApi }) {
  const [saved, setSaved] = coreApi.usePageState('lab.tools.tab', TOOL_KEYS[0], TOOL_KEYS);
  const current = TOOL_TABS.find(tab => tab.key === saved) || TOOL_TABS[0];
  const Active = current.component;

  return (
    <div>
      <TabBar coreApi={coreApi} tabs={TOOL_TABS} current={current} onSelect={setSaved} />
      <Active coreApi={coreApi} />
    </div>
  );
}

export default ToolsTab;
