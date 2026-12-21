# Marsh³ — first-class interface ownership (C0.1-I1)

**Status:** research extension to C0.1; stationary exterior mesh interfaces only. This does not resume gameplay development, replace C0.2 topology priorities, or change the live MASH release.

## Ownership contract

A boundary patch is a physical entity, not a rendering triangle. Stable identity is the declared surface ID and adjacent octree leaf address. Each active patch stores its physical area, center in the current inertial chart, outward unit normal, finite site capacity, and three mutually exclusive accounts:

- **Adsorbed layer** — its own conserved extensive vector Q = (m, px, py, pz, E). In this fixed-surface reference the adsorbate retains only mass; momentum and thermal energy are not stored in the layer.
- **Stationary substrate** — its own conserved vector, including support mass and thermal energy. This is a new finite reservoir defined at initialization, not a duplicate existing mesh or gravitational-body mass.
- **Binding interaction** — signed energy -h*m, accounted once by the interface, with h in J/kg. It is not additional matter.

The global inventory includes mesh leaves, gravitational bodies (and their pair potential), and these interface-owned vectors. Each owner participates once. The ordinary closed-system ledger can audit this entire inventory. Adsorbate that is bound is no longer included in bulk gas.

## API

```js
import { OctreeMesh, GravitySystem, ConservationWorld, gasState }
  from './src/index.mjs';

const mesh = new OctreeMesh({
  length: 2, initial: gasState(8, 1, [0, 0, 0], 100)
});

const world = new ConservationWorld({
  mesh,
  bodies: new GravitySystem([], { G: 0 }),
  interfaces: [{
    id: 'adsorbing-wall', axis: 0, side: -1,
    capacityPerArea: 0.05,     // kg/m²
    substrateMassPerArea: 2,   // kg/m²
    substrateEnergyPerArea: 100, // J/m²
    initialCoverage: 0,
    ka: 4, kd: 0.3,
    bindingJPerKg: 60,
    desorbSpecificEnergy: 20
  }]
});

world.refine('r');
world.step(mesh.stableDt());
console.log(world.interfaces.patches().map(p => ({
  id: p.id, area: p.area, boundMass: p.boundMass, coverage: p.coverage
})));
console.log(world.audit([100, 1000, 1000, 1000, 1e5]));
```

Parameters are synthetic. Axis 0/1/2 is X/Y/Z; side -1/+1 selects the corresponding exterior root face. Only one definition per boundary side and one per surface ID are permitted. Substrate inventory and initial bound mass are initial conditions, included in the world ledger initial state. Do not also register them as gravitational bodies.

## Conservative AMR interface remapping

The patch topology is derived directly from physical boundary faces of the existing leaf octree. A boundary parent is retired when refined, and its four coplanar children own the partitioned area, capacity, substrate mass, thermal energy and bound mass. Coarsening sums extensive child quantities; it does not average coverage or retain the parent as a redundant owner. A cached face-topology identity avoids remapping on unchanged timesteps. Ancestry aggregation replaces pairwise overlap testing for these dyadic Cartesian boundary patches.

Use `world.refine(key)` and `world.coarsen(key)` for immediate remapping; direct mesh adaptation is also reconciled before the next world advance. Remapping verifies geometric area and conservation of the adsorbate and substrate vectors separately before replacing the registry. Geometry not represented by these exterior Cartesian faces (arbitrary immersed geometry, cut cells, gas/liquid internal interfaces, moving material contacts) is intentionally out of scope.

## Synchronized surface exchange

The gas is a single adsorbable species. The continuum Euler transport update runs first. Then each active patch uses a first-order backward-Euler Langmuir rate (the same bounded solver used for the closed-batch reference experiment). Incidence flux comes from the adjacent well-mixed cell, not an atomistic collision calculation. Different walls meeting a corner are processed in a deterministic canonical order; updates are operator-split, not fully simultaneous reactive boundary fluxes.

On adsorption, the gas loses the parcel's mass and its proportional momentum and energy. The layer gains mass; the stationary substrate gains parcel energy plus released binding energy. The stationary constraint supplies the signed reaction impulse to the external ledger, with zero wall work. On desorption, a zero-mean-velocity gas parcel is added, with prescribed specific internal energy, at the cost of both binding and parcel energy from the substrate. This is an illustrative closure, not temperature-dependent chemical thermodynamic equilibrium. Insufficient substrate energy, negative gas pressure, or other invalid state causes the whole world step to roll back, including particle state, mesh state, interfaces, clocks and external ledger entries.

The surface operator runs at synchronized shared timesteps. The existing reflecting Euler boundary is followed by a local reaction stage; this is not a fully resolved reactive boundary condition. Multi-rate interface flux registers, advection/diffusion of component species, moving-frame coupling, stress, electrochemistry and self-gravity of interface material remain future work.

## Gate evidence

Run `npm test` (no dependencies). The separate results file `results/interfaces-verification.txt` records tests executed against the pinned GitHub main baseline plus this extension.

Next foundational work: C0.2 sparse block topology and neighbor indexing; integrate physical interface IDs and extensive stores into that design. Then define species/charge and chemical energy ownership, immersed and moving interfaces, multirate interface fluxes, and experimentally calibrated thermodynamics. No render or gameplay release.

## C0.2 block integration

The same interface registry is compatible with the sparse `BlockMesh` backend described in [TOPOLOGY.md](TOPOLOGY.md). Surface patch addresses refer to cells, not storage blocks. World-controlled block refinement and restriction remap the interface inventory, including balancing cascades; a failed surface remap restores the old sparse topology. The combined topology suite includes all six active boundaries, mixed resolution and reference-world comparison. Surface closures and limitations are otherwise unchanged.
