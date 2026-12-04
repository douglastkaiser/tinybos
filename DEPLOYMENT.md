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

| Backend variable | Default | Purpose |
| --- | --- | --- |
| `AIRCRAFT_PROVIDER` | `off` | `off` clears traffic and prevents polling. `fixture` enables the original replay. |
| `AIRCRAFT_POLL_MS` | `4000` | Base ingestion interval in milliseconds. |
| `AIRCRAFT_TIMEOUT_MS` | `3000` | Deadline per upstream attempt. |
| `AIRCRAFT_DAILY_QUOTA` | `25000` | Maximum polls and retries per rolling 24 hours in the process. |
| `AIRCRAFT_RETRY_LIMIT` | `2` | Fast retries before recovery probes slow to at least once per minute. |
| `HOST` / `PORT` | `127.0.0.1` / `8787` | Bind address and listen port. |

### Proposed first pilot

Run one Render Starter Node service with Node from `.node-version`, `pnpm install --frozen-lockfile` from the repository root, and `HOST=0.0.0.0 pnpm api` as the start command. Render supplies `PORT`. Run the origin behind a dedicated TLS proxy. A small Cloudflare Worker can route the read-only `/api/v1/state` and `/api/v1/health` paths on the TinyBOS hostname to the origin. Cache successful state responses for at most two seconds and preserve the ETag. Restrict external access to health if operator-only visibility is required. Keep Pages in Demo until public display and Boston coverage pass. The M2A runtime supports off and fixture modes. A later authorized rollout must bind the plan's key as a server secret, persist its quota across deployments, verify caching rights, and confirm the kill switch clears both origin and edge state. [Render pricing](https://render.com/pricing) · [Workers pricing](https://developers.cloudflare.com/workers/platform/pricing/)

A Pages Function or stateless Worker alone lacks a shared sub-minute poller. Worker Cron has minute granularity. A Worker with one SQLite Durable Object can centralize polling with alarms and persist quota without an always-on server. Edge-cache delivery separately to avoid one Durable Object invocation per viewer request. At one alarm per six seconds, a 30-day month has 432,000 alarms, within the paid allowance of one million object requests. Verify actual execution duration and storage usage before selecting it. [Cron Triggers](https://developers.cloudflare.com/workers/configuration/cron-triggers/) · [Durable Objects pricing](https://developers.cloudflare.com/durable-objects/platform/pricing/)

### Monthly planning estimates

Assume 30 days, five-second client polling, continuous average visible viewers, and 4 kB gzip per changed payload. The 120-track test fixture is under 4 kB gzip. The table assumes every response changes and omits headers. Conditional responses, edge caching and hidden tabs can lower transfer. Origin-only cost uses Render Starter at $7/month with 5 GB included and $0.15/GB after that. The edge proxy column estimates Workers Paid request charges using $5/month, 10 million included requests and $0.30 per additional million. Add the measured Render origin bill to the proxy estimate. Figures exclude CPU overages, taxes, observability and provider fees.

| Average visible viewers | GETs per month | Payload transfer | Render without edge cache | Workers Paid proxy requests |
| ---: | ---: | ---: | ---: | ---: |
| 0, static Demo | 0 | 0 | No API service | No proxy |
| 10 | 5.18 million | 20.7 GB | $9.36 | $5.00 |
| 100 | 51.84 million | 207.4 GB | $37.35 | $17.55 |
| 1,000 | 518.40 million | 2.07 TB | $317.29 | $157.52 |

An edge location refreshing one 4 kB object every two seconds would transfer about 5.2 GB/month from the origin. Ten independently refreshed locations could transfer about 52 GB/month. Verify the cache hit rate before budgeting. A six-second upstream poll uses 14,400 requests/day before retries at any viewer count. The [source ledger](DATA_SOURCES.md) records the €99/month tier listed at 18,000 daily requests, with separate shorter-window and transfer caps. Confirm pricing and written scope before subscribing. M2A requires no purchase.
