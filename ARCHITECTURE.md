# TinyBOS architecture

## Decisions

Use Node.js LTS and pnpm workspaces, Vite + React + TypeScript for the web app, Three.js through React Three Fiber for scene orchestration, and a small Fastify Node process for feed ingestion and client delivery. Keep Three.js objects and interpolation outside React state. Vite needs no server rendering for the map. Build a single local airport scene offline. Runtime basemap tiles add an outage and licensing dependency with little benefit at this scale. Start with one always-on Node instance and memory state. The static scene and an original synthetic demo should work without it.

```mermaid
flowchart TD
  S["Source geography"] --> B["Offline asset build"]
  B --> C["Static CDN"]
  P["Approved position and context feeds"] --> N["Node ingest and normalization"]
  N --> W["React and Three.js browser"]
  C --> W
  A["Approved audio service"] --> W
```

### Repository boundaries

| Path | Ownership |
| --- | --- |
| `apps/web` | Scene, camera, selection/search, UI, feed consumers and one HTML audio player. |
| `apps/api` | Poll schedules, provider adapters, plan/rights gates, in-memory snapshot, health/metrics and SSE. |
| `packages/contracts` | Runtime validators and public types, tagged units and schema version. No upstream support code here. |
| `packages/geo` | Shared projection and geometry validation, used in builds and at runtime. |
| `tools/geo` and `assets` | Reproducible inputs manifest, effective dates, original Blender assets, reviewed geometry edits, export and validation. Keep restricted inputs out of Git. |

## Geography pipeline

Pin the FAA chart/NASR cycle, OSM extract date, aerial survey vintage and AOI. Start with an approximately 8 × 7 km detailed scene, then measure a separate aircraft query radius of about 15 NM. Use a configured origin near the FAA airport reference point and a local WGS84 tangent frame, with Three.js x = east, y = up and z = negative north. Use the same conversion module for map, traffic and QA control points. Offline tooling can use proj4/GDAL and convert any input datum explicitly, including State Plane and vertical datum. Store original geodetic coordinates as doubles and emit meter offsets near zero. Do not convert barometric altitude to geometric altitude by subtracting terrain. Keep position elevation, altitude datum and display scale distinct. Surface classification uses upstream ground status first. Airborne points retain reported altitudes and reference, with visual compression downstream.

Build source layers separately before a deterministic assembly: shoreline/water, runways and marking paths, taxiways/aprons, massing/hero buildings and off-airport context. Resolve conflicting geometry with a versioned manual patch carrying evidence. Avoid simplification that breaks shared polygon boundaries or runway centerlines. Export content-hashed GLBs by scene sector/LOD, with provenance, anchor coordinates, bounds, credits, checksums and output sizes in a manifest. Build initial perimeter and runway meshes first. Lazy-load hero details and noncritical scenery. Review attribution and availability of any derivative database before deploying.

## Live ingest and delivery

- One server poll reduces load regardless of audience. One loop per source, no overlapping ticks. Apply fetch timeouts, per-source quota and bounded jittered backoff, honoring Retry-After. Track age of last success, last valid observation, rejects and empty polls separately. Preserve last good snapshot during transients.
- Canonical aircraft fields: source-native track ID plus encoding namespace, optional normalized ICAO24/callsign, lat/lon degrees, position timestamp, receipt timestamp, air/ground/unknown, track true degrees, speed m/s, nullable altitude meters and reference, position method and provenance. Preserve source age versus poll age and reject invalid coordinates, future-skewed/out-of-order observations and implausible jumps. Missing callsign or type gets a neutral model. Never match a marketing flight number alone across sources. Distinguish ADS-B, MLAT, TIS-B and estimated states where known.
- Serve `GET /api/v1/state` as an initial/recovery snapshot and `GET /api/v1/events` as a single same-origin SSE connection with typed events. Begin with a snapshot on SSE subscribe, then send deltas with epoch/sequence and removal IDs. Reconnect with a new snapshot when there is a gap or epoch change. Use 15 s heartbeat comments, disable proxy buffering, cap per-client queues and close lagging connections. Keep a slow conditional snapshot poll as recovery when SSE repeatedly fails. Public state only includes fields authorized for display. A license requiring restrictions on programmatic retrieval changes this delivery design for that source.
- Interpolate position and heading from a 2–4 s rolling target delay initially, tuned to measured cadence. Limit extrapolation to 2 s on the ground and 5 s airborne, then hold and fade. Start with explicit stale thresholds of 15 s surface and 25 s airborne, and remove after 60 s. Tune and disclose if slower source cadence requires more. Wide gaps are discontinuities. Avoid runway/taxiway snapping in v1. Later try a confidence-gated display-only lateral correction against an approved taxiway graph. Keep observed track and corrected display position distinguishable.
- Weather is a separate state object. Fetch METAR about every five minutes and display observation age with a 90-minute stale default. MBTA later can use one filtered fetch per 15–30 s, adjusted to actual update cadence. Treat scheduled routes independently of vehicles.
- Push `freshness` updates when state transitions. Use America/New_York only for Boston display and UTC for transport. After outage, reacquire before showing Live. A public map preview may omit radio entirely while preserving its real-state labeling.

Example public position delta with synthetic values and a reserved demo identifier:

