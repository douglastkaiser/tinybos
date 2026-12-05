# TinyBOS local Durable Object experiment

Synthetic only. The entry point imports the original TinyBOS replay generator,
provider normalization, and the shared aircraft snapshot contract. The
Miniflare harness runs real workerd Durable Object alarms and SQLite in a
disposable local directory. No upstream is contacted. These files have no
deployment configuration or production entry point.

Use the repository's pinned Node runtime. From its root:

```sh
npm --prefix experiments/durable-object ci
npm --prefix experiments/durable-object run typecheck
npm --prefix experiments/durable-object test
node experiments/durable-object/payload.mjs
node experiments/durable-object/model.mjs
```

The integration suites take about a minute because they exercise real five-second
alarms and a demand timeout. They check cross-runtime SQLite persistence,
conditional fetches during a 200-client burst, recovery after a synthetic
provider failure, idle shutdown, and a quota that remains exhausted on restart.

The alarm reserves an attempt before reading the fixture and never catches up
by running multiple missed polls. Visitors renew a shared 15-second lease.
The latest synthetic frame, rolling attempt ledger, clock, and lease survive
restart. The delta script measures a candidate bitmask encoding and verifies
that it reconstructs the sampled observations. It does not implement a
transport or model reconnect overhead.

Production still needs explicitly initialized and externally provisioned ledger
identity, transactional cooldown/classified-failure handling, feature and rights
checks, authenticated pilot delivery, bounded data retention, quota-loss and
kill-switch tests, hosted alarm drift and billing instrumentation. This
experiment intentionally self-initializes its synthetic DB, so its behavior on
a missing ledger cannot be used for live ingest. The POC also stores the
synthetic snapshot; production may persist only data covered by its agreement.
A five-second lease renewal, SQL reservation and alarm write can exhaust the
free daily write budget. Compact or instrument writes before promoting code.

[Implementation and deployment handoff](HANDOFF.md) · [Architecture and cost report](architecture-and-cost.md).
