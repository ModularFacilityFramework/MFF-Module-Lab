// Module entry point. mff-core's auto-loader (App_backend/src/core/services/moduleLoader.js)
// requires this file and calls register(coreApi) once at startup - see docs/MFF-Core_module-core-api.md
// for the full coreApi contract. This file is the ONLY place this module talks to core.
//
// Every route is behind coreApi.authenticateToken and coreApi.requirePage('<the
// tab's key>'). Core asks for read access on a GET and write access on anything
// else; a GET that only serves an add or change form asks for write itself.
const express = require('express');
const manifest = require('../module.manifest.json');
const createModulePool = require('./config/database');
const buildAssetRouter = require('./routes/assetRoutes');
const buildEquipmentFiles = require('./routes/equipmentFileRoutes');
const buildChemicalRouter = require('./routes/chemicalRoutes');
const buildExternalRouter = require('./routes/externalRoutes');
const buildUnavailableRouter = require('./routes/unavailableRoutes');
const dailyReport = require('./lib/dailyReport');

module.exports = function register(coreApi) {
  // coreApi.pool is core's own database - this module's routes use its own pool.
  const moduleApi = { ...coreApi, pool: createModulePool(coreApi.getModuleConfig()) };
  const router = express.Router();
  const equipmentFiles = buildEquipmentFiles(moduleApi);
  router.use(equipmentFiles.router);
  router.use(buildAssetRouter(moduleApi, { onDelete: { equipment: equipmentFiles.removeAll } }));
  router.use(buildChemicalRouter(moduleApi));
  router.use(buildExternalRouter(moduleApi));
  router.use(buildUnavailableRouter(moduleApi));
  dailyReport.register(moduleApi);
  return {
    router,
    moduleId: manifest.id,
    label: manifest.label,
    version: manifest.version
  };
};
