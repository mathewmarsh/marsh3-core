# Marsh³ C0.3 — Chronos

**Proposed, unpushed research patch.** Base: `research/c0.2-topology`, commit `4778f1c916991e183e849b5145bfc695e6ed855da5c921983134429873244cb3`. Development host validation on 2026-12-22. No MASH gameplay changes, release, deployment, remote branch creation, or merge. The original packed synchronous integrator remains the default and performance reference.

## Numerical and ownership contracts

For the minimum resident physical cell level L, propose macro interval H = min over cells of (local CFL limit × 2^(level−L)). Each spatial level l takes 2^(l−L) equal steps. There are 2^(maxLevel−L) integer ticks per macro interval. Clock counters are local to each resident level and must match the parent interval before work; every level ends on the exact same integer tick. Physical time is published once as start + H. This is level-based local stepping, not arbitrary cell-wise/asynchronous clocks or variable ratios based on velocity.

A level's beginning states remain constant while its child levels are advanced twice. Same-level faces exchange one Rusanov packet, using the C0.2 ideal-gas closure. A coarse/fine face uses a provisional coarse estimate on each of its four quadrants and fresh fluxes on each fine half-interval, against frozen beginning-of-step coarse boundary data. At synchronization:

    Q_coarse^final = Q_coarse^provisional + F_coarse - F_fine
    Q_fine^final   = Q_fine^start + F_fine + other fluxes

Here F is an extensive time-integrated vector oriented out of the coarse owner. Reflux replaces the coarse approximation, rather than creating a second material owner. Multiple face corrections to a cell are accumulated before checking admissibility. Reflecting walls apply only normal momentum, booked as a named external reaction. The finite-volume ledger closes for all five conserved components to floating-point residual.

One register belongs to one coarse cell key, axis, outward sign and parent step. On the relative integer lattice [0,2] × [0,2] × [0,2], each side must cover all eight space-time atoms exactly once. Coarse predictions cover each quadrant for both time slots; fine contributions cover a quadrant for one time slot. The face plan uses actual dyadic tangential coordinates and requires each spatial quadrant once. Disjointness is checked by bit mask, not approximate area-time. Physical weights are derived from the parent face area and duration. The register cannot accept an anonymous area/duration pair. Any overlap, gap, invalid coordinate, nonfinite packet or repeat consumption rejects. Packet values are floating point, coverage and local clock arithmetic are exact integer combinatorics.

Physical exterior surface patches remain the authoritative adsorbate/substrate/binding-energy owners. Their Langmuir split runs after each adjacent cell-level corrected Euler interval, including fine half-steps. Existing surface ordering and deterministic corners remain. Wall and surface support impulses are explicitly recorded; no physical state is added to retired parents. Adapt only at synchronization boundaries via world.refine/coarsen; the time plan follows cached topology identity. Independent gravity uses one macro interval and no new cross-domain force exchange; ordinary gravity integration energy error is not artificially corrected or promised exact.

## Transaction and limits

An initially excessive macro CFL, subsequent evolving local CFL, time-integrated corrected coarse CFL, invalid topology/register, nonpositive gas mass/pressure, surface failure, or gravity failure rejects. The caller can retry with a shorter interval (no automatic retries). Back up resident block state, surface inventories and body vectors/positions. The external ledger is staged separately. Only after success publish mesh/body/surface times, the macro tick and diagnostics. Failed macros restore all physical owners, unchanged committed ledger/counters and previous report. Derived caches can be populated during an aborted call; they carry no physical inventory. This is a synchronous in-process transaction, not a durable on-disk checkpoint or isolation from arbitrary external callbacks.

The coarse-state temporal interpolation is piecewise constant, so the method is first order. There is no conservative higher-order reconstruction, dynamic per-cell binning, moving interfaces, stability control for stiff surface kinetics beyond rejection, inter-chart force/work synchronization, automatic adaptive timestep retry, or production memory/throughput guarantee. Macro proposals constrain only Euler CFL; gravity accuracy still requires an independent user-selected cap. Neither browser nor phone performance was tested. The global finest-cell restriction is removed for coarse Euler updates, but each macro still must accommodate all fine ticks.

## API

```js
import { BlockMesh, ConservationWorld, GravitySystem, gasState } from './src/index.mjs';
const mesh = new BlockMesh({length:4, blockSize:2,
  initial:gasState(64,1,[0,0,0],100)});
const world = new ConservationWorld({mesh,bodies:new GravitySystem([],{G:0})});
world.refine('r');
world.refine('r0');
world.refine('r00');
const result = world.stepSubcycled(mesh.stableMacroDt(.3));
console.log(result.levels.map(({level,steps,clock})=>({level,steps,clock})));
console.log(result.cellUpdates, result.refluxes, world.audit([100,1000,1000,1000,1e5]));
// Original comparator: world.step(mesh.stableDt());
```

