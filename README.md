# Marsh³ Conservation Core — research milestone C0.1

**Development freeze, effective 2026-12-21:** Halt new gameplay features, worlds, material breadth, creature agents, mechanics, cosmetic work and public releases. Only work needed to establish a unified, multiscale, physically auditable engine framework is authorized by this directive. Keep playable MASH v0.5 Machina unchanged until the replacement is validated. Resume feature development only by explicit decision.

This independent JavaScript ES module package is a reference kernel; it does not depend on the live game, renderer or external libraries. It is designed to be integrated into a successor engine, not yet plugged into the existing cellular automaton. No save migration or deployment has been attempted.

## Run and inspect

Node.js 20+:
```sh
npm test
npm run bench
```

Browser-native modules can import `src/index.mjs` when served over HTTP. There are no network calls or package dependencies.

### Implemented contracts

- `accounting.mjs`: one extensive vector [mass, px, py, pz, energy] in kg, kg·m/s, J; internal energy plus kinetic energy for material owners. Potential energy is separately inventoried once by its interaction owner. Named external source ledger, compensated totals, atomic paired state transfer, explicitly dissipative momentum coupling, SI conversion and inertial-frame boosts.
- `octree.mjs`: true 3D leaf-only octree with explicit refinement/coarsening; conservative volume-integrated state, shared face patches between arbitrary refinement levels, cached topology, reflecting boundaries, first-order ideal-gas Euler flux (local Lax–Friedrichs/Rusanov) and synchronous CFL-constrained steps. No duplicate parent state is counted as physical matter.
- `flux-register.mjs`: time- and area-integrated coarse/fine mismatch reconciliation for an interface. Rejects incomplete/overfilled accounting and double consumption. Caller must establish correct spatial/time patch coverage; the actual mesh currently uses synchronized shared fluxes, not multirate advancement.
- `gravity.mjs`: small direct N-body system, pairwise gravitational forces, matching potential energy including optional consistent softening, kick–drift–kick integration. Energy error is measured, not hidden by an artificial correction.
- `frames.mjs`: local hierarchical spatial addresses, exact retention of nearby offsets in shared local frames, lowest-common-ancestor relative transforms. Static, aligned charts only; not geodetic, rotating, or dynamical.
- `world.mjs`: common inventory of mesh and bodies within one inertial local chart, guarded synchronized stepping and equal/opposite drag with dissipated kinetic energy deposited as heat. Drag is an illustrative bounded coupling law, not resolved fluid–solid contact.

## Validation

See `tests/verify.mjs` and `results/verification.txt`. The tests cover actual updates, not merely formulas. They establish algebraic conservation and benchmark numerical behavior in specific cases, not fidelity for all natural phenomena.

## Next action

Read [ARCHITECTURE.md](ARCHITECTURE.md) before starting another sprint. C0.1 is a foundation experiment and research gate. It is not a new MASH gameplay release and does not simulate a seamless valley-to-solar-system world yet.

## C0.1-I1 — first-class interface research branch

See [INTERFACES.md](INTERFACES.md) for the stationary exterior-boundary interface ownership contract, conservative octree surface remapping, and the coupled gas/adsorption experiment. [ADSORPTION.md](ADSORPTION.md) documents the independent closed-batch reference. The extended `npm test` runs all three suites: 28 core conservation, 12 batch adsorption, and 15 integrated-interface checks. These are separate research models, not an atomistic solver or MASH gameplay release. The development freeze remains in force.

## C0.2 — sparse adaptive block topology

See [TOPOLOGY.md](TOPOLOGY.md). The new `BlockMesh` backend uses packed resident blocks, hierarchy-indexed face neighbors, 2:1 face balance, cached typed flux tables and conservative volume/surface remapping. The original `OctreeMesh` remains the comparison reference. Run `npm test` for 76 checks across all four suites, or `npm run bench:topology` for matched numerical performance measurements. The research package version is 0.2.0; MASH gameplay development stays frozen.
