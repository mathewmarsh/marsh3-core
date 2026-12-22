# Marsh³ C0.2 — sparse block topology

**Status:** working, separately selectable research backend; the original OctreeMesh remains the readable reference. This milestone preserves C0.1 and C0.1-I1, and does not resume MASH gameplay development or deploy a game update. Package version 0.2.0 refers to the research core.

## What changed

The old leaf mesh is physically conservative but discovers neighbors by comparing faces within coordinate planes and uses allocation-heavy per-face flux vectors. C0.2 adds `BlockMesh`: a sparse, resident block-octree with dyadic integer addresses, 2:1 face-balanced refinement, cached face adjacency, compact typed-array state blocks and a packed conservative Euler kernel. Interface patches use exactly the same physical cell face topology as the bulk; they are not render surfaces.

```text
                        root chart
                             |
                    sparse block octree
                    /                \
               coarse block       refined blocks
                   |                    |
                B^3 cells          B^3 cells each
                     \                 /
                    shared oriented faces
                             |
                 conservative flux + interface owners
```

A block is a refinement/storage unit; a cell is a finite-volume owner. Resident blocks tile the root domain at different depths. No dense array is allocated at the finest logical resolution, and retired parent blocks own no duplicate physical inventory. A block's packed Float64Array contains five extensive components per cell. Cell.q is a view of that storage, not a copy. It is an interleaved array-of-structures layout chosen to retain the existing Q-vector API; this is not yet a measured optimal SoA/SIMD layout.

### Address and face index

- `src/dyadic-index.mjs` maps a Morton/octant-style path r[0-7]* to exact integer coordinates. It stores only resident leaf keys and ancestor prefixes.
- To discover a face neighbor, query the adjacent same-level address: an existing ancestor denotes a coarse neighbor; an internal node denotes finer neighbors, found by descending only its touching subfaces. This eliminates plane-wide cross products. The worst case still depends on depth and number of touching descendants.
- Each oriented positive-axis face fragment appears once, with physical area and cell endpoint IDs. Negative root-boundary faces are added separately. Coarse/fine neighbors are reciprocal; interior fragments debit one owner and credit its neighbor with the identical packet.
- The typed face table (left/right Int32, axis Uint8, area Float64) and work buffers are cached until adaptation. Exterior face objects remain available to the C0.1-I1 surface registry. Explicit `neighbors(cellKey, axis, side)` provides touching-neighbor keys, level differences and areas for future block halo work.
- Blocks maintain 2:1 **face** balance, not an edge/corner balancing constraint. Refinement recursively closes coarse-face dependencies before committing. A coarsening that would violate face balance is rejected. Max resident blocks/cells and maximum depth are checked before committing an adaptation.

### Conservation and transactions

Refining a block produces eight child blocks. Each old cell partitions its extensive Q into eight equal-volume child cells (piecewise constant prolongation). Restriction sums eight fine cell vectors with compensated accumulation. These reference remapping operators preserve extensive mass, all three momentum components and total energy; unresolved fine-scale velocity structure thermalizes on coarsening, as in C0.1. Interface remapping independently preserves physical area, site capacity, adsorbate Q, substrate Q and signed binding energy. Use controlled world adaptation to make volume and interface topology changes one transaction.

The packed solver reproduces the reference Rusanov flux and stationary mirrored boundary condition. It precomputes cell pressure, velocity and sound speed, computes the shared face flux once, accumulates paired packets into reused work arrays, then validates all new states and the external wall-reaction ledger entry before committing. No energy correction is used. With active surfaces, the original operator-split Langmuir interface stage executes after the Euler stage. Failed interface advancement rolls back all volume states, body state, interface inventories, clocks and ledger entries. Failed remapping restores the old block and cell topology, face cache and scratch storage.

## API

```js
import { BlockMesh, ConservationWorld, GravitySystem, gasState }
  from './src/index.mjs';

const mesh = new BlockMesh({
  length: 100,                // m
  blockSize: 4,               // cells per block edge, power of two
  maxLevel: 8,                // block refinement depth
  maxBlocks: 4096,
  maxCells: 262144,
  initial: gasState(100 ** 3, 1.2, [0, 0, 0], 101325)
});

const world = new ConservationWorld({
  mesh,
  bodies: new GravitySystem([], { G: 0 }),
  interfaces: [{
    id: 'surface', axis: 0, side: -1,
    capacityPerArea: .001,
    substrateMassPerArea: 2,
    substrateEnergyPerArea: 100,
    ka: 2, kd: .3, bindingJPerKg: 100,
    desorbSpecificEnergy: 100
  }]
});

world.refine('r');              // Refine block (not an arbitrary cell)
world.refine('r0');             // Automatic face balancing
world.step(mesh.stableDt());
console.log(mesh.blockCount, mesh.count, mesh.uniformFinestCells);
console.log(mesh.topologyError(), mesh.balanceError());
console.log(world.audit([1.2e6, 1e8, 1e8, 1e8, 1e12]));
```

