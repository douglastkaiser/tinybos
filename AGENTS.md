# TinyBOS repository instructions

TinyBOS is a map-first browser diorama of Boston Logan. Read [PRODUCT.md](PRODUCT.md), [DESIGN.md](DESIGN.md), [ARCHITECTURE.md](ARCHITECTURE.md), [DATA_SOURCES.md](DATA_SOURCES.md), and the active milestone in [ROADMAP.md](ROADMAP.md) before building features.

## Engineering rules

- Use TypeScript strict mode in a pnpm workspace. Frontend: React, Vite, Three.js and React Three Fiber. Backend: lightweight Node.js/Fastify. Follow existing scripts and conventions once established. For the initial scaffold provide `pnpm dev`, `pnpm build`, `pnpm typecheck`, `pnpm lint`, and `pnpm test` at the root. Document any required Node/pnpm version in the project setup. Keep a deterministic synthetic mode as the default for development and CI.
- Keep frame-rate updates in the scene loop and shared public contracts in the contracts package. Keep source adapters behind validation boundaries. Use one backend ingestion loop per feed. Keep viewport gestures, focus, follow state and audio controls testable independently.
- Use the same projection for static and live geometry. Avoid schema drift and unit ambiguity. Include provider position age and received time. Distinguish measured, stale, estimated, scheduled and synthetic data in the model and UI. Never imply runway closures, ground routing, gate occupancy or aircraft identity from guesswork.
- Build a fully interactive scene independently of feed availability. Check desktop, mobile and reduced-motion behavior when changing the scene. Inspect the initial frame at portrait and desktop sizes. Favor the map and its labels over extra controls.
- Keep public access read-only, with bounded retries, queues, caches and rate limits. Keep keys, source audio, restricted captions, signed URLs and precise provider contracts out of commits and logs. Use synthetic fixture records to exercise boundary cases. Loss of a credential or feature entitlement should switch the integration off safely.
- Use original artwork and models or record explicit compatible terms. Keep every external source in the provenance ledger. Verify redistribution, derivative works, caching, availability and attribution separately. Keep generated geo artifacts reproducible and identify any ODbL-derived database. Never copy TinySFO code, models, textures, interface assets, or liveries.
- Enable live feeds only where the recorded authorization covers the exact deployment and data path. Standard LiveATC access is for listening on its own site. Enhanced Radar and Airframes integration depends on Boston coverage and provider terms for the proposed player. A URL, working player, marketing page, or open-source SDK is insufficient evidence of permission to republish. Stop or disable only the affected integration while fixture, rendering and other approved work continue.

## Verification by change

- **Geometry:** inspect the map and compare control points against the pinned FAA/ortho sources. Rebuild the content manifest and review attribution.
- **Positions:** exercise missing, stale, delayed and out-of-order fixes, upstream backoff, connection reset and surface transition. Confirm timestamp provenance in the browser.
- **Radio:** test user gesture, stop/mute, single-channel selection, reconnect and provider-disabled state. Verify contract-specified attribution in the playback view.
- **Ship:** run applicable workspace checks, a production build and the relevant browser checks. In the PR describe the milestone, files changed, measured acceptance results, provenance changes and unresolved checks. Keep the work in milestone-sized changes.
