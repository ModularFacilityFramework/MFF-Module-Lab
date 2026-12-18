// Tools: an inner tab for each kind of tool. The chosen one is remembered.
import React from 'react';
import TabBar from './TabBar';
import AssetRegister from './AssetRegister';

const TOOL_TABS = [
  { key: 'xray_pucks', label: 'X-ray PUCKs', kind: 'xray-pucks', help: { page: 'tools', anchor: 'xray-pucks' } },
  { key: 'cryoem_pucks', label: 'CryoEM PUCKs', kind: 'cryoem-pucks', help: { page: 'tools', anchor: 'cryoem-pucks' } },
  { key: 'puck_shelves', label: 'PUCK shelves', kind: 'puck-shelves', help: { page: 'tools', anchor: 'puck-shelves' } },
  { key: 'dry_shippers', label: 'Dry shippers', kind: 'dry-shippers', help: { page: 'tools', anchor: 'dry-shippers' } }
];
const TOOL_KEYS = TOOL_TABS.map(tab => tab.key);

function ToolsTab({ coreApi, canWrite }) {
  const [saved, setSaved] = coreApi.usePageState('lab.tools.tab', TOOL_KEYS[0], TOOL_KEYS);
  const current = TOOL_TABS.find(tab => tab.key === saved) || TOOL_TABS[0];

  return (
    <div>
      <TabBar coreApi={coreApi} tabs={TOOL_TABS} current={current} onSelect={setSaved} sub />
      {/* Each register has its own list, form and sort order. */}
      <AssetRegister key={current.kind} coreApi={coreApi} kind={current.kind} canWrite={canWrite} />
    </div>
  );
}

export default ToolsTab;