Block sizes 1, 2, 4, 8 and 16 are accepted. Default 4 is a provisional tradeoff between local refinement granularity and metadata overhead. The total dyadic cell depth is limited to 16 within one chart; a hierarchical frame tree remains necessary for extreme scale ranges. The initial gasState's volume is the root volume, not a single cell's volume. Cell get/leafAt use physical cell addresses, while refine/coarsen accept resident block keys (coarsen accepts the parent block key). Cell views become invalid after a topology change; reacquire by address. Fixed interface definitions are added at world initialization and bound species are owned separately from bulk.

## Validation and performance

Run:
```sh
npm test
npm run bench:topology
```

The original 28 core, 12 adsorption and 15 interface tests remain unchanged. C0.2 adds 21 topology tests, including reciprocal face coverage, unique face fragments, independent face-set comparison, balance cascades, resident-budget rollback, nonuniform conservative prolongation/restriction, Euler trajectory equivalence, boundary impulses, all-six-surface coupling, full rollback, microscopic geometry and deep sparse adaptation.

Measured maximum absolute component difference after 20 mixed-resolution pressure-pulse steps against the original solver: 2.842e-14 (component units depend on Q). Combined six-surface normalized residual: 3.638e-17 under explicit test scales. This is equivalence to a first-order reference ideal-gas solver, not validated water or material chemistry.

Comparative Node development-host benchmark: median of three 20-tick measurements after eight warm-up ticks for matched uniform grids, same pressure pulse and CFL policy. Topology timing measures construction of the first cached face table after the resident-cell index exists; it excludes block construction and adaptation. Coupled timing includes 20 post-warm-up world steps with adsorption and rollback checkpoints. Results are machine- and runtime-dependent.

| Resident cells | Reference face build (ms) | Block face build (ms) | Reference tick (ms) | Block tick (ms) |
|---:|---:|---:|---:|---:|
| 64 | 2.934 | 1.047 | 0.707 | 0.054 |
| 512 | 26.055 | 2.073 | 4.679 | 0.222 |
| 4,096 | 542.444 | 6.077 | 41.408 | 0.834 |

The 32,768-cell packed run measured 10.647 ms/tick (8³ cells/block). The matched 512-cell, 64-surface-patch coupled benchmark measured 5.368 ms/tick reference versus 0.878 ms/tick block; bound mass was identical to the printed precision. Deep sparse corner: 85 resident blocks and 680 cells versus 549,755,813,888 logical finest-level uniform cells; only 27,200 bytes of conserved cell-state arrays were allocated, with zero topology and face-balance errors. This is a spatial hierarchy demonstration, not simulation of that many active cells.

The 4,096-cell packed case accounts for 942,848 bytes of typed state, face table and work buffers; the reference number in the JSON is state arrays only. These are **not total process/heap memory** and must not be compared as total memory estimates. JS Map, cell view, face object and allocator overhead are excluded. Raw data: `results/topology-benchmark.jsonl`. Test output: `results/topology-verification.txt`.

## Remaining limitations and next gates

- The optimized solver still creates compatibility cell/face objects. Any adaptation rebuilds the resident-cell index and invalidates the face table globally; balance closure builds temporary sparse indices. Incremental block-neighbor/halo caches and eviction/streaming are not implemented. The new topology is real but still a research implementation, not the final production-scale code.
- Refinement is explicitly requested, not error-estimator-driven. No automatically moving active region, mesh-gravity coupling, immersed/moving interfaces, or multispecies transport.
- Only synchronous time integration is implemented. The finest active cell still limits the entire shared timestep; the sparse-grid demonstration does not remove this bound. C0.3 must integrate local clocks, flux registers with spatial and temporal patch coverage, synchronization, and convergence tests.
- Model is first-order ideal compressible gas; no free-surface water, rotating planetary reference frames, or fully resolved reactive boundary conditions. The interface model remains stationary exterior surface adsorption, single species.
- No renderer, production game integration, browser/iPhone/MacBook performance measurements, or new gameplay. All timing is development-host Node computation, excluding rendering and application load time.

C0.3 — Chronos remains the next foundational milestone. Do not resume feature work during the freeze.

**C0.3 follow-on (proposed):** [CHRONOS.md](CHRONOS.md) documents the independent selectable local-step path. The synchronous benchmark and limitations above are historical C0.2 measurements, not C0.3 throughput claims.
