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

## M2.9 Cloudflare Workers Free rollout

Cloudflare Workers Free with SQLite-backed Durable Objects is the preferred production backend. Fastify remains the local and portable backend. Pages continues to use the existing verified Direct Upload workflow. The planned production Worker route is exactly `tinybos.com/api/v1/weather`.

### One-time owner setup

1. In the Cloudflare dashboard, open the account that owns both the Pages project and the `tinybos.com` zone. In **Billing → Subscriptions**, confirm **Workers Free** and review relevant add-ons. In **Workers & Pages**, check available account quota and whether `tinybos-weather` already exists. In the zone's **Workers Routes**, check that `tinybos.com/api/v1/weather` is free or already belongs to `tinybos-weather`. Record the known-good Pages deployment. Leave the account on Workers Free.
2. From **Manage Account → Account API Tokens**, select **Create Token → Custom**. Name it `TinyBOS weather production CI`. Assign these permissions, restricted to the TinyBOS account and the `tinybos.com` zone.

   | Scope | Permission | Why the workflow needs it |
   | --- | --- | --- |
   | Workers product in the TinyBOS account | **Admin** for initial creation. After the first successful deployment, rotate to **Editor** scoped to the individual `tinybos-weather` Worker where available. | Cloudflare requires product-level Admin to create a Worker. Editor is sufficient for later deployments and rollbacks of that Worker. The SQLite Durable Object migration is part of its Worker upload. |
   | Zone → Workers Routes | **Edit** on `tinybos.com` | Read and configure the one route. The API calls this Workers Routes Write. |
   | Zone → Zone | **Read** on `tinybos.com` | Resolve the configured zone name and check route ownership. |

   Review the scope, create the token and copy it directly to GitHub. No permissions for Pages, DNS edits, billing, D1 or a separate Durable Objects token are needed. Keep the existing `CLOUDFLARE_API_TOKEN` for Pages. [Account API tokens](https://developers.cloudflare.com/fundamentals/api/get-started/account-owned-tokens/) · [Workers API token roles](https://developers.cloudflare.com/workers/authorization/workers/) · [Durable Object permissions](https://developers.cloudflare.com/workers/authorization/durable-objects/)
3. In the TinyBOS repository, open **Settings → Environments → New environment** and name it `tinybos-weather-production`. Under **Deployment branches and tags**, choose **Selected branches and tags** and add a **Branch** rule for `main` only. Add **Required reviewers** when a second maintainer is available to approve releases. Under **Environment secrets**, choose **Add secret**, name it `CLOUDFLARE_WORKERS_API_TOKEN`, paste the token and save. Keep it scoped to this environment. [GitHub environment settings](https://github.com/douglastkaiser/tinybos/settings/environments)
4. In **Settings → Secrets and variables → Actions → Variables**, confirm the existing repository variable `CLOUDFLARE_ACCOUNT_ID` matches the account selected above. Record owner approval for NOAA KBOS on the exact production route and its expiration in UTC. Use an opaque reference with letters, digits, periods, underscores or hyphens. Keep its associated approval record in the owner's account documentation.

### Release and verify weather through GitHub Actions

1. In **Actions → TinyBOS Cloudflare weather → Run workflow**, select `main`, choose `deploy`, and fill in `approval_ref` and `approval_expires` in `YYYY-MM-DDTHH:mm:ssZ` format. A required reviewer can approve the protected deployment job from the run page. The manual workflow runs weather tests and a Wrangler dry run before deploying. The release checks route ownership, uses `WEATHER_PROVIDER=noaa` and a 300-attempt rolling budget, and applies the SQLite migration for the existing weather class. It serializes production updates. Pull requests run unprivileged checks and a dry run.
2. Wait for **Verify production weather** to pass. It checks the exact route, the shared JSON contract, a fresh observation matching NOAA, a regional cache hit, HEAD, rejected writes, the Pages build and the other API paths. The fifteen-minute Cron Trigger arms or repairs the singleton alarm. A new trigger can take up to fifteen minutes to propagate and then runs on the next schedule. The alarm acquires at most once every five minutes, without a catch-up batch. The first run can wait about half an hour for an observation to appear. Rerun `verify-backend` on `main` for a fresh check without changing anything. [Cloudflare Cron timing](https://developers.cloudflare.com/workers/configuration/cron-triggers/)
3. After the backend passes, open [GitHub Actions variables](https://github.com/douglastkaiser/tinybos/settings/variables/actions). Under **Repository variables**, choose **New repository variable**, enter `TINYBOS_WEATHER_ENABLED` and value `1`, then choose **Add variable**. If it already exists, use its pencil icon, set the value to `1`, and save. Leave `TINYBOS_AIRCRAFT_MODE` unset for Demo aircraft. Set `TINYBOS_TRANSIT_MODE` only during its separately approved pilot. In **Actions → TinyBOS checks → Run workflow**, select `main` and run it. Wait for **Deploy to Cloudflare Pages** to pass.
4. In **TinyBOS Cloudflare weather**, dispatch `verify-site` on `main`. The Chromium check exercises the published NOAA readout, observation age, Boston clock and solar phase, ambient mode, Demo aircraft, directory-link radio and the absence of aircraft or transit API calls. Review the weather Worker's **Metrics** and the account's Durable Objects usage in Cloudflare for invocations, errors, CPU, duration and SQL reads/writes as available. Compare to the preflight baseline after a full day. Check that the account still shows Workers Free. The public smoke test confirms delivery. It cannot measure individual hosted alarm intervals or account billing.

### Disable or roll back weather through GitHub Actions

- In **TinyBOS Cloudflare weather**, dispatch `disable` on `main`. It runs Wrangler with `WEATHER_PROVIDER=off` and verifies an empty JSON response with `no-store`. The next alarm exits without polling or rearming, and the Worker bypasses its regional cache in the off state. Keep the exact route and SQLite namespace so Pages can fall back cleanly. Check the Worker metrics after two five-minute intervals if you need to confirm acquisition has stopped.
- For a code rollback, take the known-good Worker version UUID from a previous successful deployment log or **Workers & Pages → tinybos-weather → Deployments**. Use a version compatible with the current SQLite migration. Dispatch `rollback` with that UUID and an explicit expected state. An enabled version must still have valid NOAA approval. The job runs `wrangler rollback <version-id> --yes`, confirms the exact route and verifies the expected response. Use `disable` if approval has expired or ingestion must stop.
- To remove the weather readout as well, delete `TINYBOS_WEATHER_ENABLED` from **Repository variables** and dispatch **TinyBOS checks** on `main`. The same Pages Direct Upload workflow publishes the fallback build.

The weather object keeps one normalized observation and one compact ledger. Hourly quota buckets roll off only when the full bucket is outside the last 24 hours, which conservatively retains attempts for up to an extra hour. A valid report is marked stale in the browser after 90 minutes and expires after three hours. The object clears an expired persisted report on the next polling attempt. A bounded provider timeout, persisted Retry-After and a fixed singleton key keep outage traffic and stored data bounded.

| Resource | Workers Free allowance | Rollout planning and exhaustion behavior |
| --- | ---: | --- |
| Worker requests | 100,000/day | Regional cache hits still invoke the Worker. Upgrades and reconnects each count. Cloudflare can return error 1027 after exhaustion. Keep the exact API route as the only production Worker route. |
| Durable Object requests | 100,000/day | Count cache misses reaching the object, alarm invocations including retries, and socket upgrades. Incoming application messages meter at 20:1. Outgoing messages and protocol pings have no per-message charge. If the object is unavailable, use eligible cached weather or fall back to local solar lighting. |
| Durable Object duration | 13,000 GB-s/day | At Cloudflare's 0.128 GB allocation, one object continuously active for 24 hours would consume about 11,059 GB-s. Measure active wall time including pending I/O. When fixture invocations fail, recover with backoff and a full snapshot. |
| SQLite row reads | 5 million/day | Count rows scanned, queries on cold starts and quota checks. Once ledger reads fail, suspend dependent acquisitions. |
| SQLite row writes | 100,000/day | Count reservations, snapshot changes, each alarm scheduling write, index changes and deleted rows. Skip the upstream request if the reservation cannot be persisted. |
| SQLite storage | 5 GB/account | Retain bounded feed state. If storage rejects writes, suspend acquisition and preserve the quota ledger for diagnosis. |
| Edge CPU, memory and subrequests | 10 ms CPU per HTTP invocation, 128 MB memory, 50 subrequests per request | Keep edge work to routing and cached delivery. Cloudflare can terminate over-limit invocations. Pages continues to serve the static frontend. |

Daily limits reset at midnight UTC and are shared with other deployments in the account. A five-minute weather schedule allows 288 scheduled attempts per day. One reservation and one alarm scheduling write per attempt would use 576 writes before snapshot changes, retries and cleanup. A five-second fixture schedule could consume 17,280 alarms in a day with continuous demand. Model snapshot bytes per viewer, connection churn, incoming messages, handler CPU and active duration separately. Hosted analytics and local load tests measure different parts of this budget. [Workers limits](https://developers.cloudflare.com/workers/platform/limits/) · [Workers pricing](https://developers.cloudflare.com/workers/platform/pricing/) · [Durable Objects pricing](https://developers.cloudflare.com/durable-objects/platform/pricing/) · [Alarms](https://developers.cloudflare.com/durable-objects/api/alarms/)

### Aircraft fixture verification

Run `pnpm exec tsx --test tests/aircraft-worker.test.ts` for the local workerd load and persistence checks. Draft the hosted fixture release with `pnpm exec wrangler deploy --dry-run --config deploy/workers/wrangler.aircraft-fixture.jsonc`. The config starts off and has no public hostname. With separate approval, place the fixture behind an operator-only route in an approved nonproduction environment. Set `AIRCRAFT_FIXTURE=on`, `FIXTURE_APPROVAL_REF` and the UTC `FIXTURE_APPROVAL_EXPIRES` binding. Store `FIXTURE_TOKEN` as a Wrangler secret. Use a separate token of 32–128 characters. No token belongs in URLs or frontend builds.

An operator client connects to `/fixture/aircraft` with the bearer token in the upgrade headers. The socket emits full JSON snapshots. Acknowledge the held frame with `ack:<sequence>`, send `pause` on hide and reconnect on return. Keep no queued client updates during disconnection. `/fixture/metrics` uses the same token and reports only the active connection count, reserved attempts, snapshot sequence and next due time. Reconnect with backoff on admission or quota rejection. Turn the fixture off after the run.

The default test budget allows 100 connections and 300 source attempts in a rolling day. Raising the cap for a 1,000-client burst requires enough account headroom and approval for the test window. Before running a hosted sample, record baseline usage, keep the client connection churn bounded, and capture alarm jitter, CPU, active duration, reads, writes, outbound bytes and disconnects during the same window. The per-frame protocol spends up to one application message per viewer per update. Free-plan exhaustion can interrupt the stream or cache before the application sees the error.

One local run measured receiver spread of 0, 10, 91 and 1,325 ms at 1, 10, 100 and 1,000 simulated clients. The same run measured 5,000–5,004 ms between consecutive acquisitions. Full snapshots were about 51–52 kB of raw JSON. A gzip reference was 2.6–2.8 kB. Workerd tests also evict the object while preserving active sockets, reload the local Worker with new bindings, and restart the runtime over the same SQLite storage.

| Continuous viewers at a five-second cadence | Initial Worker upgrades | DO requests/day with one ACK per frame, before reconnections | Raw JSON payload/day at 51.5 kB per frame |
| ---: | ---: | ---: | ---: |
| 1 | 1 | 18,145 | 0.89 GB |
| 10 | 10 | 25,930 | 8.90 GB |
| 100 | 100 | 103,780 | 89.0 GB |
| 1,000 | 1,000 | 882,280 | 890 GB |

The model counts 17,280 baseline alarm invocations plus upgrades and incoming ACKs at 20:1. It excludes metrics reads, short lease wakes, retries and other account traffic. Three regular writes per acquisition would use 51,840 rows/day before initialization and cleanup. Budget for additional alarms when leases expire, and verify actual SQL metering for receipt state. At the Work model's 350 ms active wall time per baseline alarm, acquisition would use about 774 GB-s/day before WebSocket message handlers, connection churn and fan-out. Worker CPU and Durable Object CPU need separate hosted measurements. Payload estimates exclude WebSocket framing, TLS and any negotiated compression. Use the table to plan burst tests. The 100 and 1,000 sustained-viewer scenarios exceed the DO request allowance under this ACK pattern. [Work handoff](https://github.com/douglastkaiser/tinybos/pull/10) · [Cloudflare Durable Objects pricing](https://developers.cloudflare.com/durable-objects/platform/pricing/)

SL1 staging uses `deploy/workers/wrangler.transit.jsonc` and has no public hostname. The independent production configuration and owner gates are documented in [M2.11](#m211-sl1-pilot-on-workers-free).

## Portable Fly weather activation reference

The weather launch uses the existing origin and keeps aircraft and radio in their Demo and directory-link modes. The Boston clock and solar lighting already run in the standalone app. Weather adds observed KBOS conditions to the readout and drives illustrative cloud, visibility, precipitation and wind effects.

1. Get owner approval for the Fly organization, the app name, the billing/traffic controls below and the scoped Cloudflare and GitHub settings. Confirm the account's displayed plan and rates. As of December 4, 2026, Fly lists $3.69 per 30 days for one continuously running Ashburn shared CPU and 512 MB RAM, $0.15 for 1 GB of volume storage, and $0.02/GB for North American internet egress. Shared IPv4 is included. Snapshots are $0.08/GB-month after the first 10 GB of stored snapshots. The $3.84 base leaves $1.16 before the $5 origin target and excludes taxes, existing services, and usage overages. Workers Free adds $0 in the planned configuration. A budget target does not cap spend. [Fly pricing](https://docs.fly.io/about/pricing) · [Workers limits](https://developers.cloudflare.com/workers/platform/limits/)
2. From the approved checkout, create the app and its single volume, then deploy with the off defaults. In an approved operator shell set `FLY_ORG` and `FLY_APP`. Generate `TINYBOS_ORIGIN_TOKEN` with `openssl rand -hex 32` and save it in the approved secret store. Use the existing GitHub workflow for all Pages deploys.

   ```sh
   fly apps create "$FLY_APP" --org "$FLY_ORG"
   fly volumes create tinybos_data --app "$FLY_APP" --region iad --size 1
   fly secrets set --stage --app "$FLY_APP" TINYBOS_ORIGIN_TOKEN="$TINYBOS_ORIGIN_TOKEN"
   fly deploy . --config deploy/fly/fly.example.toml --app "$FLY_APP" --ha=false
   fly machine list --app "$FLY_APP"
   fly volumes list --app "$FLY_APP"
   curl -fsS "https://$FLY_APP.fly.dev/api/v1/health"
   ```

3. Initialize the quota ledger once as described below. Stage `TINYBOS_FLY_MACHINE_ID` with the verified ID and `WEATHER_PROVIDER=noaa` with `fly secrets set --stage --app "$FLY_APP"`. Redeploy the checked configuration with `--ha=false`; confirm the machine and volume IDs. Liveness without credentials returns only `{"status":"ok"}`. Check that unauthenticated `/api/v1/weather` returns 404, then check that an authenticated request returns a recent KBOS observation and that authenticated health reports the polling timestamp. Never include a token in a URL, shared terminal output or shell tracing.
4. Copy `deploy/edge/wrangler.example.jsonc` locally. Point it at `https://$FLY_APP.fly.dev` and confirm the routes contain only `/api/v1/weather` on the approved host. Set the same secret on the Worker, validate on an approved staging route where available, then deploy the exact production route. Verify `https://tinybos.com/api/v1/weather` is JSON, even in the absence of a valid observation. Check a repeated GET and a GET with arbitrary query parameters and ensure the pilot path and Pages navigation are untouched. Verify a failed origin fetch returns a 502 without cache headers that permit storage.
5. With approval, run `gh variable set TINYBOS_WEATHER_ENABLED --body 1 --repo douglastkaiser/tinybos`, then `gh workflow run ci.yml --ref main --repo douglastkaiser/tinybos`. Verify the deployed version, the Boston clock, the KBOS readout and source link, Demo traffic, and manual `?environment=day`, `twilight`, `night`, `rain`, `snow`, and `fog`. Ambient links use `?ambient=1`, optionally with `&camera=drift`. Watch a fresh report, a temporary unavailable origin, and the next successful report. A prior report ages to stale after 90 minutes and drops at three hours.
6. At launch, inspect Fly usage and metrics plus Cloudflare Worker analytics for requests, errors and origin traffic. Check CPU, memory, restarts, failed health checks, NOAA observation age and Fly egress daily in the first week. Use organization spend notifications where supported. If configurable alerts are unavailable, name an owner for manual review. Use $4.50 projected Fly spend, $12 projected total spend, and 75,000 Worker requests/day as review thresholds. Confirm the account's alert settings and any existing charges before calling billing controls verified. Alerting is independent of rollback.
7. To stop delivery, restore the prior Pages build or clear the weather build variable and redeploy. Remove the weather Worker route and set `WEATHER_PROVIDER=off` if ingestion must stop. Allow up to 60 seconds for any cached response and verify the interruption on the public URL. Preserve the quota volume. Shut down the Machine only if needed, as that stops all origin feeds and leaves storage billable.

## Portable Fastify hosting and controls

For a separately approved portable Fly.io deployment, start in `iad` with one `shared-cpu-1x` Machine, 512 MB RAM and one 1 GB `tinybos_data` volume at `/var/data`. The local container uses the pinned Node and pnpm versions, a frozen install, `HOST=0.0.0.0 PORT=8787 pnpm api` and `/api/v1/health`. The [Dockerfile](deploy/fly/Dockerfile) starts the application as the unprivileged `node` user. The [Fly config](deploy/fly/fly.example.toml) defaults both upstreams to `off`, keeps Proxy autostop and autostart off, and uses a rolling deployment strategy. Standalone Pages retains Demo traffic and the LiveATC directory link. [Fly config reference](https://docs.fly.io/reference/configuration) · [Fly volume behavior](https://docs.fly.io/volumes/overview)

### Local container

Run from the repository root. This uses only the local Docker daemon and a scratch volume.

```sh
docker build -f deploy/fly/Dockerfile -t tinybos-fly-local .
docker volume create tinybos-fly-local
docker run -d --name tinybos-fly-local --mount source=tinybos-fly-local,target=/var/data \
  -p 127.0.0.1:8787:8787 -e AIRCRAFT_PROVIDER=fixture tinybos-fly-local
curl -fsS http://127.0.0.1:8787/api/v1/health
curl -fsS http://127.0.0.1:8787/api/v1/state
docker restart tinybos-fly-local
```

Check for a new snapshot epoch after restart, healthy fixture traffic, an empty weather observation and HTTP 404 on the private pilot route. A second container sharing this volume exits at the volume lock. For disposable ledger checks, run `docker exec --user node -e AIRCRAFT_QUOTA_DB=/var/data/aircraft-quota.sqlite tinybos-fly-local pnpm api:init-quota` once, and use the synthetic tests in `tests/providers.test.ts` for persisted requests, cooldowns and ledger loss. Stop and remove the scratch container and volume after the exercise.

### Fly provisioning and rollback

1. After approval, create the Fly app and exactly one `tinybos_data` volume in `iad`. Use the Fly HTTPS hostname as the origin. A private pilot does not need custom DNS, a Worker route, or a public frontend flag.
2. From the repository root, deploy with `fly deploy . --config deploy/fly/fly.example.toml --app "$FLY_APP" --ha=false` using the approved app name. Keep both providers `off` for the first deployment. Verify the app has exactly one Machine and one volume using `fly machine list` and `fly volumes list` against that app. Verify HTTPS health and run any hosted fixture test behind operator-only access. The in-process health check is liveness. Source readiness and quota diagnostics are assessed separately.
3. Initialize the ledger exactly once on the mounted volume while upstreams are off, using an authorized Machine shell. On the Machine, run `setpriv --reuid=node --regid=node --init-groups --no-new-privs pnpm --dir /app api:init-quota`. The command refuses an existing ledger. Record the Machine and volume IDs and set `TINYBOS_FLY_MACHINE_ID` to that exact Machine ID before approving upstream polling. The container rejects upstream mode on an unbound Fly Machine, and the volume can attach to only one Machine. The entrypoint also holds an exclusive lock on the mounted filesystem.
4. For an update or rollback of an active backend, stop upstream polling first. Use the same app, Machine ID and volume with a rolling deploy and `--ha=false`. For rollback, supply the pinned prior guarded image via `--image` to the same command and keep provider settings off through validation. Verify exactly one Machine and volume, the quota file and HTTPS health before resuming within approved hours. Avoid canary, blue-green, clones, extra volumes and parallel origin cutovers. If a Machine must be replaced, stop the old one first and verify the original ledger before rebinding the approved Machine ID. Expect a brief interruption and a new in-memory snapshot epoch. [Fly deploy flags](https://docs.fly.io/flyctl/cmd/fly_deploy)

| Variable | Default and activation |
| --- | --- |
| `AIRCRAFT_PROVIDER` | `off`. Use `fixture` in the replay preview. Select `adsb-fi` or `adsb-lol` only when the deployment scope is authorized. |
| `AIRCRAFT_DELIVERY` | Required for an upstream provider. `pilot` enables an authenticated operator-only snapshot. `public` exposes normalized state after the public display gate. |
| `AIRCRAFT_APPROVAL_REF` and `AIRCRAFT_APPROVAL_EXPIRES` | Required for upstream use. Set an internal evidence reference and an ISO 8601 expiry with offset or Z. Polling and snapshot delivery stop at expiry. |
| `AIRCRAFT_QUOTA_DB` | Use the previously initialized `/var/data/aircraft-quota.sqlite`. SQLite stores request times, cooldowns and pilot counts. A missing or replaced ledger halts upstream ingestion. Never roll back the disk or rename the file during a code rollback. |
| `AIRCRAFT_DAILY_QUOTA` | Required and explicit for upstream use. Set it to the approved rolling 24-hour budget or lower. Fixture default is 25,000. |
| `AIRCRAFT_POLL_MS` | 5,000 minimum and default for upstream use. Increase when needed for the authorized plan. Fixture default is 4,000. |
| `AIRCRAFT_TIMEOUT_MS` and `AIRCRAFT_RETRY_LIMIT` | 3,000 ms and two fast retries. Keep the timeout below normal cadence. Requests never overlap in the service. |
| `AIRCRAFT_PILOT_ID`, `AIRCRAFT_PILOT_ATTEMPTS` | Required stable session ID and a lifetime attempt cap, 360 by default and at most 10,000. The expiry can be at most seven days out. Keep the same ID throughout the approved pilot. |
| `AIRCRAFT_PILOT_TOKEN` | Secret, at least 32 characters. Use a randomly generated bearer token and restrict its distribution to approved operators. |
| `ADSB_LOL_API_KEY` | Server-only provider secret, required for adsb.lol. |
| `WEATHER_PROVIDER` | `off`. Set `noaa` for independent KBOS METAR polling. |
| `TINYBOS_ORIGIN_TOKEN` | Required for public aircraft delivery and for NOAA weather on Fly. Set the same random secret of at least 32 characters on the origin and the Worker. Use a value distinct from the pilot bearer token. |
| `TINYBOS_FLY_MACHINE_ID` | Required for Fly upstream mode. Set to the one approved Fly Machine ID. |
| `HOST` / `PORT` | Defaults to `127.0.0.1` / `8787` locally. |

Set secrets in Fly and Worker secret storage. Keep provider selectors in the deployment environment so the off configuration also takes effect during rollback. Keep the origin token, pilot bearer and adsb.lol key out of Fly config files, image layers, build arguments and frontend variables. Keep pilot bearer tokens out of URLs, source code and browser builds. Verify successful backend health, normalized weather and aircraft structure using the authenticated host. When a pilot or origin token is configured, unauthenticated health shows only liveness. Operators use the pilot bearer in pilot mode or the origin token for public-origin metrics. A provider 401 or 403 clears tracks, stops the poller and records a cooldown of at least 24 hours in SQLite. Review credentials and scope before a restart. Monitor request rate, 429s, quota ledger errors, observation age, 5xx, Fly outbound bandwidth and total Cloudflare requests. The edge protects against direct-to-origin bulk traffic and caches weather per location for 60 seconds. Where the plan permits, add a rate rule at the edge for abusive traffic and verify that normal five-second polling still works. Configure billing alerts on both hosts and agree an operator traffic/egress threshold for suspending the aircraft route. Billing alerts alone leave charges accruing. Keeping the edge on Workers Free limits requests to 100,000/day with service errors after that limit, rather than overages. Treat all provisioning, plan changes and route edits as approval-gated.

For an approved same-origin routing deployment, copy `deploy/edge/wrangler.example.jsonc` to a local config beside the Worker. Fill in the approved HTTPS origin. Begin with only the weather route on an approved staging host. Deploy the Worker using the scoped Cloudflare account, then set `TINYBOS_ORIGIN_TOKEN` via Worker secret storage. Confirm the Worker forwards weather, rejects the pilot path, ignores caller cookies, and leaves unrelated URLs on Pages. Origin health and pilot routes stay on the origin. The repo's Pages Direct Upload pipeline still runs the same verify, artifact and Wrangler upload stages. GitHub Actions reads the optional repository variables `TINYBOS_WEATHER_ENABLED=1` and `TINYBOS_AIRCRAFT_MODE=live` for main builds only. Set them after validating the matching backend route and after owner approval. Weather can ship while the frontend still serves Demo aircraft. PR previews and unconfigured builds use Demo and support [environment presets](#local-verification).

### Activate an authorized aircraft pilot and public delivery

1. Obtain the two scopes described in [DATA_SOURCES.md](DATA_SOURCES.md). Start with authorized pilot access for the exact host, provider, Boston radius and cadence. At five seconds, a 30-minute session consumes up to 360 attempts before warm-up, and six sessions need up to 2,160. For a candidate plan with two minutes of warm-up per session, budget at most 384 per window, 2,304 across six windows. If allowed by the provider, use a 2,400 lifetime cap and an 800 rolling-day cap, schedule no more than two windows in any rolling 24 hours, and keep the same pilot ID and a single expiry of at most seven days. The 360-attempt default is for a single short evaluation. Lower approved limits take precedence. A reduced cadence or incomplete pilot must still meet the coverage evidence and latency requirements before public enablement.
2. Configure the backend vars for `pilot`, the provider and the explicit budget. Run upstream aircraft only inside each approved window. On a weather-serving origin, use the provider-off update in the coverage commands between sessions. On a pilot-only origin, stop the Machine between sessions. With Fly Proxy autostart disabled, viewer or operator requests cannot wake a stopped Machine. Use the bearer token from an authorized operator client against the origin's `/api/v1/pilot/state` and `/api/v1/health`. Confirm `/api/v1/state` returns 404. Operator sampling of the local snapshot does not create upstream requests. Score [Boston movement coverage and lag](ROADMAP.md) and document the deployment restart, 429, recovery and quota rollover results. Keep identifiers and retention within the agreed scope.
3. When Boston results pass and Work records approval for anonymous normalized JSON and display, set `AIRCRAFT_DELIVERY=public` with the matching evidence reference and expiry. Verify the same disk and quota continue. Add the state's exact edge route, validate ETags and provider attribution, and load test on the approved host. Live replies carry `no-store` to make the kill switch immediate at the edge. A later 1–2 s edge TTL requires measured origin pressure, approved caching scope and a purge procedure.
4. On release approval, set `TINYBOS_AIRCRAFT_MODE=live` and run the verified main workflow. Verify the demo fallback deployment is available, source age and outage labels are correct, and egress is within budget.

**Rollback.** Set the affected provider to `off` and restart or suspend the origin if it must stop immediately. Remove the affected Worker route or flip it to return 503 if immediate client cut-off is required. Live aircraft responses are `no-store`; clients hold recent observations for at most 60 seconds. Weather has up to 60 seconds of regional cache. For fast UI rollback promote the prior Demo Pages deployment, clear the relevant GitHub build variable and keep the quota disk attached. On ledger loss, keep both upstreams off and restore only verified current accounting or reconcile with the provider. Without a trustworthy ledger, wait out the applicable quota windows and get fresh pilot authorization before initializing a new ledger. A disk snapshot can undercount recent attempts. Code can roll back without rolling back quota history.

### Activate authorized ATC audio

Select a Boston Tower or Ground channel with documented in-page playback scope, approved hostname, audience, playback transport, attribution, concurrency and cost ceiling. Add a provider implementation to `apps/web/src/radio` using the permitted playback mechanism and catalog, then register it in the dock's production entry point. Keep provider credentials and token issuance server-side when the approved transport requires them. Run the roadmap's real-device audio timing and failure checks and verify an immediate provider-disable path. Until then, the standard build links to the LiveATC Boston directory. The fixture transport accepts only original test signals.

### Cost and migration comparison

Assumptions are 30 days, five-second aircraft polls while visible, 4 kB gzip for every changed snapshot and zero fees for approved hobby data as a scenario. Headers, upstream request egress, weather, taxes and existing domain renewal are excluded. Current fees for an approved 24/7 aircraft plan and licensed audio are unknown. A 5 min weather cadence adds roughly 8,640 upstream requests/month independent of traffic. Conditional GET and a lighter actual snapshot may reduce transfer. Figures are estimates, pending paid-host measurements.

| Average continuously visible viewers | State GETs/mo | Changed payload egress | Fly origin | Fly + Workers Paid | Render origin | Worker + SQLite Durable Object on Paid |
| ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Pilot only | 0 public | 0 public | $3.84 | $8.84 if a paid proxy is used | $7.25 | $5.00 |
| 10 | 5.18M | 20.7 GB | $4.25 | $9.25 | $9.61 | ~$5.71 |
| 100 | 51.84M | 207.4 GB | $7.99 | $25.54 | $37.60 | ~$25.26 |
| 1,000 | 518.40M | 2.07 TB | $45.31 | $202.83 | $317.54 | ~$235.21 |

Fly list prices are $3.69/month for the running Machine, $0.15/month for the 1 GB volume and $0.02/GB for internet egress from `iad`. The table excludes stopped root filesystem costs and treats the eligible personal organization's $5 monthly allowance as optional. Hitting that allowance can automatically switch the organization to Pay As You Go and bill the entire month. Agree a manual shutdown threshold below the applicable budget before provisioning. Monitor volume and root filesystem charges separately because storage can continue billing while the Machine is stopped. [Fly pricing](https://docs.fly.io/about/pricing) · [Fly Free plan](https://docs.fly.io/about/free-plan)

Use the Free edge plan at low request volumes. Four sustained viewers imply 69,120 aircraft GETs/day, leaving room for weather and bursts within the 100,000/day edge cap. Render's Hobby alternative includes 5 GB/month across the workspace and charges $0.15/GB above it. [Render bandwidth](https://render.com/docs/outbound-bandwidth) · [Workers pricing](https://developers.cloudflare.com/workers/platform/pricing/)

The Durable Object estimates assume one alarm per 5 s, one object read per uncached viewer GET, 128 MiB allocation, about 350 ms per poll and 10 ms per object read, and a few SQLite row writes per poll. Paid includes 10M Worker requests, 1M object requests and 400,000 GB-seconds per month. Overage is $0.30/M Worker requests, $0.15/M object requests and $12.50/M GB-seconds above allowance. Cloudflare charges no public egress. At these durations the table stays within the compute and SQLite allowances, excluding Worker CPU overages. Edge caching can reduce object reads but still incurs Worker requests. On Free, the 17,280 daily alarms plus four sustained viewers fit below 100,000 object requests/day. A fifth sustained viewer exceeds that allowance without edge hits. [Durable Objects pricing](https://developers.cloudflare.com/durable-objects/platform/pricing/)

Fastify uses the existing HTTP, gzip, ingestion and ETag path. Fly maintenance and rolling deployments can interrupt the single process. A SQLite Durable Object provides one logical poller, durable quota and at-least-once alarms with automatic retries. Alarm execution can be delayed by load or maintenance, and alarm handlers can retry after a crash. A migration needs transactional alarm/reservation semantics, durable reboot/restart scheduling, compatibility work for Node-specific compression/transport, a quota-ledger cutover, and hosted verification of alarm drift, duplicate charges, cache hit rate and cost. Worker Cron's minute granularity cannot provide five-second polling. Start with the existing Node path for the bounded pilot. Revisit the object if real traffic or an availability requirement justifies the migration. [Durable Object alarms](https://developers.cloudflare.com/durable-objects/api/alarms/) · [Worker Cron](https://developers.cloudflare.com/workers/configuration/cron-triggers/)

### Render alternative

Render Hobby remains an alternative with a single `0.5c-512mb` web service, manual releases and one 1 GB disk at `/var/data`. Use the repo root, Node from `.node-version`, `pnpm install --frozen-lockfile`, `HOST=0.0.0.0 pnpm api` and `/api/v1/health`. Render supplies `PORT` and stops the old process before attaching the disk to its replacement. While upstreams are off, initialize the mounted ledger once with `AIRCRAFT_QUOTA_DB=/var/data/aircraft-quota.sqlite pnpm api:init-quota`. Verify the same authorization gates as on Fly. For a host migration, stop the previous origin and reconcile accounting before enabling the replacement. [Render pricing](https://render.com/pricing) · [Render disk behavior](https://render.com/docs/disks)

### Local verification

`pnpm build` and `pnpm preview` serve the standalone build. Add `?environment=day`, `twilight`, `night`, `rain`, `snow` or `fog` to choose a fixed Boston time and, where applicable, explicitly synthetic weather. To test only the authorized NOAA endpoint locally, run `WEATHER_PROVIDER=noaa AIRCRAFT_PROVIDER=off pnpm api`, build with `VITE_WEATHER_ENABLED=1 pnpm build`, then set `TINYBOS_API_PROXY=http://127.0.0.1:8787` on the preview. A Node 24 environment requiring an outbound HTTP proxy can use `NODE_USE_ENV_PROXY=1` with its configured proxy and trusted CA. `pnpm build:replay` enables the independent demo audio fixture for `?radio=test`, alongside labeled fixture traffic. The regular production bundle excludes the test audio.

### Run an approved adsb.fi coverage window

Keep the normal standby release on `AIRCRAFT_PROVIDER=off`, with weather independently configured. Record its immutable image from `fly image show --app "$FLY_APP"`, the bound Machine and volume IDs, and the location of the existing ledger. Supply these values in a private operator shell after approval.

```sh
# Values come from the private Work evidence, the approved budget and secret store.
# PILOT_IMAGE is the reviewed guarded image. Keep the same PILOT_ID across windows.
fly secrets set --stage --app "$FLY_APP" \
  AIRCRAFT_PROVIDER=adsb-fi AIRCRAFT_DELIVERY=pilot \
  AIRCRAFT_APPROVAL_REF="$PILOT_APPROVAL_REF" AIRCRAFT_APPROVAL_EXPIRES="$PILOT_EXPIRES" \
  AIRCRAFT_PILOT_ID="$PILOT_ID" AIRCRAFT_PILOT_TOKEN="$AIRCRAFT_PILOT_TOKEN" \
  AIRCRAFT_DAILY_QUOTA="$PILOT_DAILY_ATTEMPTS" AIRCRAFT_PILOT_ATTEMPTS="$PILOT_TOTAL_ATTEMPTS" \
  AIRCRAFT_POLL_MS="$PILOT_POLL_MS"
fly deploy . --config deploy/fly/fly.example.toml --app "$FLY_APP" --image "$PILOT_IMAGE" --ha=false
TINYBOS_PILOT_ORIGIN="https://$FLY_APP.fly.dev" pnpm exec tsx tools/ops/pilot-sample.ts > "$PILOT_METRICS_PATH"
fly secrets set --stage --app "$FLY_APP" AIRCRAFT_PROVIDER=off
fly deploy . --config deploy/fly/fly.example.toml --app "$FLY_APP" --image "$PILOT_IMAGE" --ha=false
```

Export the bearer from the Work-approved store for the sampler, then unset it. Run the two shutdown commands even when sampling fails. Verify authenticated diagnostics before starting the 30-minute scored window and the provider-off state after. On a weather-serving origin, rolling updates between windows preserve weather outside the brief restart. If disabling aircraft fails, immediately stop the bound Machine and follow the rollback procedure.

The sampler polls only the authenticated origin snapshot. It emits counts, observation-to-ingest and observation-to-operator-fetch lag, update intervals, gaps over 15 seconds and restart counts. It writes no identifiers or coordinates. The operator-fetch metric does not measure browser rendering. Use a separately authorized private browser preview and record the timestamp of the first rendered frame for each sampled reported fix to score observation-to-browser lag. Record reference provenance and manually match observations against the authorized independent movements using the [roadmap rubric](ROADMAP.md#measurement-protocols). Report the observation window, runway configuration, terminal, movement class, matched and unmatched counts, taxi-segment fraction, clocks and any insufficient evidence. No public Pages flag or Worker state route is needed for the pilot.

## M2.11 SL1 pilot on Workers Free

Production transit defaults to off. Preparation uses synthetic observations in GitHub Actions. Open the PR's **TinyBOS checks** run and download **sl1-fixture-screenshots** for the desktop and mobile captures. Staging keeps the authenticated operator path. The production Worker serves exactly `https://tinybos.com/api/v1/transit`. The Worker configuration disables `workers.dev` and version preview URLs. [Issue #14](https://github.com/douglastkaiser/tinybos/issues/14)

### Proposed pilot and acceptance

Run one pilot for **seven days (168 hours)**. The owner records an exact UTC start and an expiry seven days later. A late deployment shortens the window. Use route **741 (SL1)** only, at most once every **30 seconds** under a **90-second demand lease**. The budget is **120 attempts per rolling 24 hours**, including errors, and at most **840 attempts** during the pilot. The ledger keeps whole-hour buckets, so an exhausted bucket may take up to 25 hours from its earliest request to drop out. Visitors and verification runs share the same budget.

120 attempts cover about **60 minutes of continuous demand**. At nine separate visits, that is roughly six to seven minutes per visitor before accounting for the lease winding down after each visit. One tab left open can use the full cap. When the quota is exhausted, existing fixes become visibly stale at 90 seconds and disappear at three minutes. Visitors see **No recent fixes in the terminal area** when a valid snapshot has no eligible vehicles and **Transportation unavailable** when a usable snapshot is absent. Weather and Demo aircraft continue independently. Consider **240 attempts per rolling day** after the pilot if ordinary use repeatedly hits the cap, observed coverage is useful, provider terms allow it, and the Free plan has headroom. A cap increase requires a separate reviewed configuration change and owner approval.

Record aggregate results by UTC window. Keep vehicle histories out of the pilot record.

- Run **verify-backend**. Expect read-only normalized route 741 JSON, preserved timestamps, an empty vehicle list when appropriate, and a regional cache hit on a second canonical request. Cloudflare routes query-string variants to the Pages fallback under the exact route pattern. The internal cache lasts at most 15 seconds and is bounded by fix and authorization expiry. Browsers receive `no-store`. [Cloudflare route matching](https://developers.cloudflare.com/workers/configuration/routing/routes/#matching-behavior)
- In two separate 10-minute scheduled-service windows, one daytime and one evening, look for at least one fresh terminal-area fix in each. Compare reported timestamps and displayed positions against the terminal-side map and independent service references. Confirm points appear on plausible terminal roads, missing fixes disappear, and motion leaves the tunnel approach and coverage gaps empty. Disable public delivery if coverage is misleading.
- In **Cloudflare → Workers & Pages → tinybos-transit → Observability**, filter by `event=sl1-attempt`. With one visible overlay and no other readers, check attempts are at least 30 seconds apart. Hide the tab for two minutes and check acquisition stops after the 90-second lease. Return to the tab and check acquisition resumes, then toggle the overlay off and repeat the stop check. Review counts, responses and terminal-fix totals daily. Logs carry no vehicle IDs or coordinates. Confirm the plan is still Workers Free. [Durable Objects Free allowances](https://developers.cloudflare.com/durable-objects/platform/pricing/) · [Workers Logs dashboard](https://developers.cloudflare.com/workers/observability/logs/workers-logs/)
- Run **verify-site**. Confirm opt-in SL1 and MassDOT credit, a ready renderer, NOAA weather and Boston lighting, Demo aircraft, directory-only ATC and ambient view. Review the desktop and mobile fixture captures for reachability and presentation.
- At expiry, **status** should report `disabled`. Exercise **disable**, verify an empty snapshot and zero further acquisition attempts after the deployment takes effect, then clear the Pages flag and run **verify-site-disabled**. Use the same shutdown steps immediately if authorization or data quality fails.

### Browser-only owner setup and deployment

1. The owner separately accepts the [MassDOT Developers License Agreement](https://www.mass.gov/doc/developers-license-agreement-11132009/download) for TinyBOS and approves the public pilot. Record the approved hostname, SL1 scope, exact start and expiry, and budget in the private approval record. Share the opaque record reference and date window with Work for account and deployment coordination after approval. Keep credentials in account settings.
2. In the [Cloudflare dashboard](https://dash.cloudflare.com/), open the account that owns both TinyBOS Pages and `tinybos.com`. In **Billing → Subscriptions**, confirm Workers Free. In the zone's **Workers Routes**, confirm `tinybos.com/api/v1/transit` is free or belongs to `tinybos-transit`. Record the current Pages deployment and NOAA health and usage.
3. Choose **Manage Account → Account API Tokens → Create Token → Custom**. Name it `TinyBOS transit production CI`. For initial creation, grant **Workers product → Admin** restricted to the TinyBOS account. Grant **Zone → Zone → Read** and **Zone → Workers Routes → Edit** restricted to `tinybos.com`. These grants cover the Worker, its SQLite migration and exact route. Keep the Pages and weather tokens separate. [Worker roles and route permissions](https://developers.cloudflare.com/workers/authorization/workers/) · [Account API tokens](https://developers.cloudflare.com/fundamentals/api/get-started/account-owned-tokens/)
4. In [GitHub → Settings → Environments](https://github.com/douglastkaiser/tinybos/settings/environments), create `tinybos-transit-production`. Under **Deployment branches and tags**, choose **Selected branches and tags → Add deployment branch or tag rule → Branch → main**. Configure a required reviewer if a second maintainer can approve releases. Under **Environment secrets → Add secret**, save the token as `CLOUDFLARE_TRANSIT_API_TOKEN`. Reuse the repository Actions variable `CLOUDFLARE_ACCOUNT_ID` for the same account. Under **Environment variables → Add variable**, set `MBTA_OWNER_APPROVAL_REF` to the opaque owner reference and `MBTA_OWNER_APPROVAL_EXPIRES` to the recorded `YYYY-MM-DDTHH:mm:ssZ` UTC expiry.
5. After merge and owner approval, open [Actions → TinyBOS Cloudflare transit](https://github.com/douglastkaiser/tinybos/actions/workflows/cloudflare-transit.yml) and choose **Run workflow → main → disable** to create and verify the off Worker. In **Cloudflare → Workers & Pages → tinybos-transit → Deployments**, record the disabled version UUID. Create a replacement account token with **Editor** scoped to the individual `tinybos-transit` Worker and the same two zone grants. Replace the GitHub secret, then revoke the bootstrap token. If desired, add the optional `MBTA_API_KEY` from the [MBTA developer portal](https://api-v3.mbta.com/) in **Workers & Pages → tinybos-transit → Settings → Variables and Secrets → Add → Secret**. Anonymous acquisition uses at most two requests per minute. The optional key stays in the Worker.
6. At the approved start, dispatch **deploy** on `main`. Enter the exact recorded `approval_ref` and `approval_expires` from step 4. Wait for route and backend verification to pass. Open [GitHub → Settings → Secrets and variables → Actions → Variables](https://github.com/douglastkaiser/tinybos/settings/variables/actions) and create or update the repository variable `TINYBOS_TRANSIT_MODE` to `mbta`. In **Actions → TinyBOS checks → Run workflow**, choose `main` and wait for **Deploy to Cloudflare Pages**. Run **verify-site** on `main`. Keep the NOAA settings in place.
7. For shutdown, run **disable** on `main`. The transit Worker stops renewing leases and returns `{"snapshot":null}`. Visible clients clear at the next poll. For code rollback, dispatch **rollback** with the known-good disabled transit version UUID from step 5. The workflow checks that the target version has the off provider binding. Use **disable** if SQLite migration history prevents restoring that version. Remove the two owner approval variables and the `TINYBOS_TRANSIT_MODE` repository variable. Dispatch **TinyBOS checks** on `main` and then **verify-site-disabled**. Leave the exact closed route in place for verification. Wait for a running transit operation to finish before dispatching the next one.
