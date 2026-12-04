# TinyBOS design specification

## Art direction

Build a small harbor model. Use slate-blue water (#24475B), pale concrete (#C0B7A8), dark runway asphalt (#41464B), muted grass (#667655) and warm pin lights (#F6C984). Use flat material families with fine variation and baked contact shadows. Make the red Terminal E roof and control-tower profile the first two recognizable details. Use the East Boston waterfront, a restrained downtown silhouette, Castle Island/Fort Independence and Deer Island as surrounding anchors. Confirm selection and footprints against the source layers in [DATA_SOURCES.md](DATA_SOURCES.md). Simplify decoration further from the terminals. Avoid real logos and liveries until independently cleared. Draw original generic narrowbody, widebody, regional and turboprop silhouettes, plus a neutral unknown type.

Frame the airfield and water from the harbor side with an orthographic camera, roughly 55° above the horizon as a starting composition. Preserve geography in plan view. Show north and provide a north-up reset. Use true-scale runway widths and markings. At overview scale, apply a mild screen-size floor to moving aircraft and label priority. At close zoom, drop that floor toward true scale. Use a separate render transform for compressed apparent altitude, with the measured altitude and its reference in the detail card. Aircraft shadows and light positions should communicate depth without implying runway availability. Initial daytime view uses a stable, lightly overcast palette. Later twilight should preserve the coastline and labels, and can follow Boston local sun if verified. Fog and wind are visual context only and should remain subtle.

## Interaction

| User action | Behavior |
| --- | --- |
| Open | Render the scene before waiting for any live source. Show only wordmark, source state, search, compact radio control, map controls and credits. |
| Explore | Drag to pan, wheel or pinch to zoom toward the pointer, use an explicit orbit gesture/control. Keep orbit bounded and provide Home plus zoom buttons. Use keyboard shortcuts only while the map has focus. |
| Select | Tap aircraft or pick through search. Show a short card with callsign, equipment if known, speed, altitude reference and last position age. Add route only when verified. No auto-follow on selection. |
| Follow | Start on explicit action. Manual camera input breaks follow while keeping selection. If the track expires, release follow and keep the camera stable. |
| Listen | Sticky compact radio dock with Play/Stop, channel selection and volume. Start silently until tapped. Label connecting, playing, reconnecting and unavailable. Keep playback independent of the details card. |
| Read captions | Expand on demand when licensed and available. Preserve chronological order. Use channel and time. Highlight a flight only when the association is strong and label it as a possible match. |
| Recover | Source failure leaves the map usable. Show a small stale/offline status in context. When licensed radio is unavailable, offer an ordinary link to a provider's Boston page where appropriate. |

At mobile widths use a single bottom sheet for selection or expanded radio, with safe-area padding and large tap targets. Never stack open sheets. On desktop use a compact contextual card in a corner and hide secondary explanatory content in credits. Show callsigns only at useful zoom levels or on focus. Project label anchors into screen space and arbitrate overlaps in this order: selected, followed, nearby moving tracks, place labels. Preserve selection when a label is culled.

## Geography and asset QA

- Confirm runway endpoints and runway markings against the current FAA cycle. Validate taxiway intersections and visually compare each apron/terminal against recent orthophotos. Keep airport/building geometry and exterior shoreline aligned through a shared origin.
- Save five review views for each map revision: default desktop, default portrait, terminal close-up, harbor oblique, north-up runway overview. Add one low quality settings view. Compare them after geometry or style edits.
- At 390 × 844 CSS px, selection and radio are usable while at least half the scene is visible. First view should show the runway field and harbor without scrolling the document.
- Target 44 CSS px primary touch targets, visible focus, reduced-motion camera transitions, and a DOM map-control/search path. Supply a compact keyboard aircraft chooser and a static map/text fallback on unavailable graphics. Describe state in text as well as color. Keep frequent live updates out of the screen-reader live region.
- Check text contrast against the worst camera background. Use an opaque fallback behind labels and controls when necessary. Review against [WCAG 2.2](https://www.w3.org/TR/WCAG22/).
