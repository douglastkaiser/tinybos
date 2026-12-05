# M2.7 visual and rendering checks

The desktop pair uses the same 1440 × 900 viewport, deterministic `?environment=day` preset, Chromium with SwiftShader, pixel ratio 1 and reduced motion. The close pair selects the same synthetic `BOS 510` taxi movement, zooms five steps, then follows. The M2.6 baseline is `9f95d8e`.

| View | M2.6 | M2.7 |
| --- | --- | --- |
| Logan overview | [Before](before-overview.jpg) | [After](after-overview.jpg) |
| Taxi close-up | [Before](before-close.jpg) | [After](after-close.jpg) |
| 390 × 844 touch viewport | | [Aircraft inspection](portrait.jpg) |

The [model gallery](model-gallery.jpg) shows six demo inspections at the same default turntable angle. The aircraft models and paint schemes are original. All identity and trip details in these pictures are synthetic.

| 120-track fixed replay | Draw calls, M2.6 → M2.7 | Triangles, M2.6 → M2.7 | Scene budget |
| --- | ---: | ---: | --- |
| Standard desktop | 12 → 26 | 272,096 → 272,681 | 120 calls / 300,000 triangles |
| Portrait low | 9 → 26 | 145,903 → 147,613 | 120 calls / 150,000 triangles |

The replay measures the main map canvas. The selected-aircraft thumbnail uses a separate demand-rendered canvas and shares detailed geometry. The fixture's full HTTP snapshot remains under 4 kB gzip in the unit suite. Browser tests cover keyboard search, unknown-aircraft inspection, follow, return to overview and manually rotating the thumbnail. Production JS and CSS added 4,624 bytes gzip. The static airport assets are identical. These measurements verify render submission budgets in software Chromium. Hardware timing and physical mobile browsers remain unverified.
