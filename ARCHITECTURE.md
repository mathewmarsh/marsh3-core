# Architecture decision record — one universe, heterogeneous solvers

Status: proposed governing architecture; C0.1 implementation is explicitly identified in README.

## First principles

A single numerical method is neither required nor appropriate across the roughly 12 orders of magnitude between a meter and outer-planet orbital distances. A game may depict all domains as voxels, but a fluid control volume, a structural element, a planet and a rendered surface are different mathematical objects. Unification must take place at their physical contracts, ownership, coordinates, clocks, interfaces, and observability—not by reducing all of reality to a single synchronous voxel grid.

1. Each physical quantity has exactly one authoritative owner. For a material control volume, the vector is Q = (m, px, py, pz, E). Momentum is a vector and energy is total kinetic + internal. External feeds, sinks, heaters, imposed forces, open boundaries, and player edits are named transactions. Potential, elastic, rotational, chemical, radiation, and other energy stores enter the inventory once when the associated solver exists.
2. For a closed classical system, the signed sum of internal transfers is zero. For an open system, the predicted inventory is the initial inventory plus the integrated external exchange. Residual = measured inventory - predicted inventory. Report residual by quantity in units and normalized by an explicit physically meaningful scale; do not normalize by near-zero system momentum or near-zero net energy. Keep momentum components and angular momentum separate. Conservation alone does not imply correctness.
3. Distinguish conserved transport from numerical integration error. A finite-volume update uses a shared outward face flux, multiplied by area and duration. Internal faces debit one owner and credit its neighbor. At asynchronous coarse/fine boundaries, accumulate resolved subface fluxes over the synchronization window, apply reflux, and measure the budget. Classical symplectic orbit solvers typically have timestep-dependent energy error; never disguise this as an external source.
4. Mesh topology is not material ownership. Rendering can simplify geometric detail independently; the camera never changes physical state. Refinement/restriction must preserve extensive quantities and disclose what fine-scale structure is discarded (e.g. unresolved relative kinetic energy). Internal energy closures and species masses must be introduced explicitly when mixture or phase physics requires them.
5. Classical nonrelativistic mechanics is the initial valid regime; SI is the exchange convention. Use scale-appropriate numerical unit normalizations locally and a hierarchical frame tree. Gravitational binding energy and external work require explicit reference conventions. Neither barycentric nor planetary rotating frames can be mixed without transformation, including non-inertial effects. The current frame code is aligned/static, not the eventual dynamical solver.

## Target topology

```text
                 observation / 2D slice / 3D view
                               |
                     camera-relative render LOD
                               |
           world hierarchy (frames, clocks, ownership, IDs)
                    /             |             \
             fluid AMR       solid/bond      orbital bodies
         conservative faces     solver        gravity tree/mesh
                    \             |             /
                paired exchange interfaces + source ledger
                               |
                  global and local conservation audit
```

Use a hybrid sparse block-octree: spatially indexed uniform cell blocks at dyadic refinement levels, with ghost/halo exchange and conservative synchronization between blocks. The first prototype uses individual leaf cubes to expose the math. Production target: Morton or equivalent spatial keys, bounded levels within charts, 2:1 neighbor balance, fixed-size structure-of-arrays blocks, cached neighbor lists, deterministic work ordering and explicit budgets for refinement/eviction. Block sizes are parameters to benchmark, not a commitment.

Beyond local block AMR, nest moving frames: outer orbital chart, planet-centered chart, surface tangent chart, terrain/world chart, localized lab. The frame hierarchy must support moving and rotating transforms, datum and geodetic mapping, precision-safe camera-relative coordinates, and inertial-frame conservation audits. A parent representation can supply boundary conditions and receive the aggregate flux/force from children; it must not also own a duplicate copy of child mass or energy. Promoting/demoting a regional model requires a defined projection and budget test. A full Solar-System-to-valley transition must couple rather than spawn unrelated worlds on zoom.

