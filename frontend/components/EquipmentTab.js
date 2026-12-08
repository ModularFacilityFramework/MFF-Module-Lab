import React from 'react';
import AssetRegister from './AssetRegister';

function EquipmentTab({ coreApi, canWrite }) {
  return <AssetRegister coreApi={coreApi} kind="equipment" canWrite={canWrite} />;
}

export default EquipmentTab;
