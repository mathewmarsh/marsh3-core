# Marsh³ C0.6 — Agora

**Disposition:** research candidate on `research/c0.6-agora`. Parent
Empirica `7eeac362ee7c5c07dcbe97ea90adc8eb20fe516919f65fd65af4aaa532d5e149`.
All 146 inherited regressions and gameplay freeze are retained. No game,
solver, default backend, public site, or main-branch merge.

Agora is a portable, decentralized-by-exchange model library with local
trust policies. It does not require a central server or a blockchain.
It implements signed claims, deterministic evidence replay and policy
evaluation, not a mechanism for voting on natural laws.

## Quick start

With Node 20+ and Web Crypto Ed25519 support (Node 24 tested):
```sh
npm test
npm run agora -- demo
npm run agora -- status examples/agora/demo.registry.json examples/agora/demo.policy.json
npm run agora -- status examples/agora/demo.registry.json examples/agora/demo.policy.json --json
npm run agora -- verify examples/agora/demo.registry.json examples/agora/demo.policy.json examples/agora/demo.decision.json
```
The saved demo receipt pins its original runtime; verify on another runtime
may differ. Status locally reruns its scientific evidence and can correctly
report a mismatch or unavailability. The one-command demo generates fresh
keys **in memory**, replays a fresh Empirica receipt, signs five fragments,
merges and evaluates them. These are simulated identities, not five
independent people. The archived example includes only public data; no
demo private keys are recoverable. Neither is a scientific endorsement.

### Browser workbench (optional, read-only)

From the repository root, run `python3 -m http.server 8000 --bind 127.0.0.1`
and open `http://localhost:8000/agora/viewer.html` in a browser supporting
ES modules and Web Crypto Ed25519 in a secure context (localhost).
Load the public demo or separate registry and policy files; it verifies
signatures and replays matching evidence locally, shows version histories,
blockers and evidence, downloads a decision receipt, and prepares an
**unsigned** review draft for CLI signing. The viewer doesn't request
private keys, upload files, or modify the game. Serve only a sanitized
checkout without private keys. This browser path has syntax and source-list
checks, not a live device/browser interaction test. It is not hosted.

## 1. Signed event contract

An event has API 1, domain `marsh3.agora.event.v1`, type, public author
card, payload, SHA-256 event ID and Ed25519 signature. The signed message
is the canonical JSON of the unsigned fields. ID is the SHA-256 of the
same canonical body; the public card includes algorithm, raw 32-byte
Ed25519 public key in canonical base64url, and SHA-256 key fingerprint.
Signature is the canonical base64url encoding of 64 bytes. Verification
checks domain, exact shape, key fingerprint, content hash and signature.
Hashing uses the existing parsed-JSON canonicalization; it is not a
standardized signature container, PKI certificate or timestamp service.

| Event | Signed immutable contents |
|---|---|
| release | Namespaced model ID, version, predecessor, title, pinned Nomos profile and complete law package |
| study | Exact release event ID, locked Empirica protocol/evidence/candidate packages, report |
| reproduction | Exact release and study event IDs, previous receipt, expected and actual scientific-result digests, actual report digest, source build, runtime, verdict and notes |
| review | Exact release and study event IDs, previous review, verdict, reason, source/method/scope/conflict checklist |

A release package is validated against the Nomos registry and profile
lock. A study must identify the exact release's profile among its
candidates. Its original report is hash-verified and locally re-executed
against the locked Empirica source. A reproduction command executes that
study, signing match, mismatch, or unavailable; a peer's imported signature
alone does not mathematically establish that peer actually ran the computation.
Agora's own evaluation reruns the study, reducing reliance on peer claims.
Every review approval explicitly affirms source inspection, method
inspection, scope inspection and absence of a disqualifying conflict.

### Library identity and versions

