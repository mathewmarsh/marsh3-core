# Marsh³ C0.3-P1 — packed temporal scheduler (proposed)

**Status:** local research optimization; no gameplay development, merge, release, remote optimization branch, or default-backend switch. The published C0.3 base is commit `e24970f199c780ac0159371c9a07b915d4e8f41f110c8e4757145665a39e0acd` on `research/c0.3-chronos`. Candidate working branch: `research/c0.3-chronos-perf`. The research package version remains 0.3.0 pending disposition.

## Problem and measured hotspot

C0.3 established deterministic, conservative dyadic time integration, exact space-time coverage, reflux and atomic rollback. It was slower than the packed synchronous backend in its original measurements. This optimization leaves the finite-volume equations, coarse frozen temporal interpolation, subcycling ratios, face ownership, CFL bounds, surface stage ordering, wall reaction accounting and transaction boundary unchanged.

Use the published source as a **numerical oracle**, not merely conservation as a correctness proxy. See [CHRONOS.md](CHRONOS.md) for the original implementation contract.

Node v24.24.0 / Linux x64 / Intel Xeon Platinum 8573C, 400-cell workload, five warmup windows + 80 profiled windows, one millisecond default V8 sampling interval. Aggregated sampled **self** time (all recursive instances grouped) includes initial setup and warmup. Profile timings differ from unprofiled comparative benchmarks. The profile is not a complete allocation trace.

| Sampled function/category | Published (ms) | Optimized (ms) |
|---|---:|---:|
| finiteVector | 1,655.6 | 2.9 |
| advance (recursive scheduler) | 822.9 | 345.2 |
| FluxRegister.add / PackedFluxRegisters.addQuadrant | 257.9 | 38.7 |
| Garbage collector | 254.1 | 40.0 |
| All samples | 3,647.6 | 581.0 |

`finiteVector` accounted for 45.39% of published profile samples versus 0.49% after optimization. Validation was not removed: specialized packet validation now checks every component and prospective sum without constructing temporary vectors. The public `FluxRegister` remains intentionally unchanged as an independent reference. Its API and tests are retained.

### Changes

- **Packed registers:** per-level typed arrays store coarse/fine five-component packets, exact masks, consumed bit and integrated wave-rate totals. Each group/quarter/time-slot is identified by the compiled dyadic topology. All components and prospective sums are checked before modifying total packets or coverage. Complete independent masks and single consumption are mandatory; the packet is borrowed scratch, never a second conserved owner.
- **Compiled dispatch:** create typed face tables once per topology (left/right global indices, level-local slots, axes, physical areas, mode, group index, quadrant and orientation). The original face and register traversal order is retained. Each register has an index local to its coarse level; child events reference their parent's separate storage.
- **Reusable per-level storage:** staged deltas, next states and CFL values persist as derived scratch, reset on each event. Primitive validity is cleared at the macro barrier and invalidated whenever its owner advances. Frozen neighbor primitives therefore need not be repeatedly evaluated.
- **Fused same-level loop:** compute each Rusanov packet and perform both signed updates directly; mixed-level packets still go through exact mask/packet accounting.
- **Transaction safety:** retain original block/body/surface snapshots and staged external ledger. Derived caches are reset before reuse even after a failed interval. Explicitly reject reentrant attempts on the same plan. This is not thread-safe execution or arbitrary external callback isolation.

Typed plan/storage adds resident derived metadata compared with the original object scheduler and can increase retained heap even while decreasing hot-path allocation. No complete heap/peak-memory profile was measured. No claim about total memory or device-specific speed.

## Validation results

`npm test`: all original 97 checks remain unchanged and pass. Four new independent packed register tests cover packet and correction parity with public `FluxRegister`, duplicate/missing coordinates, invalid IDs/timing/nonfinite values, accumulated overflow, interval reset and reentrant rollback. **101/101 self-contained checks passed.**

Six separate differential replay scenarios (16 macro windows each) compared actual cell vectors, surface snapshots, body states, ledger, clocks and report via strict equality to the published checkout. All six passed, 96 total macro windows. Included four refinement orientations, B=2 and B=4, uniform and mixed/deep grids, six physical surfaces, independent gravity owner, adaptation and a named energy injection at a synchronized barrier. These exact results are specific to the same initial inputs and runtime, not guaranteed cross-platform bit identity.

