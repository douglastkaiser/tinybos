# TinyBOS architecture

## Decisions

Use Node.js LTS and pnpm workspaces, Vite + React + TypeScript for the web app, Three.js through React Three Fiber for scene orchestration, and a small Fastify Node process for feed ingestion and client delivery. Keep Three.js objects and interpolation outside React state. Vite needs no server rendering for the map. Build a single local airport scene offline. Runtime basemap tiles add an outage and licensing dependency with little benefit at this scale. A single Fastify process owns ingestion and snapshot serving. Production Pages serves the standalone synthetic demo. The scene and demo work without backend access.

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
| `apps/web` | Scene, camera, selection/search, UI, feed consumers and one HTML audio player. A Boston solar clock and presentation of KBOS METAR each work independently of aircraft and audio. |
| `apps/api` | Poll schedules, provider adapters, plan/rights gates, SQLite quota accounting, in-memory observation caches, health counters and HTTP delivery. |
| `packages/contracts` | Runtime validators and public types, tagged units and schema version. No upstream support code here. |
| `packages/geo` | Shared projection and geometry validation, used in builds and at runtime. |
| `tools/geo` and `assets` | Reproducible inputs manifest, effective dates, original Blender assets, reviewed geometry edits, export and validation. Keep restricted inputs out of Git. |

## Geography pipeline

Pin the FAA chart/NASR cycle, OSM extract date, aerial survey vintage and AOI. Start with an approximately 8 × 7 km detailed scene, then measure a separate aircraft query radius of about 15 NM. Use a configured origin near the FAA airport reference point and a local WGS84 tangent frame, with Three.js x = east, y = up and z = negative north. Use the same conversion module for map, traffic and QA control points. Offline tooling can use proj4/GDAL and convert any input datum explicitly, including State Plane and vertical datum. Store original geodetic coordinates as doubles and emit meter offsets near zero. Do not convert barometric altitude to geometric altitude by subtracting terrain. Keep position elevation, altitude datum and display scale distinct. Surface classification uses upstream ground status first. Airborne points retain reported altitudes and reference, with visual compression downstream.

Build source layers separately before a deterministic assembly: shoreline/water, runways and marking paths, taxiways/aprons, massing/hero buildings and off-airport context. Resolve conflicting geometry with a versioned manual patch carrying evidence. Avoid simplification that breaks shared polygon boundaries or runway centerlines. Export content-hashed GLBs by scene sector/LOD, with provenance, anchor coordinates, bounds, credits, checksums and output sizes in a manifest. Build initial perimeter and runway meshes first. Lazy-load hero details and noncritical scenery. Review attribution and availability of any derivative database before deploying.

## M2.9 Cloudflare backend

The production design isolates weather, aircraft and transit acquisition in separate SQLite-backed Durable Object components. Each component owns its provider authorization, persisted request budget, schedule and latest normalized data. Reserve upstream requests transactionally before fetching and fail closed on ledger errors. Treat alarms as at-least-once events and persist acquisition eligibility across restarts. Fastify and Cloudflare use the same provider adapters and observation contracts.