```json
{"v":1,"epoch":"demo-a","seq":42,"mode":"demo","sentAt":"2026-12-04T15:00:04Z","upsert":[{"id":"demo:01","positionAt":"2026-12-04T15:00:02Z","latDeg":42.364,"lonDeg":-71.009,"groundState":"ground","groundSpeedMps":7.2,"trueTrackDeg":138,"altM":null,"altRef":null,"source":"synthetic"}],"remove":[]}
```

## Radio and captions

Use one HTML audio element and a catalog of explicitly cleared channel IDs. Preferred transport is a vendor-hosted, domain-approved embed or browser playback endpoint. A permitted TinyBOS relay or short-lived per-user playback token is a second choice. No public audio URL or caption export via the aircraft SSE stream. Test iOS Safari gesture initiation, background/screen-lock behavior, browser media format, CSP/CORS, token refresh and volume semantics. When changing channels, cancel pending playback, stop the old channel, and label the new state. Audio and the aircraft map stay independent on outage. Keep one channel active to reduce cognitive load and bandwidth.

If a licensed provider delivers timestamped transmission segments or callbacks, validate auth and delivery IDs, deduplicate, honor allowed in-memory queue duration, limit to the current channel and use the approved playback presentation. Measure radio capture-to-audible and paired caption timing; use source times plus known player buffer when available. Without a shared timebase, show the separate time/lag and avoid cross-highlighting. Optional matching later uses airport scope, channel, a bounded source-time window and exact/strong normalized callsign evidence. Multiple plausible matches produce no highlight. Keep restricted audio and transcripts out of analytics, logs, the repo and external AI services unless authorized.

## Performance, deployment and cost

| Area | Initial engineering budget |
| --- | --- |
| Starter viewport | ≤3 MiB compressed initial transfer including assets and decoders. Core interactive scene ≤4 s on a 10 Mbps / 100 ms RTT throttle with cold cache, tested separately from buffered data. |
| Rendering | ≤120 draw calls in the default view, ≤300k visible triangles on standard tier and ≤150k mobile fallback. Aim for p95 frame time ≤22 ms desktop and ≤33 ms midrange phone with 100 tracks; test actual Safari iOS, Chrome Android, Firefox and Chromium desktop. |
| Runtime | Batch static meshes per material/sector and instance lights, aircraft and repeated props. Use meshopt and KTX2 where their savings exceed decoder costs. Clamp device pixel ratio, avoid full-scene effects on mobile, pause idle/hidden rendering and recover from WebGL context loss or provide a still view. |
| Availability | Budgets are acceptance targets, pending profiling. Track API lag, 429s, connected clients, stale state, egress and first playable audio. Test after 30 minutes and after background/foreground transitions. |

Deploy Vite static output on [Cloudflare Pages](https://developers.cloudflare.com/pages/platform/limits/) with immutable fingerprints. Put oversized assets on [R2](https://developers.cloudflare.com/r2/pricing/) as needed (25 MiB per Pages asset, R2 standard has 10 GB-month free, $0.015/GB-month beyond and no R2 egress charge, plus operation charges). Route API on the same origin through a reverse proxy that demonstrably streams SSE, or use a dedicated TLS API subdomain and exact-origin CORS with no ambient credentials. Use [Render Starter](https://render.com/pricing) at $7/mo as the initial managed Node deploy candidate, or a [DigitalOcean](https://www.digitalocean.com/pricing/droplets) Basic VM in the $6–12/mo range with self-managed TLS, uptime and updates. [Fly.io](https://fly.io/docs/about/pricing/) is a usage-based alternative, with region and outbound volume included in sizing. Get the selected region's current transfer price before launch. A single VM serving both the app and API also works. The managed platform should be chosen through the 100/1,000 connection load checks.

**Monthly planning model, USD unless marked.** Static/hobby baseline about $8–25 for starter Node, a $1–3/mo equivalent domain allowance and modest optional telemetry. Compute excludes taxes, data and usage overages. Example aircraft tier: €99/mo listed for 18,000 daily point requests by adsb.lol, which can fit one continuous 6 s poll (14,400/day) with 20% quota headroom, subject to current plan and data cap. A private fixture preview can use slower live probes, so subscription is not a build dependency. Enhanced Radar publishes $0.03/transcript and introductory credits. Even 1 transmission/minute continuously is 43,200/mo or $1,296 for text alone. Audio billing, actual Boston transmission volume, monthly caps and public terms require a quote. Prefer flat/channel pricing or a hosted listener for the public design. See [data sources](DATA_SOURCES.md).

| Billable traffic scenario | Approximate transfer per 30 days |
| --- | --- |
| Compressed assets, 3 MB × 10,000 uncached sessions | 30 GB static |
| 4 KB aircraft delta every 5 s × 100 average connected clients | 207 GB origin client delivery before framing |
| Mono audio 48 kbps × 25 average listeners | 389 GB if TinyBOS relays audio |
| Mono audio 48 kbps × 100 average listeners | 1.56 TB if TinyBOS relays audio |

Traffic values use decimal units and continuous average concurrency. At a hypothetical $0.05/GB above included transfer, 389 GB of excess would add about $19.45. Track actual wire bytes. Same-origin modern HTTP/2, coalesced deltas and slower updates for background views reduce overhead. Cap audio concurrent listeners if the agreement and UX permit. Scale after measurement: if multiple replicas are warranted, isolate one ingest worker and share normalized snapshots through a managed pub/sub/cache. Avoid duplicate provider polling during rolling deploys through a single ingestion lease at that stage.
