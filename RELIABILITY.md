# M2.10 production reliability

## Production finding

Production served build `ce5e465172bd93dfb7867a973f0ebe55933681e14aa8842268cfe30be8db3f3c` during the investigation. Chromium with ANGLE/SwiftShader rendered the production mesh in 3D. The same browser with WebGL disabled fetched the mesh (HTTP 200), displayed the still, and continued displaying NOAA weather. Hardware acceleration is optional when the browser supplies a working software WebGL 2 context. Missing WebGL 2 reproduces the symptom exactly, but the original connected-browser session did not record the context, and shared Chrome could not start in this session. The original trigger remains unconfirmed.

The original app gave mesh failures, renderer errors, and context loss the same message. It fetched and decoded geometry before finding out whether it could render. On context loss it unmounted the canvas, discarding the context the browser could have restored. It also required the native gzip API, which is separate from WebGL support. Chromium mobile emulation exercised touch and the low-quality default. Physical Safari, Android and desktop graphics drivers require the checklist below. Linux WebKit did not launch in the test environment because system libraries were missing.

## What changed

- The map checks WebGL 2 on its actual canvas before starting the mesh download. It accepts software contexts with the same rendering options and retains the existing standard and low-quality presets. A lazy JavaScript gzip decoder covers browsers that lack native decompression.
- Context loss pauses drawing and shows the still over the mounted canvas. Normal browser restoration rebuilds the GPU state and removes the still after a rendered frame. Retry 3D can replace a context that never restores or retry a failed mesh load. The decoded mesh is reused across renderer retries. React Three Fiber disposes renderer-owned resources on unmount, and the app disposes its airport geometries at the end of their lifetime.
- The fallback disables camera actions, removes stale scene labels and skips the aircraft thumbnail context. The Demo aircraft list and details remain usable. The map accepts keyboard commands when focused and preserves browser modifier-key shortcuts. On short screens the inspection and credits panes scroll. The compact landscape camera rail runs along the bottom so the compass and aircraft search remain reachable.
- Append `?debug=1` to open Diagnostics. It shows the build, rendering state, actual WebGL 2 capabilities, mesh and still status, frame cadence, CPU render time, draw calls, triangles and renderer allocation counts. The FPS and p95 frame interval come from rendered frames in a recent one-second window. In demand mode, CPU render timing and draw counters are still available. All values stay in the tab.
- Weather reports freshness and the browser's last endpoint result independently. The app labels a retained report **Last METAR**, marks observations stale after 90 minutes, and stops using them after three hours. A valid response with no observation and a failed HTTP request are distinct. A fresh report from the Worker can come from its cache, so the endpoint status describes the browser's request and observation age.
- The existing GitHub Actions verification and Pages Direct Upload path run the browser cases. PR previews use Demo aircraft with weather disabled by the existing build policy. Weather-enabled browser coverage uses intercepted NOAA contract responses and the existing replay build. The Worker, production routing and provider authorization gates stay in their existing workflows.

## Reproduce the checks

`pnpm build && pnpm test:browser` runs the normal Chromium 3D path with explicit SwiftShader flags and a separate browser launched with `--disable-webgl`. Coverage includes context initialization retry, actual context loss/restoration on the same canvas, forced replacement without a second mesh download, download and gzip failures, and portrait Demo aircraft. `pnpm test:replay` adds fresh, stale, expired, missing and interrupted weather responses, and verifies that valid weather still appears with WebGL disabled. `pnpm test` includes the existing Worker tests for persistent weather state, upstream backoff and restart.

With WebGL disabled the original page downloaded one 565,012-byte low mesh and rendered zero 3D frames. The new page requests zero meshes and leaves the still and Demo inspection available. With an active context, the context-loss test now shows that recovery requires zero additional mesh requests.

### Matched software-rendering profile

Both builds were served from local Cloud preview servers with weather enabled and profiled back to back using `CHROMIUM_PATH=/usr/bin/chromium TINYBOS_URL=<preview> pnpm exec tsx tools/qa/profile.ts`. The script uses Chromium 156 with ANGLE/SwiftShader, a fixed daytime scene and device pixel ratio 1. It measures startup and JS heap in reduced motion, then samples 24 animation-frame intervals. The candidate was `9757f66`, before the short-landscape control CSS.

| Metric | Desktop before → after | Portrait low before → after |
| --- | --- | --- |
| First rendered frame | 2,604 → 2,604 ms | 1,355 → 1,252 ms |
| Frame interval p50 / p95 | 483 / 1,000 → 467 / 917 ms | 200 / 483 → 200 / 383 ms |
| Draw calls / triangles | 57 / 268,710 → 57 / 268,710 | 57 / 142,577 → 57 / 142,577 |
| JS heap at first frame | 26.7 → 28.1 MiB | 17.4 → 18.4 MiB |
| Encoded asset bytes | 1,469,695 → 1,473,404 | 934,351 → 938,060 |

Frame intervals and heap are single-run observations on a CPU-limited host using software WebGL. Use physical devices for GPU frame-rate and memory acceptance. The matching draw counts confirm that the standard and low-quality scene geometry were preserved.

## Physical-device acceptance

- Desktop Chrome or Firefox with graphics acceleration and iPhone Safari or Android Chrome. Open the preview with `?debug=1`. Confirm **3D map**, a loaded mesh and nonzero draw calls and triangles. Close Diagnostics and check that pan, zoom, north-up, reset, aircraft selection and follow work.
- On the phone, rotate portrait to landscape and back. Pinch and pan. Open weather and an aircraft detail card, and confirm controls stay reachable. Background the tab, return and check that 3D resumes. Check reduced motion and the ambient exit control.
- On desktop, enable the browser's WebGL-blocking setting if available and reload. Confirm the still, a usable Demo aircraft chooser, and disabled camera controls. Re-enable WebGL and use Retry 3D if the browser applies the change to the current tab. Follow the browser's restart prompt if required.
- After the release, open production with `?debug=1`. Confirm a KBOS observation with a plausible age, Demo aircraft, transit disabled and external radio listening. Verify the weather label matches the freshness row. Close Diagnostics and return to the normal page.
