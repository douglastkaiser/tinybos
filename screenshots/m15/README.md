# TinyBOS M1.5 visual and performance review

| View | M1 baseline | M1.5 |
| --- | --- | --- |
| Desktop home | [Before](../desktop.png) | [After](desktop.png) |
| Portrait home | [Before](../portrait.png) | [After](portrait.png) |
| Terminal close-up | [Before](../terminals.png) | [After](terminals.png) |
| Harbor oblique | [Before](../harbor-oblique.png) | [After](harbor-oblique.png) |
| North up | [Before](../north-up.png) | [After](north-up.png) |
| Low quality | [Before](../low-quality.png) | [After](low-quality.png) |

The closer, lower camera makes Logan the subject and gives the waterfront a supporting role. Terminal E’s roof and blue-gray window bands are visible at a glance in the terminal view, while bridges, the tower and aircraft types read at closer zoom. Aircraft shadows are separate from the model's display scaling. Peripheral streets and buildings are lighter in the low tier, and the same camera reset and labels work in both tiers. The portrait shot is Chromium emulating an iPhone-sized viewport.

## Performance

The M1 standard mesh builder took approximately 4.1 s in Node and emitted 32.6 MB of non-indexed vertex attributes. Low quality took approximately 1.5 s and emitted 15.9 MB. The new build performs this work offline and loads only the selected mesh. The mesh uses indexed geometry, meshoptimizer compression and layer-specific detail. Further sector streaming is deferred until measurements from hardware browsers identify where it would help.

| Metric | Desktop M1 → M1.5 | Emulated portrait low M1 → M1.5 |
| --- | ---: | ---: |
| Navigation to first render | 4.90 → 2.85 s | 2.82 → 1.36 s |
| Reported JS heap at first render | 159.3 → 22.8 MiB | 42.1 → 16.5 MiB |
| Triangles | 304,772 → 261,926 | 149,465 → 148,544 |
| Draw calls | 36 → 25 | 28 → 25 |
| Local uncompressed HTTP asset responses, excluding the still | 4.51 → 2.35 MB | 4.51 → 1.83 MB |
| Software frame interval p50 / p95 | 975 / 2,317 → 525 / 1,167 ms | 300 / 583 → 225 / 533 ms |

Once the selected asset was downloaded and gunzipped, its browser decode took 50 ms on desktop and 52 ms in the emulated portrait run.

The M1.5 JavaScript, CSS and selected mesh together are about **1.44 MB standard** or **0.92 MB low quality** with Vite's gzip estimates. The M1 comparison is **1.12 MB** for either tier. M1.5 can also load a 94 kB still while the mesh initializes. The smaller low tier is the default on narrow screens. The standard tier spends some extra transfer on the precompiled scene and its detail.

The browser numbers are from the same Cloud machine, Chromium and SwiftShader, serving production assets from a local HTTP server. Each viewport started in a fresh browser page at DPR 1. First render measures navigation to the first completed Three.js render call. Heap is Chromium’s reported JavaScript heap at that point and excludes GPU allocations. Frame intervals use 12 samples with normal demo motion, so the p95 is the highest sample. These measurements describe **software rendering**, and the portrait results describe **emulation**. Sustained frame time, memory and thermals on real GPU hardware remain unverified.

## Deployment and follow-up

The frozen lockfile install, lint, type checks, six unit tests, production build and three Chromium smoke tests are the local release gates. The production smoke checks same-origin asset loading, social and favicon assets, desktop controls and touch gestures. GitHub Actions repeats these checks for pushes to main and for pull requests. [Cloudflare Pages and Namecheap setup](../../DEPLOYMENT.md).

Before announcing the site, connect Pages, verify an automatic pull request preview and HTTPS on the apex, and then run the profile on a GPU desktop and a real iPhone. The buildings use geographic footprints, while facade details, equipment and gate decorations are illustrative. [Geographic QA and provenance](../../assets/README.md).
