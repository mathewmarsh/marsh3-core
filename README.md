# Marsh³ Conservation Core — research milestone C0.8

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
- `flux-register.mjs`: time- and area-integrated coarse/fine mismatch reconciliation for an interface. Rejects incomplete/overfilled accounting and double consumption. Requires exact signed dyadic space-time rectangles, rejecting overlap/gaps before reflux. C0.3 uses these registers in a real multirate integrator.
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

See [TOPOLOGY.md](TOPOLOGY.md). The new `BlockMesh` backend uses packed resident blocks, hierarchy-indexed face neighbors, 2:1 face balance, cached typed flux tables and conservative volume/surface remapping. The original `OctreeMesh` remains the comparison reference. The C0.2 baseline contained 76 checks across four suites. Run `npm run bench:topology` for matched synchronous numerical performance measurements. The C0.2 research version was 0.2.0; MASH gameplay development stays frozen.

## C0.3 — Chronos (proposed research patch)

See [CHRONOS.md](CHRONOS.md) for the selectable dyadic local-step integrator, explicit space-time patch protocol, synchronization/rollback contracts, validation, measured performance and open gates. Use `world.stepSubcycled(mesh.stableMacroDt())` with `BlockMesh`; `world.step(dt)` remains unchanged as the synchronous comparator. No gameplay or deployment.

### C0.3-P1 — packed scheduler optimization candidate

See [CHRONOS-PERFORMANCE.md](CHRONOS-PERFORMANCE.md) for CPU profile evidence, packed register and dispatch design, differential testing against published C0.3 and matched physical-time benchmarks. The original C0.3 benchmark in CHRONOS.md is historical. This was an unpushed performance proposal; C0.4 includes it as a separate precursor candidate without modifying the original C0.3 branch. It does not resume gameplay.

## C0.4 — Nomos (research candidate)

See [NOMOS.md](NOMOS.md) for the dimension-checked JSON law API, immutable profile locks, conservative mixed-resolution face packets, atomic Chronos + Nomos macro boundary, reproducible fixture runner and community review protocol. Sample models and pinned experiments are included under `models/` and `experiments/`. Run `npm run test:nomos` and the replay commands in NOMOS.md. The law-only transport operator is an isolated experiment helper; use `world.stepNomos(dt, profile)` for a full Chronos macro. P1 optimization is included as a precursor candidate without altering the published C0.3 branch. No gameplay change or production integrator switch.

## C0.5 — Empirica (research candidate)

See [EMPIRICA.md](EMPIRICA.md) for shared comparison protocols, source-record and apparatus identity, model/evidence/build locks, primary falsification criteria, timestep checks and reproducible scientific receipts. Run `npm run test:empirica` or `node tools/empirica.mjs run studies/diffusion`. The included three-model benchmark uses a separate analytic ODE reference, not empirical data. All Nomos law API/profile versions and prior solver paths remain unchanged; the gameplay freeze is retained.

## C0.6 — Agora (research candidate)

See [AGORA.md](AGORA.md) for offline signed event exchange, versioned model namespaces, independent reproduction receipts, peer review, local trust policies and the read-only browser inspector. Run `npm run agora -- demo` or `npm run test:agora`. No Empirica source or pinned study is changed; no gameplay release.

## C0.7 — Synthesis (experimental integration)

See [SYNTHESIS.md](SYNTHESIS.md) for the touch-first, replayable physics workbench. This separate UI integration is the only exception to the gameplay freeze. No production gameplay merge. Run `npm run test:synthesis` and `node tools/build-synthesis.mjs synthesis-dist`.

## C0.8 — Praxis (private playtest)

See [PRAXIS.md](PRAXIS.md) for the privately deployed worker-backed interface, touch compatibility, measured geometry reuse, verification and test instructions. Original Core and C0.7 journal semantics remain unchanged.

## C0.9 — Hydros

[HYDROS.md](HYDROS.md): playable, chunk-spanning conservative river flow and geometry-derived 3D rigid voxel solids. The 212 C0.8 checks remain unchanged; 20 Hydros checks add analytic buoyancy, momentum exchange, multi-body travel, checkpoint and scaling validation (232 total). Run `npm test` or `node tools/build-hydros.mjs hydros-dist`. Hydros uses depth-averaged flow and approximate contacts; it is not full 3D CFD, validated field hydrology or the final adaptive cross-scale engine. All earlier lab routes remain available.
