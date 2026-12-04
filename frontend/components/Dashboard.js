// This module's top-level content - the component actually passed to
// registerDashboardTab/registerMenuPage in frontend/index.js. Core already pads
// the page, so this starts directly with its own tab bar, with no page heading
// of its own (the tab already names the page).
//
// A new tab goes in TABS here and in KNOWN_PAGES in
// backend/routes/pageAccessRoutes.js, with its help page in docs/help/lab/.
import React, { useEffect, useState } from 'react';
import TabBar from './TabBar';
import ComingLater from './ComingLater';
import ToolsTab from './ToolsTab';
import PageAccessTab from './PageAccessTab';

// `help` is the page of docs/help/lab/ that the tab's "?" opens.
const TABS = [
  { key: 'equipment', label: 'Equipment', component: ComingLater, help: { page: 'equipment' } },
  { key: 'tools', label: 'Tools', component: ToolsTab, help: { page: 'tools' } },
  { key: 'chemicals', label: 'Chemicals', component: ComingLater, help: { page: 'chemicals' } },
  { key: 'consumables', label: 'Consumables', component: ComingLater, help: { page: 'consumables' } },
  { key: 'it', label: 'IT', component: ComingLater, help: { page: 'it' } },
  { key: 'resources', label: 'Resources', component: ComingLater, help: { page: 'resources' } }
];

// Not in TABS: it is shown by canManageUsers, never granted by the access list itself.
const PAGE_ACCESS_TAB = { key: 'page-access', label: 'Page Access', component: PageAccessTab, help: { page: 'page-access' } };

const ALL_KEYS = [...TABS, PAGE_ACCESS_TAB].map(tab => tab.key);

const loadingStyle = { textAlign: 'center', padding: '20px' };

function Dashboard({ coreApi }) {
  const { api, useAuth, useRoles, usePageState } = coreApi;
  const { userData } = useAuth();
  const { canManageUsers, roles: userRoles } = useRoles(userData);

  // PageAccessTab.js writes this config - staff always see every tab, everyone
  // else only sees a tab once one of their roles has been granted it there.
  const [access, setAccess] = useState(null);
  // Kept per user, so it survives leaving the page and reloading.
  const [activeTab, setActiveTab] = usePageState('lab.main.tab', ALL_KEYS[0], ALL_KEYS);

  useEffect(() => {
    api.get('/lab/page-access')
      .then(res => setAccess(res.data.access))
      .catch(() => setAccess({}));
  }, [api]);

  if (access === null) return <div style={loadingStyle}>Loading...</div>;

  const visibleTabs = TABS.filter(
    tab => canManageUsers || (access[tab.key] || []).some(role => userRoles.includes(role))
  );
  if (canManageUsers) visibleTabs.push(PAGE_ACCESS_TAB);

  const currentTab = visibleTabs.find(t => t.key === activeTab) || visibleTabs[0];
  if (!currentTab) return <div style={loadingStyle}>You don&apos;t have access to any tab in this module.</div>;
  const ActiveComponent = currentTab.component;

  return (
    <div style={{ color: 'var(--ink)' }}>
      <TabBar coreApi={coreApi} tabs={visibleTabs} current={currentTab} onSelect={setActiveTab} />
      <ActiveComponent coreApi={coreApi} />
    </div>
  );
}

export default Dashboard;
