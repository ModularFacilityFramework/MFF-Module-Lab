// Module entry point. mff-core's auto-loader (App_backend/src/core/services/moduleLoader.js)
// requires this file and calls register(coreApi) once at startup - see docs/MFF-Core_module-core-api.md
// for the full coreApi contract. This file is the ONLY place this module talks to core.
//
// There are no routes yet. Each register's routes are added here with their own
// pool - require('./config/database')(coreApi.getModuleConfig()), never
// coreApi.pool, which is core's own database - and each behind
// coreApi.authenticateToken and coreApi.requirePage('<the tab's key>').
const express = require('express');
const manifest = require('../module.manifest.json');

module.exports = function register() {
  const router = express.Router();
  return {
    router,
    moduleId: manifest.id,
    label: manifest.label,
    version: manifest.version
  };
};
