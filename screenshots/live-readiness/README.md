# TinyBOS environmental review

The production-mode standalone app was captured with Chromium and SwiftShader. Traffic and any weather in these views are synthetic. The nighttime lamps illustrate the miniature and do not represent real airport lighting status. The portrait captures emulate a 390 × 844 CSS px touch viewport. Named-device GPU and Safari review remain release gates.

| View | Screenshot |
| --- | --- |
| Desktop day, 1440 × 900 | [Day](desktop.png) |
| Desktop twilight | [Twilight](desktop-twilight.png) |
| Desktop night | [Night](desktop-night.png) |
| Desktop rain fixture | [Rain](desktop-rain.png) |
| Portrait day | [Day](portrait.png) |
| Portrait night with radio directory | [Night](portrait-night.png) |
| Additional views | [Terminal zoom](terminals.png) · [Harbor oblique](harbor-oblique.png) · [North up](north-up.png) · [Low quality](low-quality.png) |

The synthetic 120-track replay measured 262,806 visible triangles in Chromium desktop and 149,424 in emulated portrait. Both are within the scene's current ceilings. Build output including the selected mesh, JS and CSS is about 1.46 MB gzip in standard or 0.94 MB in low quality, excluding the fallback still.
