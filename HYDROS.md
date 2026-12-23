# C0.9 — Hydros
A bounded, browser-native experiment in conservative river flow and geometry-derived rigid voxel bodies. Hydros is a separate playable research scene; it does not replace the C0.8 general gas/adsorption/temporal model or the Nomos/Agora libraries. No mainline merge or general gameplay expansion.

## Physics
* SI depth-averaged Saint-Venant finite volumes: water depth plus two horizontal momenta. Rusanov face flux, hydrostatic reconstruction on a continuously defined bed, CFL bound, wet/dry positivity gate, Manning-like friction. Shared faces exchange water across every 32 m logical chunk. Inlet and outlet are open, with their fluxes explicitly ledgered. Tank walls reflect.
* 2 m river cells, 24 m wide, initial 384 m; up to 128 chunks (4,096 m, 24,576 cells). Downstream extension preserves the existing state and accounts for added inventory. All resident cells are stepped; memory is preallocated to the cap. Not an infinite or adaptive unloaded world.
* Connected 0.6 m solid voxels (wood 520 kg/m³; stone 2400 kg/m³), mass, center of mass and inertia calculated from the material geometry. Sealed air voids displace water. Locally horizontal surface intersects rotated voxel cubes to calculate displacement and center of buoyancy; gravity and buoyancy produce translation and torque. Drag on submerged exposed voxels gives equal/opposite horizontal impulses to the liquid; capped by effective mass. Rotational integration uses angular momentum and normalized quaternions. Approximate voxel-bottom contact, bank friction, chunk-neighbor rigid-body broad phase with bounding-radius contact. No boat-specific motion code.
* 24 bodies and 180 solid voxels/body. Browser editor exposes 8 × 4 × 6 geometry. Model approximations: no resolved three-dimensional displaced fluid volume, wave radiation/wakes, vertical reaction, open-hull flooding, free-surface enclosure inside an open hull, deformable materials, precise hull-hull contact, or energy conservation ledger. Buoyancy is hydrostatic; drag coefficient and friction are illustrative, not calibrated against measured field data. The initial boat test demonstrates plausible motion and formal conservation, not empirical river accuracy. No unified multi-physics/cross-scale owner contract yet.
* Dedicated module worker, transferable packed snapshots, bounded macro batches, serial compatibility fallback before simulation starts, canvas culling, pan/pinch, map and orthographic view, follow mode, time controls, geometry editor, numeric force/ledger inspection, SHA-256 checkpoint export and exact restoration. Checkpoint digest is integrity metadata, not a signature or independent peer review.

## Verification
Node 20+: `npm test` retains all 212 preceding tests and runs 20 Hydros checks (232 total). All pass. See results/hydros-verification.txt. The published C0.3 differential replay remains exact: 6/6, 96 macro windows (results/hydros-differential.txt).
* Closed calm tank at rest; analytic submerged fraction/centroid, tilted-cube symmetry and raft restoring torque; wood equilibrium and stone sinking; sealed vs open void.
* Seam flux, equal and opposite horizontal drag, cross-seam contact momentum; conservation across extension and multi-object travel.
* 81 simulated seconds: canoe 103.6 m/3 crossings; raft 104.7 m/4 crossings; log 103.4 m/3 crossings. Initial 96 m reach auto-extended to 352 m; maximum relative volume/horizontal momentum residual at final checkpoint 1.79e-15.
* Geometry rejection, exact checkpoint replay, tampering guard, snapshot buffer and compatibility transport, maximum resident size.
* Desktop Chromium live module worker and 402×874 portrait layout: ready, run/pause, hull workshop, launch fourth body, expand 384→640 m, run. This is not an on-device Safari or physical multi-touch test.
* Benchmark: tests/bench-hydros.mjs: warm-up 30 steps, measure 100 macro steps, three bodies, Node host only. Results in results/hydros-benchmark.txt. Not a frame-rate claim.

## Reproduce locally
```sh
npm test
node tests/bench-hydros.mjs
node tools/build-hydros.mjs hydros-dist
python -m http.server 8080 --directory hydros-dist
```
Visit http://localhost:8080/ (Hydros), /praxis/index.html (previous lab). Modules run locally, no external gameplay services. Use manual experiment checkpoints for portability.
