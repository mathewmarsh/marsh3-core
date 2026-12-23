# C0.8 — Praxis

**Research integration release**, not a production merge or new material model. The complete C0.7 interface, physics kernel, models, experiments, studies, Agora implementation and 196 inherited regression checks are unchanged.

## Play
Owner-private Site: https://mash-synthesis.marshes-5100.chatgpt.site
Site version 1; published source commit `ff5f8229207a0bb17b35c472d2771648cf9af300`; native deployment succeeded `appgdep_6b2c461b6c0881918febf9b231f5c541`. The existing River Valley game was not changed. TLS verification remains enabled; Git used the environment's supplied certificate trust bundle.

Build locally with Node 20+: `node tools/build-praxis.mjs praxis-dist`, serve the directory on localhost or HTTPS, and open the root. `npm test` runs 212 checks. `npm run bench:praxis` measures the geometry cache and macro duration in the same host. No dependencies/CDN; static deployment. No account changes or public access.

## Architecture
- Worker owns the original C0.7 lab and serializes physical commands. One worker batch outstanding; no catch-up queue or speculative solver state. Native worker is preferred; compatibility transport is selected only before authoring if startup fails, and never automatically replaces a live failed worker. Render snapshots contain actual intensive fields (3 Float64 values per leaf) and topology only when the mesh changes; transferred buffers are separate from solver state.
- Camera/depth/viewport/topology-keyed geometry cache and 256-step color lookup. Canvas draws only when invalidated; a paused scene runs no continuous rendering loop. Solver batches check a 12 ms worker-side budget between macros; a single macro can exceed that budget. UI rendering and physics are distinct. Battery render mode limits device pixel ratio to 1 without altering state. Diagnostics show observed macro and draw durations, not FPS claims.
- Pointer capture, canvas-scoped touch prevention, legacy Touch Events fallback, explicit 44px zoom/pan controls, portrait/landscape safe-area layout, orientation/background pause and cancellation. A second finger cancels pending edit; release commits once. Pausing prevents future batches; an in-flight batch may finish atomically. Real WebKit hardware testing is outstanding.
- Journals retain C0.7-Synthesis release identity because solver, command semantics and state hash remain unchanged. Save/load and undo preserve state and verify the original receipt. No new scientific claims.

## Validation
- 196/196 inherited and 16/16 new checks (212/212), plus the 6 C0.3 differential replays over 96 macro windows. Worker thread, compatibility transport, state digest, geometry and field parity, typed-buffer detachment, input cancellation and touch fallback checks.
- Browser interactive test in desktop Chromium: worker mode; 24 J brush stroke; 71→78 leaves; running, pausing and orbit; save/load restored the exact digest at 149 steps. Reviewed 430×830 and 850×393 CSS viewports. Not an actual iPhone or Safari test.
- Host microbenchmark: 2,000 stationary-camera geometry requests at 71 and 498 cells, 46.187→0.302 ms and 141.406→0.090 ms total geometry computation/lookup respectively (one cache build, same face count). This is a narrow geometry-cache microbenchmark, NOT total frame or application speedup. Median macro durations 2.42 and 10.419 ms; p95 5.95 and 15.215 ms on this host. Worker separation changes responsiveness, not the numerical scheme. Device measurements vary; open Performance panel on iPhone.
- Retains 512 resident cells, 800 macro steps, 240 journal transactions and bounded 4 m gas chamber. No new water/solid/multiscale laws; production gameplay freeze maintained.