The frozen report also contains quantum, synchronizationTicks, physical start/end, face evaluations, surface updates, maxCfl, and maximum absolute reflux corrections per Q component (SI units differ by component).

**Breaking research API change:** `FluxRegister.add(side, density, {u0,u1,v0,v1,t0,t1})`. Rectangles are half-open. Existing tests that formerly supplied anonymous area/time values have been migrated to identify their exact patches; their conservation and rollback assertions remain. The 74 other baseline checks are untouched. This deliberate break prevents false verification by legacy callers.

## Verification

```sh
npm test
npm run test:chronos
npm run bench:chronos
```

Executed under Node v24.24.0, Linux x64, Intel Xeon Platinum 8573C. All 76 baseline checks and 21 new Chronos checks passed (97 total). Raw transcript: `results/chronos-verification.txt`. No separate package dependencies.

- Mixed nonuniform gas: normalized maximum residual 3.553e-18 across 20 macro steps and two corner orientations; audit scales [100, 1000, 1000, 1000, 1e5] in component units. Six active surface owners: 1.776e-18. Deterministic replay bit-identical on the same runtime and initial state; no cross-platform bitwise claim.
- Uniform level matches the synchronous Euler/surface path. Three levels step 1:2:4; the local clock rejects an unrepresentable timestamp interval.
- Late physical failed surface reaction, deliberately injected failure after three successful surface stages, evolving CFL failure and injected failure after gravity mutation all restore the prior physical snapshot. Clean retry matches independent replay.
- Fixed mixed mesh, T=0.06 s, 8/16/32 macros vs 512 synchronous steps: dimensionless extensive L1 errors 0.00133560, 0.000650748, 0.000313211 under [1 kg, 1 kg m/s (each axis), 3 J] component scales. Observed temporal orders 1.037 and 1.055.
- Smooth exact stationary Euler entropy profile (constant pressure, zero velocity, cosine density): at T=.08 s, mass L1 errors 0.0349410, 0.0200173, 0.0108119 kg for B=1,2,4. Higher-frequency sine profile (diagnostic) showed non-monotone very coarse errors 0.0363592, 0.0345207, 0.0398753, 0.0241584 kg at B=1,2,4,8. This is not a general convergence guarantee; a source-forced manufactured suite is still outstanding.
- Exact Sod Riemann density comparison, T=.12 s, planar discontinuity initially at the coarse/fine boundary: 0.0327847, 0.0438261, 0.0342382, 0.0268070 kg for B=1,2,4,8 (36 to 18,432 resident cells). Finest three tested grids improved; the coarsest point is anomalously lower than the next two, retained openly. Exact density cell averages approximated with 256 midpoint samples per x interval. No claim of shock position/order tolerance beyond this density comparison.

## Matched-physical-time benchmark

Median of three runs, each timing three equal macro windows after one warm-up; C0.2 packed synchronous steps use H/N, Chronos uses H with N fine intervals. Identical initial smooth fields/topology, CFL proposal .2, no interfaces or nonempty gravity; evolving states differ numerically. Each timing includes solver steps and world overhead, but not initial construction, adaptation, rendering or device performance. Raw per-run data: `results/chronos-benchmark.jsonl`.

| Cells | Fine intervals N | Sync cell updates | Chronos cell updates | Sync ms/window | Chronos ms/window |
|---:|---:|---:|---:|---:|---:|
| 512 | 1 | 512 | 512 | 0.533 | 1.661 |
| 176 | 4 | 704 | 424 | 0.114 | 4.020 |
| 288 | 16 | 4,608 | 1,864 | 1.260 | 13.421 |
| 400 | 64 | 25,600 | 7,624 | 5.878 | 39.216 |

The sparse 400-cell case reduces cell updates 70.2% (3.36× fewer), but is 6.67× slower by ratio of median timings. All four cases are slower. Register operations, recursive dispatch, object metadata and transactional checkpoint overhead need profiling and packed register/face scheduling before a production speed claim. The approximately 50× C0.2 recorded speedup to the reference OctreeMesh is historical, not a Chronos benchmark.

**Disposition:** candidate correctness/reference milestone only. Do not choose Chronos as the default or resume gameplay. Next: profile allocations and per-event operations, compact the register and scheduler into typed arrays, add independent manufactured-source and stricter shock comparisons, and repeat actual target-device benchmarks. Explicit approval is required before any repository publication.

**Follow-on candidate:** C0.3 was published on `research/c0.3-chronos`. The [C0.3-P1 performance proposal](CHRONOS-PERFORMANCE.md) retains this numerical contract and compares optimized execution directly with that published source. The timing table above is historical.
