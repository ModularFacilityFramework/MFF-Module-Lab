// The CryoEM PUCK seen from above, with the notch at the top, so people can check
// MFF against the physical puck. 12 positions, each showing the number of its grid box:
//   outer ring of 8, clockwise from the top: 1 just right of the notch, 2 upper right,
//   3 lower right, 4 bottom right, 5 bottom left, 6 lower left, 7 upper left,
//   8 just left of the notch;
//   inner ring of 4, clockwise: 9 upper right (below 1), 10 lower right,
//   11 lower left, 12 upper left (below 8).
// Colours are core's variables only.
import React from 'react';

const CENTRE = 120;
const OUTER = { distance: 88, radius: 24 };
const INNER = { distance: 42, radius: 22 };

// Where each position sits: its angle clockwise from the top, and its ring.
const SPOTS = [
  ...Array.from({ length: 8 }, (unused, index) => ({ position: index + 1, angle: 22.5 + 45 * index, ring: OUTER })),
  ...Array.from({ length: 4 }, (unused, index) => ({ position: index + 9, angle: 45 + 90 * index, ring: INNER }))
];

const shorten = (text) => (text.length > 8 ? `${text.slice(0, 7)}…` : text);

// labels: 12 entries, the grid box number in each position, or empty/null for none.
// size: the width and height in pixels.
function PuckDiagram({ labels, size = 240, name }) {
  const entries = Array.isArray(labels) ? labels : [];
  return (
    <svg
      viewBox="0 0 240 240"
      width={size}
      height={size}
      role="img"
      aria-label={`${name ? `${name}: ` : ''}CryoEM PUCK seen from above, notch at the top. ${SPOTS.map(spot => `Position ${spot.position}: ${entries[spot.position - 1] || 'empty'}`).join('. ')}.`}
      style={{ maxWidth: '100%', height: 'auto', display: 'block' }}
    >
      <circle cx={CENTRE} cy={CENTRE} r="116" style={{ fill: 'var(--surface)', stroke: 'var(--ink-muted)', strokeWidth: 2 }} />
      {/* The notch (slot) at the top. */}
      <rect x="111" y="4" width="18" height="14" rx="3" style={{ fill: 'var(--ink-muted)' }}>
        <title>Notch</title>
      </rect>
      {SPOTS.map(spot => {
        const radians = (spot.angle * Math.PI) / 180;
        const x = CENTRE + spot.ring.distance * Math.sin(radians);
        const y = CENTRE - spot.ring.distance * Math.cos(radians);
        const label = entries[spot.position - 1] ? String(entries[spot.position - 1]) : '';
        return (
          <g key={spot.position}>
            <title>{`Position ${spot.position}: ${label || 'empty'}`}</title>
            <circle
              cx={x}
              cy={y}
              r={spot.ring.radius}
              style={{ fill: label ? 'var(--brand-light)' : 'var(--surface-alt)', stroke: label ? 'var(--brand)' : 'var(--line)', strokeWidth: 2 }}
            />
            <text x={x} y={y - (label ? 8 : 0)} textAnchor="middle" dominantBaseline="central" style={{ fill: 'var(--ink-muted)', fontSize: '10px' }}>
              {spot.position}
            </text>
            {label && (
              <text x={x} y={y + 7} textAnchor="middle" dominantBaseline="central" style={{ fill: 'var(--ink)', fontSize: '10px', fontWeight: 600 }}>
                {shorten(label)}
              </text>
            )}
          </g>
        );
      })}
    </svg>
  );
}

export default PuckDiagram;
