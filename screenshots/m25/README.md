# M2.5 visual review

Baseline is `4032acc4aded`, the merge of PR #5. Every comparison uses the production Demo build with reduced motion and fixed day and night presets. Before is on the left and after is on the right. Day is above night. The captures use 1440 × 900 desktop and a 390 × 844 Chromium touch viewport with an iPhone 13 user agent.

| View | Desktop | Portrait |
| --- | --- | --- |
| Overview | [Day and night](desktop-overview.webp) | [Day and night](portrait-overview.webp) |
| Terminal E | [Day and night](desktop-terminal.webp) | [Day and night](portrait-terminal.webp) |

[Followed wide-body at night](aircraft-night.webp) · [After views in north-up, harbor oblique and low quality](additional-views.webp)

## Benchmark and choices

TinySFO's published takeoff view shows pavement joints, apron stand markings, service clutter in small clusters, sculpted roofs and aircraft with readable paint. Its landing page also keeps optional details behind controls. In TinyBOS, the footprints and overview were already readable. The largest visual gaps were slab-like terminal roofs, sparse surfaces between the buildings and taxiways, and poorly defined dark aircraft. [TinySFO](https://tinysfo.com/) · [Published takeoff view](https://tinysfo.com/og-takeoff.jpg)

- Terminal E and the control tower carry the close composition. The pale concourses, painted jet bridges, tugs and warm window bands provide scale. Apron joints fade out at overview scale.
- Custom House and Fort Independence provide harbor landmarks. The ferry is decorative and listed in model credits. Review confirmed its sampled loop stays in the existing water mask and the fort outline stays on Castle Island.
- The artwork and paint are original. The [source ledger](../../DATA_SOURCES.md#m25-visual-references) records architectural references and livery licensing research. The FAA and OSM source assets match the baseline.
- Day, twilight, night, rain, snow and fog remain independently testable. Ambient view keeps the traffic source and geographic credits visible.

## Performance

Matched cold loads used Chromium and SwiftShader, fixed day lighting, local static HTTP, and a two-vCPU Cloud environment. The frame sample uses 24 animation intervals after warmup. The compressed startup estimate includes the chosen mesh, HTML, JavaScript, CSS, favicon and loading still.

| Metric | Desktop before → after | Portrait low before → after |
| --- | ---: | ---: |
| First rendered frame | 3,023 → 3,027 ms | 1,187 → 1,143 ms |
| Draw calls | 25 → 30 | 25 → 30 |
| Visible triangles | 261,926 → 270,690 | 148,544 → 144,557 |
| Estimated compressed startup | 1.483 → 1.483 MiB | 0.981 → 0.973 MiB |
| Frame interval p50 | 600 → 575 ms | 217 → 200 ms |
| Frame interval p95 | 1,450 → 1,167 ms | 417 → 450 ms |

The 120-track replay rendered 272,096 desktop triangles and 145,903 portrait triangles. Both tiers meet the documented transfer, draw-call and triangle ceilings. Software frame intervals vary with host load. Hardware frame-time and throttled startup targets still need measurements on named devices.

Local verification covered the production build, lint, typecheck, 25 unit tests, six browser checks and four browser replay checks. The browser suite covers the standalone no-API mode, environmental presets, reduced motion, touch pinch, follow and reset, fullscreen ambient mode and the radio fallback.
