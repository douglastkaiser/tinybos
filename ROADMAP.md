# TinyBOS roadmap

The working estimate is 5–7 focused build weeks for one engineer with AI assistance, plus any vendor or asset review delays. The art direction, feed quality and media rights determine the launch date. Run rights discovery alongside the first visual build. Suggested ownership below is by role, even if one person fills every role.

| Milestone | Work and owner | Exit gate |
| --- | --- | --- |
| M0 · Evidence and rights · week 1 | Product/research verifies source links and rights and prepares vendor requests. Data engineer pins geographic inputs, defines the ground truth rubric and prepares an authorized sample plan. | Record at least one viable aircraft option and describe its quota. Identify radio owners for Boston Tower/Ground. Map layer inventory has versions and intended use. |
| M1 · Geographic vertical slice · weeks 1–2 | Graphics engineer uses GIS outputs and Blender to build the harbor tile, six runways, terminal massing, a Terminal E hero mesh and a moving synthetic aircraft. | Side-by-side FAA/ortho review completed. All 12 runway ends match source IDs and positions within 10 m after intentional offset review. At least 12 independent taxiway junction/terminal/shore control points, with thresholds of ≤15 m for taxiway/terminal and ≤20 m shoreline given source vintage. Aircraft stays visually stable under pan/orbit/zoom. |
| M1.5 · Miniature polish and static deployment | Tighten the harbor composition, make the terminals and aircraft read as miniature models, precompile scene geometry, and prepare Pages deployment. | Scene, reproducible build, local Chromium checks and visual review complete. Cloudflare project integration, apex DNS and hardware GPU checks remain pending. See [verification](screenshots/m15/README.md) and [deployment](DEPLOYMENT.md). |
| M2 · Live map preview · weeks 2–4 | Implement normalized position provider, SSE, weather, search, follow, warm recovery and release preview. | Rights ledger permits the public presentation. Complete coverage test below. Meet initial load/render budgets on named devices. Gracefully recover from disconnected client, malformed input, 429 and provider outage. |
| M3 · In-map Boston radio · weeks 3–5, gated on rights | Implement approved integration and one or two channels. Validate Safari gesture behavior, reconnect, obscured view and independent audio status. | Signed or otherwise documented authorization for the actual integration. At least one Tower/Ground channel passes radio acceptance below. Real audio plays while exploring. An external page link is the M2 contingency. |
| M4 · Release polish · weeks 5–7 | Optimize GLBs and labels, accessibility, source attribution, outdoor lighting/color QA, logs/alerts and cost caps. | Pass release checklist. Test rights expiry/config kill switch and rollback. Send preview to a small Boston/aviation feedback group only after authorization to distribute. |
| Later | Consider MBTA SL1 live motion, local-time lighting, stronger flight enrichment, optional captions, passive view, curated facts and an expanded harbor. | Each addition earns its on-screen space and has a separate evidence/rights gate where applicable. |

## Measurement protocols

**Aircraft.** Run one week across morning, afternoon and evening, with at least six 30-minute scored sessions over three days (weekday and weekend, plus two different runway configurations if observed). Get at least 40 reference movements, including at least 15 surface segments and observations covering all four terminals across those sessions. Use approved direct observation or independently cleared baseline, and report reference provenance, lag and unmatched events. A flight list can confirm event times but cannot certify surface position. Log timestamp and source age distributions, update interval, data source, detection fraction by apron/runway and sustained gaps greater than 15 s. Report p50/p95 for source position age at Node receipt and browser-render lag separately. Check 100% valid reported fixes remain in their units/reference after conversion. Initial pass target: ≥90% airborne movement matches, ≥70% observed taxi movements represented for at least half the observed segment, p95 observation-to-browser ≤12 s for reported fixes across sessions. No alternative baseline or insufficient reference sample means coverage remains unverified. Target thresholds are proposals and can be revised only with measured evidence and a recorded decision.

