// A CryoEM PUCK drawn with core's PuckDiagram (each grid box drawn as the real box, in
// CryoEM's colour for it). Clicking a box shows that box beside the puck with core's
// GridBoxDiagram and its grids. Needs MFF-core 0.1.429.
//
// kind: 'mitegen-gen2-cryoem' or 'moldim-cryoem'.
// wells: one entry per well in order: null when empty, else
//   { id, label (the box number), colour ("#RRGGBB" or null, grey), protein, clipped, unclipped }
//   (clipped and unclipped: the grid positions, as CryoEM gives them, passed on as they are).
// stateKey: where the chosen well is kept for the user.
import React from 'react';

function PuckDrawing({ coreApi, kind, wells, size = 240, stateKey }) {
  const { PuckDiagram, GridBoxDiagram } = coreApi.ui;
  // The chosen well number, 0 for none.
  const [selected, setSelected] = coreApi.usePageState(stateKey, 0, value => Number.isInteger(value));
  if (!PuckDiagram || !GridBoxDiagram) return <div className="mff-muted">Needs MFF-core 0.1.429.</div>;

  // Core draws by well number: { 3: { boxNumber, colour, label } }; a well not there is empty.
  const positions = {};
  wells.forEach((well, index) => {
    if (well) positions[index + 1] = { boxNumber: well.label, colour: well.colour || undefined, label: well.protein || undefined };
  });
  // A well that is empty now is not shown beside the puck.
  const open = selected && wells[selected - 1] ? selected : 0;
  const box = open ? wells[open - 1] : null;
  return (
    <div style={{ display: 'flex', flexWrap: 'wrap', gap: '16px', alignItems: 'flex-start' }}>
      <div style={{ flex: '0 0 auto' }}>
        <PuckDiagram
          kind={kind}
          positions={positions}
          selected={open || undefined}
          onSelect={well => setSelected(well === open ? 0 : well || 0)}
          size={size}
        />
      </div>
      {box && (
        <div style={{ flex: '1 1 260px', minWidth: 0 }}>
          <GridBoxDiagram
            boxNumber={box.label}
            colour={box.colour || undefined}
            clipped={box.clipped || []}
            unclipped={box.unclipped || []}
          />
        </div>
      )}
    </div>
  );
}

export default PuckDrawing;
