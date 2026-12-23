# Marsh³ C0.4 — Nomos: conservative physical-law authoring

**Disposition:** research candidate, gameplay freeze unchanged. Branch
`research/c0.4-nomos`. Published base C0.3
`e24970f199c780ac0159371c9a07b915d4e8f41f110c8e4757145665a39e0acd`;
includes the previously unmerged C0.3-P1 packed scheduler candidate and its
four additional checks so no existing tests or optimization work are lost.
No main-branch merge, default-backend switch, public gameplay release, or
claim of scientific certification.

## 1. Constitutional boundary

The engine owns topology, clocks, units, authoritative state, geometric
interfaces, integration, physical admissibility, external ledgers and
transactions. Contributors author constitutive or transport models. A
community model must not own a duplicate physical inventory or write directly
to a cell, its neighbors, a body, a clock or a flux register.

C0.4 implements the first extension scope, `internal-mesh-face`: an
oriented flux density for the five existing SI extensive quantities. This
scope is deliberately narrow. A law cannot inject mass or energy, access
the network, execute arbitrary code, change topology, create a new conserved
field, or bypass the kernel's ledger. Other domains need their own typed
contracts and ownership model; don't add ad hoc hooks to make them work.

| Owner quantity | Extensive SI | Face flux density |
|---|---|---|
| Mass | kg | kg/(m²·s) |
| Linear momentum x/y/z | kg·m/s | kg/(m·s²) |
| Total energy | J | J/(m²·s) |

For each actual oriented internal face patch between two resident cells:
`P = F(left,right,geometry,parameters) × A × Δt`.
The kernel subtracts the exact signed packet P from the left owner and
adds it to the right. Fluxes have orientation from the negative to positive
coordinate direction, including when the coarse owner is on the right.
No packet is added to the external ledger. The existing stationary-wall
reaction accounting in Chronos remains unchanged.

### Mixed scales and time

A coarse face is physically covered by its fine subfaces. The engine
evaluates each subface using its area and the normal component of
center-to-center separation. The coarse cell does not own extra physics
at the parent level. Refinement/restriction and Chronos reflux remain
those of C0.2/C0.3. Nomos consumes the same checked 2:1 face topology,
so its packets are pairwise conservative across multiple resolution levels.

`ConservationWorld.stepNomos(dt, profile)` runs the existing Chronos
macro interval, then a single conservative extension stage evaluated on
the synchronized state. All laws see the same pre-extension state and are
summed before validation/commit. This first-order Lie-style operator split
is **not** subcycling the new law individually; it does not evaluate the
law during coarse provisional or fine local intervals, and its stability
limit can reduce the macro dt. Existing Chronos unmodified calls retain
their behavior and optimized hot path. A future API needs exact space-time
coverage and reflux for the extension law itself.

The whole combined step is transactional: mesh state, mesh ticks/time,
body position/momentum/time, interface patches/time, external ledger and
previous Chronos/Nomos reports roll back if any law fails. Derived scheduler
scratch is reinitialized as before. Only synchronized entry is supported;
no concurrency guarantee is made.

### Numeric invariants

Every arithmetic result and integrated packet must be finite. The staged
owner update must preserve positive gas mass and internal energy (as required
by Chronos). Compensated per-cell delta and global inventory sums are used.
The transport-stage audit compares all five extensive totals before/after,
using a bound of 128×machine epsilon times the larger of gross component
stores or absolute packet throughput; zero-scale components require no
residual. Audit does not force conservation via renormalization or silently
clip negative states. Failures reject the interval; the caller may retry
with a smaller interval or a corrected model.

An author's `maxDt` expression is evaluated on every internal face and
must yield a positive finite number in seconds. The interval must not
exceed the minimum applicable bound. This is a declared necessary bound,
not an independently proven stability criterion. Positivity is not a
proof of monotonicity, convergence, entropy behavior, or empirical accuracy.

## 2. Law API 1

A law is bounded JSON text (not JS or a callable); strict field validation
precedes compilation into a closed expression interpreter.

Required top-level keys:
- `api: 1`
- `id` lowercase stable identifier, `version` three numeric components,
  `title`, `scope: "internal-mesh-face"`
- `provenance`: `authors` (attribution strings), `license`,
  `modelStatus` (illustrative, hypothesis, or candidate), `assumptions`,
  `references`. These are author assertions, not verified identities,
  license approval, or claims of evidence quality.
- `parameters`: map from stable parameter key to
  `{"value": number, "unit": "SI unit"}`
- `flux`: exactly `mass, px, py, pz, energy`, one expression each.
- `maxDt`: expression in seconds; cannot read `dt` (avoids tautological
  timestep bounds).

Expressions are arrays:
```json
["const", 0.02, "m^2/s"]
["param", "diffusivity"]
["var", "left.internalEnergyDensity"]
["sub", ["var", "left.density"], ["var", "right.density"]]
```
Binary operations: add, sub, mul, div, min, max. Unary operations: neg,
abs. No arbitrary functions, loops, assignment, eval, property traversal,
randomness, callbacks, filesystem or network access. Add/sub/min/max
require equal dimensions; mul/div add/subtract the M,L,T exponents.
Final expressions must have the expected flux/seconds dimension. The
restricted literal SI unit vocabulary is in `src/nomos.mjs`; examples:
`1`, `kg`, `m`, `s`, `m^2`, `m^3`, `m/s`, `m^2/s`,
`kg/m^3`, `kg/(m^2*s)`, `kg/(m*s^2)`, `kg/(m^2*s^2)`,
`J`, `J/m^3`, `J/kg`, `J/(m^2*s)`, `kg*m/s`, `Pa`.

Read-only scalar inputs (all SI):
- Geometry: `distance` (m, normal center spacing), `area` (m²),
  `axis` (0,1,2), `dt` (s, flux expressions only).