Weather is the first production feature. It serves the existing KBOS endpoint independently of Demo traffic. The aircraft WebSocket prototype uses the deterministic 120-aircraft replay, complete snapshots and hibernating connections in the fixture environment. Acquisition stops when demand expires. Production transit stays disabled until separately authorized. [Deployment and Free plan budgets](DEPLOYMENT.md#m29-cloudflare-workers-free-rollout)

Aircraft fixture sockets carry the shared snapshot contract. Each admitted socket has one outstanding frame, a short demand lease and a persisted hibernation attachment. Acknowledging a frame renews the lease and can retrieve a newer full snapshot when an intermediate update was missed. A hidden client sends `pause`, closes and reconnects on return. The object holds one normalized snapshot and quota row and serializes each acquired frame once for broadcast. Entitlement expiry and the internal quota close the stream. A fresh connection receives the latest eligible snapshot. The epoch and sequence survive restart of the same namespace.

The SL1 actor uses separate production and staging SQLite namespaces. Production delivery is bound to the exact `/api/v1/transit` route and defaults to off. The staging read additionally requires an origin bearer token. Approved demand ages out after 90 seconds. A 401 or 403 clears the actor snapshot and persists the denial until the approval expires.

## Aircraft ingest and delivery

- One Fastify process owns each feed. A non-overlapping timer polls independently of viewer traffic. It validates input, counts every attempt against a rolling daily quota, times out requests, honors Retry-After and backs off with jitter. Once the immediate retry budget is used, probes run at least a minute apart. Fixture quota is in memory. In live/pilot modes SQLite atomically charges before the request and persists the rolling 24-hour budget, provider cooldown and pilot lifetime cap. On Fly.io, one authorized Machine mounts the quota volume. The container takes an exclusive volume lock and checks the Machine ID before allowing upstream polling. The ledger must already exist, and losing or replacing it halts ingestion. The runtime switch clears cached tracks and aborts ingestion on shutdown.
- The provider boundary emits WGS84 positions with source-envelope UTC milliseconds, fix time, source-reported fix age, receipt time, source-namespaced track ID, optional callsign, ground state, true track degrees, speed in m/s, altitude in meters with a reference, and position method. Missing position age cannot be recovered from message age. adsb.fi v3 and adsb.lol v2 have distinct configuration, credentials and envelope validation. Both emit the same observation type. The runtime requires scope, approval expiry and an explicit quota before starting either network adapter. Pilot reads use a separate bearer-controlled, non-cacheable route; public state is unavailable in pilot mode.
- `GET /api/v1/state` returns a complete, bounded snapshot with epoch, sequence, backend mode and health. Missing aircraft in an upstream response retain their previous fix until the 60 s expiry. Valid empty polls leave track ages intact. Duplicate or older positions do not replace fixes. An upstream error leaves recent tracks in place. The API caches JSON and gzip per version and supports conditional GET. `GET /api/v1/health` reports status, last successful poll and last valid position times, and provider, accepted fixes by ground state, request/failure counts, 429s, rejects, empty responses and quota errors/skips.
- A visible client requests the same-origin snapshot every 5 s and reuses the ETag. It resumes immediately when the tab becomes visible. A timeout, missed poll or server restart recovers from the next complete snapshot. A failed connection shows Delayed while recent observations are retained and then Unavailable. Source and client clocks should be synchronized. The standalone build makes no aircraft or weather requests. An opt-in weather build can continue using Demo traffic. The live client rejects fixture responses.
- Interpolation targets 5 s behind the browser clock and blends local ENU and the shortest track angle. A 2 s ground and 5 s airborne extrapolation cap uses reported speed and true track. Unknown movement holds. Surface transitions and gaps over 14 s cut the interpolation segment. A spatial outlier needs a second consistent fix before the view relocates. The render uses separate altitude compression and the card displays measured altitude with its reference. Ground/air tracks age at 15/25 s and expire at 60 s. Tracks are never assigned to paths or gates from fixes.
- HTTP snapshots avoid persistent connections, heartbeats, per-client buffers and resubscription logic. The 120-track test fixture fits in 4 kB gzip, and verification exercises 1,000 conditional requests with zero additional upstream calls. At the same provider cadence, SSE can deliver a fix up to roughly one client polling period sooner and delta encoding can reduce egress. Measure wire traffic and latency before revisiting streaming. See the cost model in [deployment](DEPLOYMENT.md).

## Aircraft identity and inspection

The version 1 observation contract accepts optional, validated identity and true heading. Readsb-style normalizers accept type and registration only with the identity opt-in for an already authorized live feed. Unknown identifiers and older snapshots still render with a neutral model. The browser maps recognized designators to an original family catalogue. Source-supplied heading is distinct from ground track in the inspection panel. Callsigns and actual flight numbers stay separate. Provider adapters must check operating identity and route authority before populating those fields.

The scene shares procedural geometry across designators in the same family. Crowded replay and live views group overview geometry by family in instanced batches. One selected aircraft replaces its overview instance with a detailed mesh at close range. The smaller demo fleet shares the same paint palettes, silhouettes and zoom tiers, and retains its original navigation lights and shadows. The inspection thumbnail shares detailed geometry and renders on demand while its angle control is used. The search includes callsign, registration, designator, model and operator. Weather, transportation and radio run independently.

## Weather and environmental lighting

The browser calculates solar elevation for the airport at fixed Boston coordinates and formats the clock with `America/New_York`. Solar elevation continuously weights lighting, harbor color, horizon fog and illustrative airport lights. The existing static airport keeps baked contact shadows. Runway, taxiway and terminal lamps are compiled from the map into three point batches. No lighting settings are inferred from airport operations.

The backend independently polls the single-station AWC endpoint every five minutes with a timeout and Retry-After handling. It retains the newest valid observation in memory through temporary outages. The normalized endpoint serves empty data cleanly. The browser polls centrally cached JSON every five minutes while visible. It labels observation age and only uses observations under three hours old. Visibility adjusts haze, cloud cover softens the light, wind affects the water, and verified precipitation drives a low-cost CSS layer that stays static under reduced motion. Query presets allow deterministic inspection without an API dependency. Ambient links preserve the current environment query. Optional camera drift starts from the current pose and a manual gesture ends it. Ambient rendering is limited to approximately 30 frames per second. Reduced motion uses demand rendering and disables camera drift. Hidden tabs pause the renderer and client polling.

## Ground transportation

After owner approval, one transit Durable Object can poll the MBTA V3 SL1 endpoint every 30 seconds during active demand, subject to a persistent budget. It publishes terminal-area coordinates with their measured timestamps and keeps one current snapshot. The normalized route has a regional cache of at most 15 seconds. The browser reads it only while the optional overlay is shown and the tab is visible. Missing fixes drop out of the next successful snapshot. A temporary failure retains prior fixes for up to three minutes, with stale styling after 90 seconds. The scene projects observations into the airport ENU frame. A 1.5-second blend eases between consecutive fresh fixes at most 60 metres apart inside the terminal-side area. Models otherwise hold at reported positions. Missing coverage stays empty, reduced-motion mode uses measured points directly, and Blue Line is limited to an original fixture.

## Radio and captions

The dock uses one HTML audio element and an independent provider interface with channel catalog, source acquisition and cleanup. Playback waits for a user gesture. Channel changes and Stop abort pending connections and release the prior source. The standalone dock links to the LiveATC KBOS directory. Test builds offer labeled synthetic playback and test bounded reconnect. Preferred transport is a vendor-hosted, domain-approved embed or browser playback endpoint. A permitted TinyBOS relay or short-lived per-user playback token is a second choice. No public audio URL or caption export via the aircraft SSE stream. Test iOS Safari gesture initiation, background/screen-lock behavior, browser media format, CSP/CORS, token refresh and volume semantics. When changing channels, cancel pending playback, stop the old channel, and label the new state. Audio and the aircraft map stay independent on outage. Keep one channel active to reduce cognitive load and bandwidth.

If a licensed provider delivers timestamped transmission segments or callbacks, validate auth and delivery IDs, deduplicate, honor allowed in-memory queue duration, limit to the current channel and use the approved playback presentation. Measure radio capture-to-audible and paired caption timing; use source times plus known player buffer when available. Without a shared timebase, show the separate time/lag and avoid cross-highlighting. Optional matching later uses airport scope, channel, a bounded source-time window and exact/strong normalized callsign evidence. Multiple plausible matches produce no highlight. Keep restricted audio and transcripts out of analytics, logs, the repo and external AI services unless authorized.

## Performance, deployment and cost

| Area | Initial engineering budget |
| --- | --- |
| Starter viewport | ≤3 MiB compressed initial transfer including assets and decoders. Core interactive scene ≤4 s on a 10 Mbps / 100 ms RTT throttle with cold cache, tested separately from buffered data. |
| Rendering | ≤120 draw calls in the default view, ≤300k visible triangles on standard tier and ≤150k mobile fallback. Aim for p95 frame time ≤22 ms desktop and ≤33 ms midrange phone with 100 tracks; test actual Safari iOS, Chrome Android, Firefox and Chromium desktop. |
| Runtime | Batch static meshes per material/sector and instance lights, aircraft and repeated props. Use meshopt and KTX2 where their savings exceed decoder costs. Clamp device pixel ratio, avoid full-scene effects on mobile, pause idle/hidden rendering and recover from WebGL context loss or provide a still view. |
| Availability | Budgets are acceptance targets, pending profiling. Track API lag, 429s, connected clients, stale state, egress and first playable audio. Test after 30 minutes and after background/foreground transitions. |

Vite static output is deployed to [Cloudflare Pages](https://developers.cloudflare.com/pages/platform/limits/) through verified GitHub Actions builds and Wrangler Direct Upload. See [deployment](DEPLOYMENT.md) for aircraft hosting, traffic and provider-cost assumptions. Weather and audio retain separate sources, clocks, costs and launch gates.
