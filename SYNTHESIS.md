# C0.7 — Synthesis

A separate, touch-first research workbench for Marsh³. The gameplay freeze is lifted only for this experimental UI adapter; existing MASH worlds, saves, production gameplay and Core physics stay unchanged. This is not a production game merge.

## Reproduce
- Node 20+: `npm test` (176 inherited checks plus 20 integration/gesture checks).
- Build: `node tools/build-synthesis.mjs synthesis-dist`.
- Serve that directory with a local static HTTP server (localhost) or HTTPS host. No dependencies or external services. Open index.html through that server. Single-file MASH-Synthesis-C0.7.html includes Blob modules, CSS and the two pinned law inputs; secure-context Web Crypto and ES modules are required. Direct iOS Files/Quick Look execution is not guaranteed.
- Three initial ideal-gas fields in a reflecting 4 m cube; Euler-only or pinned illustrative energy-density diffusion plus Euler on Chronos. Canvas rendering shows actual finite-volume cell values, not a second simulation. The cube shows exterior boundary cells only. Slice edits the selected physical depth.
- The authored brush adds/removes volume-scaled internal energy, maintains positive internal energy for cooling, and records signed external energy in the accounting ledger. Region refine/coarsen delegates to the world and 2:1 mesh balance, never invents material.
- Pointer state machine: release commits a unique set of hit leaf keys; second contact cancels brush and begins pinch/pan; cancelled contacts, navigation and remaining fingers cannot author. Cube navigation has continuous yaw and bounded pitch. Fit, zoom buttons, wheel, depth control, and keyboard Space/F/1/2.
- Local save and exported JSON carry release, preset, pinned profiles, ordered bounded commands and final state SHA-256. Loading recomputes and checks this digest; failed verification leaves current lab unchanged. Undo removes the last journal transaction (consecutive steps are one transaction). Not an Agora signed peer attestation or an Empirica empirical study.
- Bounded by 512 resident cells, 800 committed steps, 240 transactions and level 5. UI requests at most 8 macro steps per update, stops after a 12 ms budget check, pauses on hidden tab. One solver step may exceed that budget. No universal performance claim, no infinite scene or real liquids.
- All historical src/, models/, experiments/, studies/, agora/ and existing tests remain byte-identical. Tested desktop Chromium browser interactively: heat stroke +24 J, solver step .005 s, 71→78 leaves, orbit, local save/load exact digest; layout reviewed in 430×830 and 850×393 embedded CSS viewports. Gesture tests run in Node. No physical iPhone/WebKit testing, multi-touch hardware or frame-rate benchmark.
- Hosting registration private; source synchronization failed with self-signed TLS certificate-chain error; no live C0.7 release URL verified. Existing production MASH is unchanged.
