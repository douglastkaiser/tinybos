# Deploy TinyBOS to Cloudflare Pages

Production at tinybos.com serves a static Vite build in Demo mode. Its build uses the committed FAA and OpenStreetMap extracts to compile both scene quality tiers with Node. The build and runtime need no GDAL, geographic source downloads, credentials, Functions or application backend.

## Direct Upload from GitHub Actions

The active deployment path uses Wrangler Direct Upload through the TinyBOS checks workflow. Keep native Pages builds disabled under Pages branch control. GitHub Actions checks out the SHA-256 repository and uploads the verified `apps/web/dist` to Pages. Set the TinyBOS repository Actions variable `CLOUDFLARE_ACCOUNT_ID` and the Actions secret `CLOUDFLARE_API_TOKEN`. Limit the token to **Account → Cloudflare Pages → Edit** for the hosting account.

A successful run on `main` uploads to the production branch. A successful same-repository PR run uploads to `pr-<number>` and includes the deployment URL in its Actions summary. Fork PRs run the checks without receiving deployment credentials. The workflow can also be dispatched from `main` for a production rebuild. Apply the preview and production `pages.dev` Access policies before enabling uploads.

## Connect the Namecheap domain

1. Add `tinybos.com` as a Cloudflare zone in the **same** Cloudflare account as the Pages project. Compare the imported DNS records with Namecheap and preserve any mail, verification or existing service records.
2. If the domain already uses DNSSEC, follow Cloudflare's migration guidance to remove the old DS record before changing nameservers and re-enable DNSSEC after Cloudflare becomes authoritative.
3. In **Namecheap → Domain List → Manage → Nameservers**, select **Custom DNS**. Replace the existing nameservers with the **two exact nameservers Cloudflare assigns to this zone**. Namecheap remains the registrar.
4. When Cloudflare marks the zone Active, go to **Workers & Pages → TinyBOS → Custom domains → Set up a custom domain**, enter `tinybos.com`, and activate it. Let Pages create its DNS record. Resolve any conflicting apex records before activating.
5. Wait for Pages to show Active and for HTTPS to complete. Verify both the main page and the preview URL, then confirm that the rendered content says **Demo traffic**. If `www` is desired, add `www.tinybos.com` and redirect it to the apex using a Cloudflare redirect rule.

