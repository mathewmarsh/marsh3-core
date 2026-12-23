# Marsh³ C0.5 — Empirica

**Disposition:** research candidate on `research/c0.5-empirica`. Parent:
C0.4 Nomos `fa515359005f3d7cf202b18e58d9ebf1834befc992d0abf04dd972f6472c6341`.
The gameplay freeze and all 124 inherited Nomos/core regressions remain in
force. No new physics scope, game feature, backend switch, or merge.

## Purpose

Conservation is a necessary property of physical models, not sufficient
evidence of their accuracy. Empirica separates a model's executable law
from the claims used to evaluate it. Candidate authors cannot supply
their own pass criteria to a shared comparison. The evaluation protocol
is data-only and pinned independently of candidate packages.

The first demonstration is a synthetic analytic verification experiment.
There is no empirical claim or independently authenticated laboratory
dataset. Algorithmic independence is achieved by solving the reference
ODE in a separate generator that imports no simulation code; the same
research effort authored the generator and the models.

## 1. Evidence protocol

The study consists of four input layers:

1. **Protocol:** a question, candidate hypotheses and profile digests,
   shared cases specifying identical apparatus, time intervals and
   observables, primary/diagnostic roles, absolute numerical allowances,
   maximum acceptable reference uncertainties, and optional timestep
   sensitivity checks. It contains no reference values.
2. **Evidence:** declared sources with authorship, license, citation,
   method, independence, limitations and an embedded structured artifact.
   Each referenced observation has a source record, SI unit, value,
   uncertainty and uncertainty basis. The artifact contains the exact
   normalized observations and a condition digest. It does not authenticate
   third-party authors, guarantee that a transcription is true, establish
   rights, or automatically derive facts from an arbitrary primary source.
3. **Candidate packages:** Nomos manifests and locks loaded through the
   existing dimension-checked law contract. Each candidate has one unique
   profile hash. A null profile is a valid competing hypothesis.
4. **Study lock:** SHA-256 of canonical protocol/evidence, pinned profile
   digests, API versions, Nomos base and engine source fingerprint. The
   trusted CLI fingerprints the local `src/*.mjs` and its own JS source
   using sorted path/content digests. Reordered JSON object keys and
   whitespace do not alter semantic identity. The public pure API accepts
   a caller-supplied source digest; it cannot attest its own runtime.

The content lock is designed to be committed before predictions are run.
It makes later changes detectable against the original lock. This is a
preregistration **mechanism**, not a notarized time or immutable global
registry: authors could create a new lock after seeing results. The demo
has a locked protocol and recorded results, not a cryptographically
authenticated prospective registration. Revisions must be labeled new
studies; do not quietly replace earlier evidence.

### Matching conditions

Reference artifact media type:
`application/vnd.marsh3.reference+json`. The artifact text is exactly a
JSON object with `derivation` and `records`. Every record has
`id, value, uncertainty, unit, conditionSha256`. Empirica validates the
artifact's raw UTF-8 SHA-256; the observation must equal the record value,
uncertainty and unit exactly. The condition digest is canonical SHA-256 of:
```js
{ mode, mesh, elapsed: dt * steps, metric, key, component, unit }
```
It binds the record to apparatus, initial state, physical duration and
observable rather than only a label. Timestep is separately pinned by the
protocol: it is deliberately not a reference condition, permitting two
numerical resolutions of the same physical target. Choose consistent
representable physical durations. Exact mesh representation is part of
the condition; C0.5 does not translate measurements between different
geometric apparatus or arbitrary coordinate systems.

The source's recorded uncertainty is a nonnegative absolute interval
half-width in the observation's SI unit, not a Gaussian standard
deviation. Empirical datasets require independent acquisition, documented
instrument calibration/uncertainty and justified processing; no such
evidence is included here.

## 2. Evaluation and falsifiability

For a prediction x, reference y, fixed numerical allowance a and declared
reference uncertainty u:
- If u > maximum acceptable uncertainty, mark the observation inconclusive.
- Otherwise test |x − y| <= a + u.
- Outside the interval is a predeclared discrepancy; inside only establishes
  compatibility with this reference and allowance.

This simple deterministic interval rule is not a p-value, likelihood,
Bayesian model comparison, uncertainty propagation, or statistical test
of independently sampled data. It conservatively adds two absolute
allowances. No averaging errors across different units or winner via votes.
The scientific meaning of the threshold remains the study author's
responsibility. A poor protocol can still pass a poor model.

A timestep check compares the same target at equal physical elapsed time
with the same apparatus and different dt. If the predeclared difference
bound fails, the candidate is numerically unresolved. Passing a two-step
check is **not proof of convergence**. Spatial convergence, mixed-domain
measurement and higher-order methods remain separate gates.

Candidate disposition in precedence order:
- `execution_failed`: a contract, arithmetic, solver or observation
  execution failed; do not misclassify failure as physical falsification.
- `numerically_unresolved`: timestep sensitivity outside its declared bound.
- `rejected_by_study`: resolved execution and at least one decisive primary
  observation outside its interval.
- `inconclusive`: no decisive primary failure but insufficient reference
  precision for at least one primary observation.
- `compatible_with_study`: all primary observations within their intervals.