Time is physical, not a rendering tick. The future scheduler uses local stability limits (CFL for fluid transport, gravity timestep/accuracy for orbits, contact and stiffness constraints for solids) and integer synchronization windows. A single global timestep would be intractable. Implement subcycling with integrated interface fluxes, force/work accumulation and deterministic synchronization. Distinct local timesteps cannot be freely mixed without coupling error control.

## Solver families and applicability

| Regime | Candidate numerical model | Required coupling |
|---|---|---|
| Liquid free vsurfaces/valley | Conservative finite-volume volume fractions and incompressible pressure projection; shallow-water solver for coarse watersheds | Mass, pressure work, momentum, wet/dry interface |
| Air and compressible flow | Conservative Euler/Navier–Stokes with equation of state, transport and appropriate shock method | Pressure, drag, thermal exchange |
| Terrain/solids | Continuum/elastic or bonded representation with rigid bodies/fracture where applicable | Contact impulses, work, thermal energy |
| Planet surfaces | Regional atmospheric/hydrological model on curved surface; nested Cartesian regions as appropriate | Area/volume, water budget, radiation, gravity/tides |
| Orbital mechanics | Direct small-N reference; tree/particle mesh / hybrid gravity for large N; suitable orbital integration | Pair force, angular momentum, binding energy, long/short-range force split |

Avoid selecting a single fluid solver for gas, water, and planetary weather. An ideal compressible gas is a useful reference equation; it is not a validated water model. Avoid approximating planets with billions of material voxels. Avoid claiming the solar-system prototype includes all planets, surface physics, tides or radiation.

## Migration of existing Machina

The v0.5 engine stores a dense material ID per voxel, along with nominal temperature, age, charge, and devices; it does not track physical mass, momentum, heat capacity, or total energy. Its movement stamps, symbolic reactions, discrete heaters, pumps, and simplified rotors cannot be treated as a conserved solver merely by adding a dashboard. Keep it intact as a compatibility player and continue running its 132 regression checks. Before migration, define material composition, density, volume, thermal state, physical tick/units, and ownership for cells and mechanisms. Specify how approximate legacy states can be initialized, label data that cannot be reconstructed, and preserve the original save. Do not silently fabricate historical energies/velocities. Build and validate a bridge to the new data model before switching rendering or construction to it.

## R&D-only release gates

| Gate | Demonstration and must-pass evidence |
|---|---|
| C0.1 (this milestone) | Explicit extensive accounting, conservative mixed-level gas mesh, refinement and coarsening, named wall impulses, recoil/drag and gravity inventory, local frame address, flux register, reproducible reference tests |
| C0.2 | Production sparse block index, 2:1 balance, neighbor halo/face indexing, stable memory and cost profiling; compare against reference results; use typed arrays/workers only when profiling justifies |
| C0.3 | Actual multi-rate subcycling and synchronization, coarse/fine conservation and convergence, manufactured solution and shock-tube comparisons at multiple resolutions; failure rollback/checkpoint reproducibility |
| C0.4 | A conservative liquid free-surface reference (lake at rest, communicating vessels, closed tank, dam-break benchmark); specify tolerances against analytic/reference results and prove sources/sinks |
| C0.5 | Fluid/body coupling: buoyancy, drag, action/reaction, pressure work and angular momentum; test limits/energy behavior, then coupling with gas and thermal state |
| C0.6 | Orbital solver and hierarchical moving charts with correct inertial transforms and variable physical scales; test multiple bodies, orbital convergence, tidal field, and localized gravity feedback without double-counted mass |
| C0.7 | Demonstrate a causally coupled coarse planetary/orbital representation and a locally refined terrain/valley experiment with numerical budgets exposed; camera transition independent of simulation |
| C0.8 | Full stress suite on actual target MacBook and iPhone; robust persistent hierarchy/restore; model documentation; only then propose a feature-resumption decision |

Order and tolerances are provisional engineering decisions; do not promise schedules. Some numerical tasks can advance in tandem; none exempts the common audit. For future validation, distinguish conservation residual, convergence against a known solution, physical model agreement, and performance. Select tolerances per benchmark by scale and accuracy needs, rather than universal absolute thresholds.

