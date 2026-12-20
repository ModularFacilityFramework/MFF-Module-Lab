// A CryoEM PUCK drawn with core's PuckDiagram (each grid box drawn as the real box, in
// CryoEM's colour for it). Clicking a box shows that box beside the puck with core's
// GridBoxDiagram. Needs MFF-core with coreApi.ui.PuckDiagram and coreApi.ui.GridBoxDiagram.
//
// kind: 'mitegen-gen2-cryoem' or 'moldim-cryoem'.
// wells: one entry per well in order: null when empty, else { id, label, colour }
//   (id: the CryoEM grid box id, label: its number, colour: "#RRGGBB" or null for grey).
// stateKey: where the chosen box is kept for the user.
import React from 'react';

function PuckDrawing({ coreApi, kind, wells, size = 240, name, stateKey }) {
  const { PuckDiagram, GridBoxDiagram } = coreApi.ui;
  const [selected, setSelected] = coreApi.usePageState(stateKey, 0, value => Number.isInteger(value));
  if (!PuckDiagram) return <div className="mff-muted">Needs MFF-core with the puck drawing (coreApi.ui.PuckDiagram).</div>;
  // A box that is no longer in the puck is not shown beside it.
  const open = selected && wells.some(well => well && well.id === selected) ? selected : 0;
  return (
    <div style={{ display: 'flex', flexWrap: 'wrap', gap: '16px', alignItems: 'flex-start' }}>
      <div style={{ flex: '0 0 auto' }}>
        <PuckDiagram
          kind={kind}
          wells={wells.map(well => (well ? { id: well.id, label: well.label, colour: well.colour || null } : null))}
          size={size}
          name={name}
          selectedId={open || null}
          onSelect={well => setSelected(well && well.id === open ? 0 : (well && well.id) || 0)}
        />
      </div>
      {open !== 0 && GridBoxDiagram && (
        <div style={{ flex: '1 1 260px', minWidth: 0 }}>
          <GridBoxDiagram gridBoxId={open} />
        </div>
      )}
    </div>
  );
}

export default PuckDrawing;