Diagnostics remain visible but cannot alter the hypothesis's predeclared
primary classification. Put required gates in the primary set; conservation
continues to be enforced by Nomos itself. All candidates execute all
cases; failed cases are retained and comparison does not silently drop
them. A study discriminates if at least one candidate is compatible and
one is rejected by the study; it does not select a universal winner.

## 3. Reproducible output

Reports include the complete lock and digest, per-source provenance and
record digest, raw reference observations, per-candidate predictions,
residuals, limits, decisions, numerical checks, fixture/state/replay
digests, the transport and external ledger residuals, and runtime identity.
A scientific result hash excludes runtime metadata; a separate report
hash covers that hash, all results and runtime. Replay checks both
internal digests and independently re-executes the locked study.
A same-runtime exact match is expected. Across runtimes the separate
scientific-result hash can match if the numerical data match exactly;
no guarantee of identical floating point across versions/platforms.
This is reproducible computation, not authentication or peer review.

No external dependencies, arbitrary community JS execution, networking
or random state. The trusted CLI only reads bounded, repository-contained
files (real paths checked, including symlinks); the core accepts JSON text.
Bounds: 2–8 candidates, 1–8 cases, 1–128 probes, up to 32/case, 16
timestep checks, 16 source artifacts and a conservative aggregate
cell-step × law budget of two million. Nomos retains its real per-case
bounds. These are resource guardrails rather than production profiling
or wall-clock guarantees.

## 4. Demonstration: two-compartment diffusion

On an insulated 2 m cubic root split into eight 1 m³ cells, transverse
symmetry turns the three-dimensional calculation into identical pairs
of equal compartments. For the manufactured internal-energy-density law,
reference diffusivity D = 0.02 m²/s, normal cell spacing 1 m,
initial hot energy 50 J and cold energy 25 J:

```
dH/dt = -D(H-C)/h²
dC/dt = +D(H-C)/h²
H(t) = 37.5 + 12.5 exp(-0.04 t) J
```

This is the exact continuous-time solution of the specified fixed
semi-discrete idealized problem, **not** a continuum PDE solution or
measurement of a real material. It verifies numerical behavior of the
specified closure and differentiates a deliberately wrong coefficient
and a null model.

Primary targets: H(0.5) = 49.75248341633444 J;
H(1) = 49.50986798940404 J. Fixed numerical allowance ±0.002 J.
Coarse dt=0.05 s and fine dt=0.025 s compare H(1); difference limit
0.002 J. Energy-balance diagnostics use ±1e-10 J.

| Candidate | H(1), fine dt (J) | Absolute error (J) | Timestep difference (J) | Decision |
|---|---:|---:|---:|---|
| D = 0.02 m²/s | 49.5096276342 | 0.0002403552 | 0.0002406714 | Compatible |
| D = 0.04 m²/s | 49.0380300178 | 0.4718379716 | 0.0009267103 | Rejected in this study |
| No transport | 50.0000000000 | 0.4901320106 | 0 | Rejected in this study |

Across all nine candidate-case executions the maximum absolute energy
transport-stage residual and whole-inventory energy residual were both
5.684341886080802e-14 J; all mass and momentum residuals were zero.
These are measured floating-point results, not proof of general conservation
or scientific accuracy from small fixtures. All candidates passed the energy-balance diagnostics
and predeclared timestep check. Conservation alone did not distinguish
the hypotheses.

## 5. Running and contributing

From the repository (Node 20+ with Web Crypto):
```sh
npm test
npm run test:empirica

# Regenerate the independent reference (stdout, non-mutating)
node studies/diffusion/generate-reference.mjs

# Verify the existing registered input lock by running the study
node tools/empirica.mjs run studies/diffusion

# Replay the archived report under its original runtime
node tools/empirica.mjs verify studies/diffusion results/empirica-diffusion.json

# For a genuinely new study: emit its lock BEFORE evaluation
node tools/empirica.mjs lock studies/my-study
```
Lock/run print JSON. Verify returns 0 for an exact receipt replay, 1 for
a differing receipt (including runtime metadata), 2 for invalid or
unavailable inputs. A study run returns 0 for execution of the
comparison, not for support for all candidates. Inspect candidate
statuses. To compare across runtime versions, inspect
`scientificResultMatched` separately, then numerical evidence if hashes
differ. The reference generator's `--write` flag is an explicit rewrite:
do not use it to mutate an existing registered study.

Contributors submit a new study directory with protocol, separately
sourced evidence and raw artifact linkage, candidate file map, study lock,
and results. Choose falsifiers and tolerances before evaluation, disclose
competing models and negative results, and ask an independent reviewer to
replay. Empirica does not establish the contributor/community governance
service; C0.6 Agora can build review, supersession, signed attestations,
conflict-of-interest and versioned evidence registries.

## 6. Open gates

No physical field or numerical solver was added. Empirica evaluates
existing bounded Nomos experiments; real fluid dynamics, solid
mechanics, multi-chart coupling and additional conserved quantities
remain open. No real observational data, automated empirical ingestion,
blind holdout custody, trusted registration timestamp, design of
statistical tests, instrument simulation, spatial convergence framework,
cross-platform numeric equivalence, public voting, or distributed
research service. In particular, the manufactured case checks predicted
specific behavior, not whether a law is a true description of nature.