[Pages build image](https://developers.cloudflare.com/pages/configuration/build-image/) · [Git integration](https://developers.cloudflare.com/pages/configuration/git-integration/) · [Custom domains](https://developers.cloudflare.com/pages/configuration/custom-domains/)

To roll back, promote a previous production deployment from the Pages **Deployments** tab. The static assets for each version are content hashed and published with their matching HTML.

## M2A aircraft replay and hosting

The default Vite build is the standalone Demo deployment. **About this model** shows the shortened build commit, and `/version.json` returns the full Git commit. CI reports the Actions checkout SHA, including the tested merge commit on a PR. Local builds report the checkout's HEAD. Commit local changes before building a traceable artifact.

### Run the fixture preview

Install with `pnpm install --frozen-lockfile`. Use two terminals from the repo root.

```sh
AIRCRAFT_PROVIDER=fixture pnpm api
```

```sh
pnpm build:replay
TINYBOS_API_PROXY=http://127.0.0.1:8787 pnpm preview --outDir dist-replay --port 4174 --strictPort
```

Open http://localhost:4174. The Fastify server periodically exercises delayed responses and recovery. `pnpm test:replay` starts both services for Chromium, drives network interruption and recovery, and verifies a 120-aircraft scene. Its output goes to `dist-replay`. Pages uploads `dist` with the standalone demo.

## Selected backend and controls

Retain Fastify on one Render Hobby web service with the `0.5c-512mb` instance and a 1 GB persistent disk mounted at `/var/data`. Render stops the old instance before the new one mounts the disk, preventing overlapping pollers on deploy. Expect a short service interruption and a new in-memory track epoch. Set repo root as the service root, manual deploys, Node from `.node-version`, build command `pnpm install --frozen-lockfile`, start command `HOST=0.0.0.0 pnpm api` and health check path `/api/v1/health`. Render injects `PORT`. Use one replica and keep the same SQLite path across releases. Before upstream activation, verify the disk mount and SQLite persistence with a local synthetic exercise. [Render pricing](https://render.com/pricing) · [Render disk behavior](https://render.com/docs/disks)

| Variable | Default and activation |
| --- | --- |
| `AIRCRAFT_PROVIDER` | `off`. Use `fixture` in the replay preview. Select `adsb-fi` or `adsb-lol` only when the deployment scope is authorized. |
| `AIRCRAFT_DELIVERY` | Required for an upstream provider. `pilot` enables an authenticated operator-only snapshot. `public` exposes normalized state after the public display gate. |
| `AIRCRAFT_APPROVAL_REF` and `AIRCRAFT_APPROVAL_EXPIRES` | Required for upstream use. Set an internal evidence reference and an ISO 8601 expiry with offset or Z. Polling and snapshot delivery stop at expiry. |
| `AIRCRAFT_QUOTA_DB` | Set `/var/data/aircraft-quota.sqlite` on Render. Required for an upstream provider. SQLite stores request times, cooldowns and pilot counts. Never roll back the disk or rename the file during a code rollback. |
| `AIRCRAFT_DAILY_QUOTA` | Required and explicit for upstream use. Set it to the approved rolling 24-hour budget or lower. Fixture default is 25,000. |
| `AIRCRAFT_POLL_MS` | 5,000 minimum and default for upstream use. Increase when needed for the authorized plan. Fixture default is 4,000. |
| `AIRCRAFT_TIMEOUT_MS` and `AIRCRAFT_RETRY_LIMIT` | 3,000 ms and two fast retries. Keep the timeout below normal cadence. Requests never overlap in the service. |
| `AIRCRAFT_PILOT_ID`, `AIRCRAFT_PILOT_ATTEMPTS` | Required stable session ID and a lifetime attempt cap, 360 by default and at most 10,000. The expiry can be at most seven days out. Keep the same ID throughout the approved pilot. |
| `AIRCRAFT_PILOT_TOKEN` | Secret, at least 32 characters. Use a randomly generated bearer token and restrict its distribution to approved operators. |
| `ADSB_LOL_API_KEY` | Server-only provider secret, required for adsb.lol. |
| `WEATHER_PROVIDER` | `off`. Set `noaa` for independent KBOS METAR polling. |
| `TINYBOS_ORIGIN_TOKEN` | Optional locally. Set the same randomly generated secret of at least 32 characters on the deployed origin and the edge Worker to keep copycat clients from bypassing edge routing. |
| `HOST` / `PORT` | Defaults to `127.0.0.1` / `8787` locally. |

Set secrets in Render and Worker secret storage. Keep pilot bearer tokens out of URLs, source code and browser builds. Verify successful backend health, normalized weather and aircraft structure using the authenticated host. A publicly exposed pilot-origin health request returns liveness and weather health. Operator requests can inspect counts and timestamps with the bearer token. A provider 401 or 403 clears tracks, stops the poller and records a cooldown of at least 24 hours in SQLite. Review credentials and scope before a restart. Monitor request rate, 429s, quota ledger errors, observation age, 5xx, Render outbound bandwidth and total Cloudflare requests. The edge protects against direct-to-origin bulk traffic and caches weather per location for 60 seconds. Where the plan permits, add a rate rule at the edge for abusive traffic and verify that normal five-second polling still works. Configure billing alerts on both hosts and agree an operator traffic/egress threshold for suspending the aircraft route. Billing alerts alone leave charges accruing. Keeping the edge on Workers Free limits requests to 100,000/day with service errors after that limit, rather than overages. Treat all provisioning, plan changes and route edits as approval-gated.

For an approved same-origin routing deployment, copy `deploy/edge/wrangler.example.jsonc` to a local config beside the Worker. Fill in the approved HTTPS origin. Begin with only the weather route on an approved staging host. Deploy the Worker using the scoped Cloudflare account, then set `TINYBOS_ORIGIN_TOKEN` via Worker secret storage. Confirm the Worker forwards weather, rejects the pilot path, ignores caller cookies, and leaves unrelated URLs on Pages. Origin health and pilot routes stay on the origin. The repo's Pages Direct Upload pipeline still runs the same verify, artifact and Wrangler upload stages. GitHub Actions reads the optional repository variables `TINYBOS_WEATHER_ENABLED=1` and `TINYBOS_AIRCRAFT_MODE=live` for main builds only. Set them after validating the matching backend route and after owner approval. Weather can ship while the frontend still serves Demo aircraft. PR previews and unconfigured builds use Demo and support [environment presets](#local-verification).

### Activate an authorized aircraft pilot and public delivery

1. Obtain the two scopes described in [DATA_SOURCES.md](DATA_SOURCES.md). Start with authorized pilot access for the exact host, provider, Boston radius and cadence. For the default 5 s interval an unbroken 30-minute session needs 360 requests and a continuous day needs 17,280. Apply the provider's stricter windows separately by selecting a slower cadence and tighter caps. Avoid concurrent polling from preview, operator scripts or a second host.
2. Configure the backend vars for `pilot`, the provider and the explicit budget. Use the bearer token from an authorized operator client against the origin's `/api/v1/pilot/state` and `/api/v1/health`. Confirm `/api/v1/state` returns 404. Operator sampling of the local snapshot does not create upstream requests. Score [Boston movement coverage and lag](ROADMAP.md) and document the deployment restart, 429, recovery and quota rollover results. Keep identifiers and retention within the agreed scope.
3. When Boston results pass and Work records approval for anonymous normalized JSON and display, set `AIRCRAFT_DELIVERY=public` with the matching evidence reference and expiry. Verify the same disk and quota continue. Add the state's exact edge route, validate ETags and provider attribution, and load test on the approved host. Live replies carry `no-store` to make the kill switch immediate at the edge. A later 1–2 s edge TTL requires measured origin pressure, approved caching scope and a purge procedure.
4. On release approval, set `TINYBOS_AIRCRAFT_MODE=live` and run the verified main workflow. Verify the demo fallback deployment is available, source age and outage labels are correct, and egress is within budget.

**Rollback.** Set the affected provider to `off` and restart or suspend the origin if it must stop immediately. Remove the affected Worker route or flip it to return 503 if immediate client cut-off is required. Live aircraft responses are `no-store`; clients hold recent observations for at most 60 seconds. Weather has up to 60 seconds of regional cache. For fast UI rollback promote the prior Demo Pages deployment, clear the relevant GitHub build variable and keep the quota disk attached. On ledger loss, pause upstream calls and wait out the applicable quota window or reconcile with the provider before reinitializing the ledger. Code can roll back without rolling back quota history.

### Activate authorized ATC audio

Select a Boston Tower or Ground channel with documented in-page playback scope, approved hostname, audience, playback transport, attribution, concurrency and cost ceiling. Add a provider implementation to `apps/web/src/radio` using the permitted playback mechanism and catalog, then register it in the dock's production entry point. Keep provider credentials and token issuance server-side when the approved transport requires them. Run the roadmap's real-device audio timing and failure checks and verify an immediate provider-disable path. Until then, the standard build links to the LiveATC Boston directory. The fixture transport accepts only original test signals.

### Cost and migration comparison

Assumptions are 30 days, five-second aircraft polls while visible, 4 kB gzip for every changed snapshot and zero fees for approved hobby data as a scenario. Headers, upstream request egress, weather, taxes and existing domain renewal are excluded. Current fees for an approved 24/7 aircraft plan and licensed audio are unknown. A 5 min weather cadence adds roughly 8,640 upstream requests/month independent of traffic. Conditional GET and a lighter actual snapshot may reduce transfer. Figures are estimates, pending paid-host measurements.

| Average continuously visible viewers | State GETs/mo | Changed payload egress | Render alone, including disk | Render + Workers Paid proxy | Worker + SQLite Durable Object on Paid |
| ---: | ---: | ---: | ---: | ---: | ---: |
| Pilot only | 0 public | 0 public | $7.25 | $12.25 if paid proxy is used | $5.00 |
| 10 | 5.18M | 20.7 GB | $9.61 | $14.61 | ~$5.71 |
| 100 | 51.84M | 207.4 GB | $37.60 | $55.15 | ~$25.26 |
| 1,000 | 518.40M | 2.07 TB | $317.54 | $475.06 | ~$235.21 |

Render Hobby includes 5 GB/month across the workspace and charges $0.15/GB above it. Use the Free edge plan at low request volumes and for an initial weather-only activation. Four sustained viewers imply 69,120 aircraft GETs/day, leaving room for weather and bursts within the 100,000/day edge cap. At ten sustained viewers a Paid proxy leaves little room under the $15 target. [Render bandwidth](https://render.com/docs/outbound-bandwidth) · [Workers pricing](https://developers.cloudflare.com/workers/platform/pricing/)

The Durable Object estimates assume one alarm per 5 s, one object read per uncached viewer GET, 128 MiB allocation, about 350 ms per poll and 10 ms per object read, and a few SQLite row writes per poll. Paid includes 10M Worker requests, 1M object requests and 400,000 GB-seconds per month. Overage is $0.30/M Worker requests, $0.15/M object requests and $12.50/M GB-seconds above allowance. Cloudflare charges no public egress. At these durations the table stays within the compute and SQLite allowances, excluding Worker CPU overages. Edge caching can reduce object reads but still incurs Worker requests. On Free, the 17,280 daily alarms plus four sustained viewers fit below 100,000 object requests/day. A fifth sustained viewer exceeds that allowance without edge hits. [Durable Objects pricing](https://developers.cloudflare.com/durable-objects/platform/pricing/)

Fastify uses the existing HTTP, gzip, ingestion and ETag path. Render maintenance and deploys can interrupt the single process. A SQLite Durable Object provides one logical poller, durable quota and at-least-once alarms with automatic retries. Alarm execution can be delayed by load or maintenance, and alarm handlers can retry after a crash. A migration needs transactional alarm/reservation semantics, durable reboot/restart scheduling, compatibility work for Node-specific compression/transport, a quota-ledger cutover, and hosted verification of alarm drift, duplicate charges, cache hit rate and cost. Worker Cron's minute granularity cannot provide five-second polling. Start with the existing Node path for the bounded pilot. Revisit the object if real traffic or an availability requirement justifies the migration. [Durable Object alarms](https://developers.cloudflare.com/durable-objects/api/alarms/) · [Worker Cron](https://developers.cloudflare.com/workers/configuration/cron-triggers/)

### Local verification

`pnpm build` and `pnpm preview` serve the standalone build. Add `?environment=day`, `twilight`, `night`, `rain`, `snow` or `fog` to choose a fixed Boston time and, where applicable, explicitly synthetic weather. To test only the authorized NOAA endpoint locally, run `WEATHER_PROVIDER=noaa AIRCRAFT_PROVIDER=off pnpm api`, build with `VITE_WEATHER_ENABLED=1 pnpm build`, then set `TINYBOS_API_PROXY=http://127.0.0.1:8787` on the preview. A Node 24 environment requiring an outbound HTTP proxy can use `NODE_USE_ENV_PROXY=1` with its configured proxy and trusted CA. `pnpm build:replay` enables the independent demo audio fixture for `?radio=test`, alongside labeled fixture traffic. The regular production bundle excludes the test audio.