- `left.` and `right.`: `density`, `internalEnergyDensity`,
  `totalEnergyDensity`, `momentumDensityX/Y/Z`, `velocityX/Y/Z`,
  `specificInternalEnergy`, `pressure` (existing ideal-gas EOS),
  `volume`, `width`, `level`.
- Limits: 16 laws/profile, 32 parameters/law, 128 nodes/expression,
  depth 16, 128 Ki characters/manifest, 2 million face-law evaluations
  and 80 million statically counted expression-node visits per stage.
  Bounds are computational guardrails, not a hard real-time guarantee.

See `models/energy-diffusion.json` for a complete worked example.
It is a manufactured internal-energy-density diffusion model,
not Fourier heat conduction nor an empirical material model. The
momentum example is also illustrative, not a validated viscosity law.
The law's grid scaling is explicit: the sample rate is proportional to
the difference of an intensive field divided by normal distance; the
kernel multiplies by physical face area and elapsed time exactly once.

## 3. Profiles, identity and experiment reproduction

```js
const profile = await loadNomosProfile([lawJSONText], expectedLockJSONText);
const report = world.stepNomos(dt, profile);
```

Manifests are frozen after validation. Canonical JSON sorts object keys
and preserves array order using ECMAScript finite-number formatting;
whitespace/order changes do not change content identity. SHA-256 uses
Web Crypto. A profile lock records API, engine version and each law's
id/version/content digest in deterministic ID order; the profile also
has its own digest. A mismatched lock or duplicate law ID fails closed.
A same-name edited parameter, code expression, attribution or assumption
changes the digest. JSON duplicate keys follow ECMAScript parse semantics,
so canonical hashes refer to the parsed manifest rather than raw text.
This is not a signature, trust chain, RFC canonicalization guarantee,
or proof of cross-runtime bit-identical arithmetic. Browser support
requires ES modules and Web Crypto in a secure context.

For isolated numerical experiments, `applyNomosTransport(mesh, dt, profile)`
applies the instantaneous operator without advancing clocks. Do not call
this as an autonomous world integrator. The fixture runner explicitly
owns clock advancement in `transport-only` mode; `chronos+laws` mode
uses the full world transaction.

A fixture pins a profile digest and supplies a bounded mesh recipe,
explicit initial gas primitives, deterministic dyadic refinements, region
overrides, exact timestep/count and numerical assertions. It includes
no code or random state. It returns fixture/profile/state/replay hashes,
initial/final inventories, per-component wall-ledger audit, mixed face
counts, transport residuals, throughput and assertion outcomes. The result
labels itself replay evidence, not scientific validation. Equal replay
hashes establish agreement on the serialized evidence under the same runtime;
they do not demonstrate agreement with nature.

Reproduce:
```sh
npm test
npm run test:nomos
node tools/lock-nomos.mjs models/energy-diffusion.json
node tools/replay-nomos.mjs experiments/mixed-gradient.json models/energy-profile.lock.json models/energy-diffusion.json
node tools/replay-nomos.mjs experiments/chronos-gradient.json models/energy-profile.lock.json models/energy-diffusion.json
node tools/replay-nomos.mjs experiments/momentum-gradient.json models/momentum-profile.lock.json models/momentum-diffusion.json
```
A failed authored numerical assertion returns exit 1; invalid contract,
profile or fixture returns exit 2. Exit 0 means only the authored assertions
passed. The engine version in lock files is the research API version;
for actual publication pin the Git commit/engine distribution and runtime.

## 4. Community model contribution and review

Submit a pull request on a separate branch containing:
1. An immutable model version, license and attributable provenance.
2. Stated phenomenon, domain, assumptions, units, applicability limits,
   sources/data with rights to use them, and known failure modes.
3. Pinned profile lock and at least one reproducible counterexample or
   benchmark fixture. Include a negative test and resolution/timestep
   sensitivity where applicable.
4. Actual replay outputs, tolerances stated before comparison, engine
   commit, runtime, and independent reviewer reproduction.
5. Proposed maturity and competing models/interpretations, not a request
   to overwrite all worlds.

Review strata: schema/dimensions → numeric safety → conservation → analytic
or manufactured benchmark → refinement convergence → experimental evidence
(where applicable) → peer review → immutable approved profile. The first
three are executable in C0.4. The remaining strata are a proposed review
process, not an implemented community service. Authors can propose multiple
hypotheses; no author's supplied manifest can mark itself scientifically
validated. Scientific authority comes from evidence, not votes. World
authors select and pin profiles; revisions never silently mutate old worlds.

## 5. Open gates

- C0.4 is a first face-law contract, not a complete universal physics API.
  Core conserved fields are still five extensive components; species,
  charge, angular momentum, stress, temperature/entropy, reaction and
  interface inventories need explicit owners and compatible state schemas.
- Only a bounded local inertial BlockMesh chart is modeled. Spatially
  adaptive within-chart coupling is demonstrated; no inter-chart,
  planet-to-molecule, arbitrary-coordinate or open-domain solver.
- Custom models are barrier-split; stiff systems and per-law subcycling,
  stability estimation, higher-order coupling and convergence evidence
  need dedicated gates. Approximate gravity energy drift remains explicit.
- Missing empirical validation, reproducible measured datasets,
  contributor authentication, rights review, independent review UI/service,
  signed releases, dependency resolution/conflict detection and distributed
  execution. No untrusted WASM/JS runtime or public model registry yet.
- Extension interpreter overhead and target-device budgets are unprofiled.
  Do not substitute this experimental path for the existing optimized
  core or infer production scalability from these bounded fixtures.
- C0.5 should build the independent experiment/evidence system before
  widening law scopes; keep the gameplay freeze.