**Radio.** After rights approval, test a preferred Tower channel and Ground if offered, in morning and afternoon sessions. Listen on desktop and iOS, capturing timing metrics without storing audio unless cleared. At least three 30-minute sessions, noting disconnected time, time to first audio when a transmission is present, contribution from each side and replay/stream buffer. Suggested target: p95 audible delay ≤20 s from a known reference and reconnect ≤15 s after an induced transient, or agree a visible delay badge and revised threshold when contract limits it. If capture time is unavailable, label unmeasured, distinguish quiet periods from outages and defer any synchrony claims. If shipping captions, sample 30 paired transmissions and time their relative display, target p95 ≤3 s from the associated audio onset after aligning timestamps. Require at least 90% precision on displayed callsign highlights in a separately labeled corpus or keep highlighting disabled.

**Reliability.** Load a static/fixture preview at 100 sustained SSE clients, then a 1,000-client burst to measure backpressure, egress and failure mode. Reconnect clients after deployment and inject valid empty snapshots, delayed data, out-of-order fixes, 429, timeouts, SSE resets and a disabled source at runtime. Review memory after 30 minutes and render budgets in the [architecture](ARCHITECTURE.md). Check day and mobile layout, keyboard interactions and all stale/unavailable UI states. Verify complete public attribution and a controlled spend test against the plan.

## Risk register

| Risk | Mitigation and owner |
| --- | --- |
| No licensable Boston audio, or high per-transmission fees | Product/research requests provider-hosted or flat channel pricing and explicit scope. Deliver scene and live map preview on its own merits. Hold v1 audio until resolved. |
| Weak surface visibility or time mismatch | Data engineer ranks providers by matched surface movements, not marketing coverage. Pilot an authorized local reference or paid feed. Use visual staleness and avoid reconstructing unobserved movement. |
| Outdated Terminal E/apron or geometry disagreements | GIS review pins source vintages, compares independent control points and retains a transparent manual patch. |
| Mobile GPU limitations, slow browser cold start | Graphics engineer budgets geometry and textures at M1. Measure p95 on typical hardware before decorative effects land. |
| Runway status or machine captions read as authoritative | Product labels timestamps, approximate states and machine text. Use verified feed sources for live claims, otherwise omit them. |
| Novelty encourages adding dashboard controls | Design owner tests the opening frame with all sheets closed. Put secondary data behind selection, details or credits. |
| Service outage, surprise bill or licensing change | API owner sets quota limits, metric alerts, deployment toggles and static fallback. Refresh rights snapshot before launch and when plans change. |

## How to build with Codex

Put these six files in the root of a new TinyBOS repository. Use ChatGPT Work for design critique, provider research and reviewing licensing responses. Use Codex in the repository for implementation and reproducible QA. Start Codex with the M1 prompt below. Review screenshots and geography together before asking for more coverage. In later tasks provide provider docs and redacted agreement scope, plus actual fixture schemas and which milestone gates have passed.

**M1 prompt**

> Read AGENTS.md and the product, design and architecture docs. Build only the M1 vertical slice in this repository using typed pnpm workspaces and a data manifest. Show a Logan harbor scene with all six runways and terminal massing, an original Terminal E silhouette, pan/orbit/zoom/reset and a clearly labeled synthetic aircraft that can be selected and followed. Reuse cleared source geometry, pin its provenance and supply a reproducible build or a clearly marked temporary fixture when a source is unavailable. Capture desktop and phone views, measure asset size and frame time, and report the runway and shoreline checks you could verify. Ship no live provider or audio in this change.

**M2 prompt**

> Implement the position adapter from the approved provider trial and the public delivery scope recorded in DATA_SOURCES.md. Keep the scene fixtures working. Validate timestamps, units, stale state and reconnect behavior, then show the before/after against the coverage and performance gates. Leave radio disabled until its separate approval.

**M3 prompt**

> Implement the approved Boston radio transport and listed channels. Keep playback user-initiated and independent of map data. Capture timing and reconnect results on Safari and desktop, and verify attribution, restrictions, cost caps and channel disable behavior. Enable captions only if covered by the same documented scope or a separate permission.
