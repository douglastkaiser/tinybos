# Phase 1 review views

Captured in Chromium with a repeatable reduced motion setting.

| View | Screenshot |
| --- | --- |
| Desktop, 1440 × 900 | [Desktop](desktop.png) |
| Portrait, 390 × 844 | [Portrait](portrait.png) |
| Terminal zoom | [Terminals](terminals.png) |
| Harbor angle | [Harbor oblique](harbor-oblique.png) |
| Compass reset | [North up](north-up.png) |
| Lower density context and baked shadows | [Low quality](low-quality.png) |

The production JavaScript and CSS total about 1.12 MB gzip. The initial desktop frame reported 36 draw calls and approximately 305,000 triangles. That is about 5,000 triangles over the initial standard tier target. The [frame interval sample](timings.json) was taken on the Cloud CPU software renderer with low quality and normal motion. It records Cloud software rendering behavior. GPU frame time and real mobile Safari performance still need measurement.