Namespace = author key fingerprint + model ID. Unrelated contributors
can fork a model under their own namespace without overwriting its history.
Within one namespace, one root and increasing numeric major.minor.patch
versions form a single predecessor chain. Releases are immutable.
A successor needs its own study and peer attestations even if it references
the same law bytes. Latest version and latest policy-accepted version
are reported separately; no automatic activation or migration. Ambiguous
lineages or missing predecessors are quarantined, not resolved by arrival
time. In this first contract a forked/equivocated namespace requires a
separate namespace or a changed local policy process; no cryptographic
key-rotation or lineage-reconciliation protocol yet.

### Exchange and conflict handling

A registry bundle is JSON `{api:1,events:[...]}`. Merge validates every
signature, unions by event ID, rejects tampered/invalid input and
sorts by ID. For valid sets within bounds, union is commutative,
associative and idempotent. Incomplete fragments may circulate before
their ancestors; they cannot satisfy governance. Review/reproduction
changes are signed successor events by the same key, on the same
release/study. Missing previous event, multiple roots, branching or
disconnected history excludes a chain; no last-writer-wins.

There are no deletions in the event merge protocol. A participant can
omit events from a partial export; the local system cannot prove global
history completeness, guarantee delivery, or prevent someone maintaining
two conflicting registries. Exchange and compare registry hashes,
preserve replicas, surface unresolved conflicts. Offline merge is not
Byzantine consensus.

## 2. Governance and independence

A **local** JSON policy names trusted key fingerprints and roles
(evidence, review, reproduce), requires 1–8 reviews and 1–8 reproductions,
and permits selected source kinds (analytic/manufactured/empirical/
simulation). The policy itself is hashed and included in every receipt.
Choose trust and thresholds yourself; the example allows research
references, requires two reviews and one reproduction. Changing or
revoking trust creates a different policy digest, does not erase earlier
events and does not globally revoke a key.

For each release and claimed study:

1. Check resolvable, valid version lineage.
2. Require a trusted evidence-curator key distinct from model author.
3. Recalculate the exact embedded Empirica study with its pinned
   implementation and verify the scientific result matches.
4. Require that every source kind is permitted; synthetic evidence is
   ineligible under an empirical-only policy.
5. Require the candidate to be compatible with the study. Verified
   contradictory evidence from a trusted distinct curator blocks a
   release under that policy. Unverified or untrusted evidence is visible,
   not sufficient to qualify or veto.
6. Peer reviewer and reproducer keys must have their respective roles
   and differ from both model author and curator. Positive quorum
   must admit disjoint reviewer/reproducer key assignments. A key
   cannot fill two seats solely by signing both types. An unresolved
   trusted negative review, conflicting/incomplete attestation chain
   or mismatching reproduction blocks qualification until resolved.
   A receipt of unavailable build cannot count positively.
7. A qualified study can yield `accepted_under_policy` unless another
   eligible study supplies a blocking contradiction or peer conflict.
   Pending, unverified, excluded, conflicting or failed claims remain
   present in the decision. No voting or averaged popularity.

This is a deliberately conservative research acceptance rule. It does not
prove independent people: one person can generate many keys, trust labels
are local assertions, compromised or dishonest keys can sign lies, and
a curator may provide incorrect reference data. Identity verification,
conflict-of-interest review, independent organizations and the quality
of empirical evidence must be established outside C0.6. An accepted
synthetic model is not a certified law of nature; acceptance is strictly
scoped to the named policy, exact version and verified study. A veto
applies only under that policy, not to all worlds.

A decision receipt includes the complete policy, registry digest,
Empirica source digest, Agora implementation digest (trusted CLI
fingerprints actual `agora/index.mjs` and `tools/agora.mjs`), runtime,
version/study dispositions, quorum and blockers. The pure API accepts
caller-supplied implementation hashes and cannot attest its own runtime.
The receipt has a canonical hash and can be re-evaluated with the CLI
`verify`. It is not itself an official signature or global consensus.

## 3. Contributor workflow

All operations except key generation print new JSON to stdout. Never
redirect output onto the input file (your shell may truncate it first).
Create immutable numbered snapshots and merge independent event replicas.