Raw output: `results/chronos-perf-verification.txt`, `results/chronos-perf-differential.txt`. Original C0.3 evidence remains present and unmodified.

## Comparative performance

Published Chronos, candidate Chronos, and synchronous BlockMesh each start with identical physical state and matched elapsed physical time. Fixed initial macro CFL .2, no renderer or nonempty bodies. Each normal case: 5 repeats, 10 warmup and 20 measured macro windows per solver, alternated timing order, same process. Supplemental 3,200-cell case: 3 repeats, 4 warmup and 6 timed windows. Surface case uses all six exterior surfaces. Median windows below; speedups are **medians of paired per-repeat timing ratios**, not necessarily the quotient of median timings.

| Resident cells | Fine intervals | Surfaces | Published ms | Optimized ms | Sync ms | Speedup vs published | Speedup vs sync |
|---:|---:|:---:|---:|---:|---:|---:|---:|
| 512 | 1 | No | .705 | .307 | .137 | 2.70× | .45× |
| 176 | 4 | No | 1.950 | .177 | .191 | 9.26× | .81× |
| 288 | 16 | No | 7.592 | .748 | .817 | 9.94× | 1.09× |
| 400 | 64 | No | 34.200 | 2.667 | 4.954 | 12.36× | 1.86× |
| 176 | 4 | Yes | 6.921 | 5.598 | 11.159 | 1.27× | 1.95× |
| 3,200 | 64 | No | 147.960 | 22.639 | 40.395 | 6.61× | 1.78× |

The 400-cell case retained 7,624 cell updates, 31,236 face evaluations and exact original results. The 3,200-cell case retained 60,992 local cell updates vs 204,800 synchronous updates. All measured comparisons had zero maximum candidate/published cell component difference. All per-run normalized audit residuals were below 1e-12 under scales [100 kg, 1000 kg m/s (each axis), 100,000 J]. See the raw per-repeat JSONL; lightweight timings can be noisy, particularly the uniform and 176-cell cases. The supplemental case has only three repeats and greater timing spread. Surface chemistry remains a workload cost.

The optimized solver is faster than synchronous in the deep sparse tests, not universally so. Uniform meshes should continue using the synchronous solver. Retain explicit user choice of integrator; further target-device, memory/GC, stiff chemistry and multi-scale accuracy testing is necessary before choosing an automatic policy or production default. This result does not close the manufactured-source, higher-order reconstruction, inter-chart gravity or gameplay gates.

## Reproduction

From the candidate checkout, create a separate detached reference checkout from the published commit (do not merge):

```sh
git worktree add --detach ../chronos-baseline e24970f199c780ac0159371c9a07b915d4e8f41f110c8e4757145665a39e0acd
npm test
npm run test:chronos:differential -- ../chronos-baseline
npm run bench:chronos:perf -- ../chronos-baseline
npm run bench:chronos:perf -- ../chronos-baseline --large
mkdir -p profiles
node --cpu-prof --cpu-prof-dir=profiles --cpu-prof-name=published.cpuprofile tests/profile-chronos.mjs ../chronos-baseline 80
node --cpu-prof --cpu-prof-dir=profiles --cpu-prof-name=optimized.cpuprofile tests/profile-chronos.mjs . 80
node tests/summarize-chronos-profile.mjs published profiles/published.cpuprofile optimized profiles/optimized.cpuprofile
```

For a downloaded archive without a Git checkout, clone the original branch separately, checkout the exact commit, and use its path instead. The profile script accepts an absolute or relative checkout path. Do not run other benchmarks concurrently.

Raw benchmarks: `results/chronos-perf-benchmark.jsonl`, `results/chronos-perf-benchmark-large.jsonl`. Sampled CPU profile summary: `results/chronos-perf-profile.jsonl`; separate profile workload outputs in `results/chronos-perf-profile-workload.jsonl`. Raw V8 profiles can be regenerated with the commands above.

**Disposition:** proposed packed Chronos research candidate; preserve published branch and gameplay freeze. Review before pushing to a separate research branch. Do not merge or publish to production.
