// This module's top-level content - the component actually passed to
// registerDashboardTab/registerMenuPage in frontend/index.js. Core already pads
// the page, so this starts directly with its own tab bar, with no page heading
// of its own (the tab already names the page).
//
// Each tab is a page in module.manifest.json's "pages", with the same key: an
// admin grants it at Setup > Preferences > Access (developers and
// administrators always have it). The server enforces the same keys with
// coreApi.requirePage on its routes. A person with read access to a tab gets
// canWrite false and sees no way to change anything. A new tab goes in TABS here, in the
// manifest, and gets its help page in docs/help/lab/.
import React from 'react';
import TabBar from './TabBar';
import ComingLater from './ComingLater';
import ToolsTab from './ToolsTab';
import EquipmentTab from './EquipmentTab';
import ChemicalsTab from './ChemicalsTab';

// `help` is the page of docs/help/lab/ that the tab's "?" opens.
const TABS = [
  { key: 'equipment', label: 'Equipment', component: EquipmentTab, help: { page: 'equipment' } },
  { key: 'tools', label: 'Tools', component: ToolsTab, help: { page: 'tools' } },
  { key: 'chemicals', label: 'Chemicals', component: ChemicalsTab, help: { page: 'chemicals' } },
  { key: 'consumables', label: 'Consumables', component: ComingLater, help: { page: 'consumables' } },
  { key: 'it', label: 'IT', component: ComingLater, help: { page: 'it' } },
  { key: 'resources', label: 'Resources', component: ComingLater, help: { page: 'resources' } }
];
const ALL_KEYS = TABS.map(tab => tab.key);

const loadingStyle = { textAlign: 'center', padding: '20px' };

function Dashboard({ coreApi }) {
  const { useModuleAccess, usePageState } = coreApi;
  const access = useModuleAccess('lab');
  const { loading, pages } = access;
  // Kept per user, so it survives leaving the page and reloading.
  const [activeTab, setActiveTab] = usePageState('lab.main.tab', ALL_KEYS[0], ALL_KEYS);

  if (loading) return <div style={loadingStyle}>Loading...</div>;

  const visibleTabs = TABS.filter(tab => (pages || []).includes(tab.key));
  const currentTab = visibleTabs.find(t => t.key === activeTab) || visibleTabs[0];
  if (!currentTab) return <div style={loadingStyle}>You don&apos;t have access to any tab in this module.</div>;
  const ActiveComponent = currentTab.component;
  // Older core has no read-only level.
  const canWrite = access.canWrite ? !!access.canWrite(currentTab.key) : true;

  return (
    <div style={{ color: 'var(--ink)' }}>
      <TabBar coreApi={coreApi} tabs={visibleTabs} current={currentTab} onSelect={setActiveTab} />
      <ActiveComponent coreApi={coreApi} canWrite={canWrite} />
    </div>
  );
}

export default Dashboard;