```sh
# Outside the repository, keep private keys in exclusive local directories.
node tools/agora.mjs keygen "$HOME/agora-author"
node tools/agora.mjs init > registry-0.json
node tools/agora.mjs publish registry-0.json "$HOME/agora-author/private.json" examples/agora/release.example.json > registry-1.json
node tools/agora.mjs list registry-1.json

# A curator, on their own local checkout and independent key:
node tools/empirica.mjs run studies/diffusion > local-study-report.json
node tools/agora.mjs study registry-1.json "$HOME/agora-curator/private.json" RELEASE_ID studies/diffusion local-study-report.json > curator-registry.json

# A reproducer verifies evidence and signs a derived receipt:
node tools/agora.mjs reproduce curator-registry.json "$HOME/agora-reproducer/private.json" STUDY_ID > reproducer-registry.json

# Each reviewer inspects evidence, edits the example/draft to actual IDs
# and checked statements, then signs under their own private key.
node tools/agora.mjs review curator-registry.json "$HOME/agora-reviewer1/private.json" my-review.json > reviewer1-registry.json
node tools/agora.mjs review curator-registry.json "$HOME/agora-reviewer2/private.json" other-review.json > reviewer2-registry.json

# Exchange only public cards and signed registries.
node tools/agora.mjs merge registry-1.json curator-registry.json reproducer-registry.json reviewer1-registry.json reviewer2-registry.json > combined.json
node tools/agora.mjs policy curator-public.json reviewer1-public.json reviewer2-public.json reproducer-public.json > policy.json
node tools/agora.mjs status combined.json policy.json
node tools/agora.mjs status combined.json policy.json --json > decision.json
node tools/agora.mjs verify combined.json policy.json decision.json
```
`RELEASE_ID` and `STUDY_ID` are exact hashes printed by `list`, not display
names. Model and Empirica inputs referenced by path are contained within
the repository root (real path guard, symlinks cannot escape). Registry and
private key files may be outside the checkout. The CLI never prints
private key bytes; keygen writes `private.json` exclusively with POSIX
mode 0600, its directory mode 0700, and a separate public card.
Platform permission behavior varies; use OS-protected storage, never
commit private keys or serve them from an HTTP root. No encrypted
keystore, hardware keys, recovery, rotation, or global revocation
service implemented. Versioned review draft and release examples are
under `examples/agora/`.

## 4. Architecture and limits

- `agora/index.mjs`: pure module; portable JSON, Web Crypto, bounded
  signature/event validation, study replay, policy evaluation.
- `tools/agora.mjs`: offline CLI; local source fingerprints/key generation.
- `agora/viewer.html`, `agora/viewer.mjs`: optional browser inspector
  and unsigned draft preparation.
- `tests/agora.mjs`: cryptographic, history, policy and integration
  regressions; no persistent private fixtures.
- `examples/agora/`: signed public synthetic demonstration and templates.

The separate `agora/` directory is intentional: Empirica fingerprints
`src/*.mjs` and its CLI; changing them would invalidate historical
study locks. All existing source and regression test bytes are retained.
No new solver or game code. Bounded workloads: 256 events, 16 Mi
characters per merged registry, 2 Mi characters per event, 64 model
releases, 12 studies per evaluation and Empirica's existing per-study
budgets. Each eligible study is rerun once during evaluation; no
unbounded multiprocessing, networking, background consensus or on-chain
processing. Target-device performance and live browser QA remain open.

### Release gate and future work

C0.6 establishes an offline trust and exchange protocol. Missing:
durable distributed discovery/replication, identity and conflict-of-interest
attestation, proof of preregistration timestamp, independent human
review, real empirical evidence, global registry governance, secure
key management, signed policies/delegation, explicit conflict resolution,
reviewer appeal, artifact storage beyond bounded JSON, and conformance
across platforms. Do not confuse the demo with these. A subsequent
integration milestone should explicitly authorize controlled gameplay
experiments with pinned accepted profiles, not silently lift the freeze.
