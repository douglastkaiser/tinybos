# M2.6 visual verification

Chromium, 1440 × 900, CSS pixel ratio 1, SwiftShader and reduced motion. The images use manual environment presets. Aircraft and ferry motion are simulated.

| Day | Night in ambient view | Rain |
| --- | --- | --- |
| [Day preset](day.jpg) | [Night preset with ambient view](night.jpg) | [Rain preset](rain.jpg) |

The same default scene retained 30 draw calls and 270,690 visible triangles on desktop, and 30 draw calls and 144,557 triangles on the portrait low tier. The weather and ambient change added 467 compressed transfer bytes in the measured build. Ambient pacing limits renders to about 30 per second. Hidden tabs pause rendering and browser feed requests. Reduced motion uses demand rendering and disables camera drift.

Software-rendered frame times in this Cloud VM vary across runs and do not establish GPU or real-device performance. The portrait browser run used emulation. Repeat on target hardware before claiming the roadmap's frame-time budgets.
