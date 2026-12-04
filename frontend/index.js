// Module entry point. mff-core's auto-loader (App_frontend/src/core/moduleLoader.js)
// finds this file and calls register(coreApi) once at app startup - see
// docs/MFF-Core_module-core-api.md for the full coreApi contract. This file is the ONLY place
// this module's frontend talks to core.
//
// Lab is one page: a Dashboard tab, with a left-menu entry that opens that same
// tab (sidebarEntry), so the Dashboard tab row always stays. Do not add a
// registerMenuPage beside it. See docs/MFF-Core_module-ui-guide.md.
import Dashboard from './components/Dashboard';
import manifest from '../module.manifest.json';

export function register(coreApi) {
  coreApi.registerDashboardTab(manifest.id, {
    key: manifest.id,
    label: manifest.label,
    icon: '🧪', // shown in the left menu (core v0.1.275; older cores ignore it)
    sidebarEntry: true,
    component: () => <Dashboard coreApi={coreApi} />
  });
}