## C0.1 limitations and next optimization

Leaf topology is built via pair testing within face-plane groups; it is intentionally not production-efficient. First-order flux is diffusive and CFL-limited by the smallest cell; refinement is explicit, not driven by error estimators, and 2:1 balance is not enforced. No vacuum solver, multiphase interface, viscosity, free-surface water, mesh gravity, hydrostatic pressure balance in a gravity field, solid stress, moving-boundary collision, AMR time subcycling, or automatic inter-chart coupling. FluxRegister validates aggregate area-time, not unique spatial/temporal coverage. Coarsening preserves total energy but homogenizes unresolved kinetic structure; the loss of resolved information matters. Direct gravity is O(N²), fixed-step, no collision treatment or close-encounter adaptive integration. Combined drag is an example of a local shared-inertial-coordinate coupling, not a complete planetary fluid/solid solver. Static frames preserve nearby relative positions; distant differences still have finite floating precision. No new frontend, commercial release, real-world engineering certification, or iPhone performance claim.

## Primary references

- M. J. Berger & P. Colella (1989), *Local adaptive mesh refinement for shock hydrodynamics*, Journal of Computational Physics, doi:10.1016/0021-9991(89)90035-1. https://www.sciencedirect.com/science/article/pii/0021999189900351
- AMReX, *AmrCore Source Code: Details — Using FluxRegisters* (accessed 2026-12-21). https://amrex-codes.github.io/amrex/docs_html/AmrCore.html
- REBOUND, integrator package and documentation (accessed 2026-12-21). https://rebound.hanno-rein.de/ — reference for solver selection and orbital integration practice, not used as a code dependency.

All prototype implementations are original; references establish the relevant numerical methods.

## C0.1-I1 addendum — physical interfaces as authoritative owners

Interface geometry is not merely a rendered face. A physical surface can own an extensive inventory per unit area and an interaction energy, distinct from adjoining bulk owners. Stable interface IDs, actual physical area, oriented adjacency, and a clear ownership contract are required. Refinement and restriction must conserve bound species inventory, surface capacity, substrate inventory and interaction energy without retaining duplicate parent state. A surface transfer uses the same mass, momentum and energy audit as volume-to-volume exchange; externally constrained surfaces must record reaction impulse and external work explicitly. Geometry remapping and numerical time updates are separate operations.

The branch's [stationary exterior-interface reference](INTERFACES.md) implements this contract for the leaf octree's fixed boundary faces. It is a conservative benchmark, not an immersed/moving-interface or real-material thermochemistry solver. Production C0.2 block topology must preserve interface ownership; C0.3 multirate work must account for integrated surface exchange consistently with face fluxes.

## C0.2 — forward-compatible block topology decision

The reference implementation now includes the selectable sparse block backend documented in [TOPOLOGY.md](TOPOLOGY.md). Physical cell/patch IDs remain dyadic addresses independent of rendering. Resident blocks group cell owners; an internal or retired block must never own redundant physical quantities. Hierarchical neighbor lookup and canonical shared face fragments replace plane-wide pairing. Refinement closes 2:1 face dependencies, enforces resident budgets, and remaps interface ownership transactionally. The packed interleaved typed state retains the conserved-vector API; final SoA/halo/streaming layout and incremental adaptation remain profiling-driven optimization tasks. C0.3 must use the interface and volume face identity to synchronize integrated fluxes over local time intervals. No gameplay development is resumed.

## C0.3 — proposed temporal contract

Within one balanced BlockMesh chart, each resident spatial level advances on a dyadic clock, using first-order frozen coarse boundary data and two fine intervals per parent. A synchronization transaction replaces provisional coarse flux with uniquely covered fine space-time packets, advances physical surface patches with their adjacent owner, records constraint impulses, and synchronizes independent gravity at the macro boundary. See [CHRONOS.md](CHRONOS.md) for evidence and the unclosed accuracy/performance gates. Per-level clocks are not independent per-cell or inter-chart schedulers.
