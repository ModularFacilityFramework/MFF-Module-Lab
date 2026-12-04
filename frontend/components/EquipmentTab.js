import React from 'react';
import AssetRegister from './AssetRegister';

function EquipmentTab({ coreApi }) {
  return <AssetRegister coreApi={coreApi} kind="equipment" />;
}

export default EquipmentTab;
