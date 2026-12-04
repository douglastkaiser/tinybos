# TinyBOS product brief

Research cutoff: December 4, 2026. See [data sources](DATA_SOURCES.md) for evidence and permissions, [design](DESIGN.md) for the visual specification, and [roadmap](ROADMAP.md) for release gates.

TinyBOS is a browser-based miniature of Boston Logan and its harbor. Open it, get your bearings, find a plane worth following, and listen to the local radio while the airport moves. The map fills the view. Labels, details and radio take only the space they need. The first frame should be worth looking at even during an upstream outage.

## What TinySFO teaches us

| Aspect | Observed or documented | Application to Boston |
| --- | --- | --- |
| Composition | Browser inspection showed a near-overhead oblique composition, a soft fog boundary around the scene, blue water, muted pavement, high-contrast runway markings and tiny runway lights. The compact white left rail leaves most of the map visible. | Give Boston its own harbor colors, terminal silhouettes and camera composition. Put texture and scale into the model. |
| Exploration | Scroll zoom changed the scene from a whole-airport view to markings and individual aircraft. Clicking an aircraft opened a route, model, tail, approximate age, source age, a 3D thumbnail and a follow toggle. Search accepts flight, callsign or tail. | Ship select, search, follow and return to home. Preserve context when switching targets. |
| Ambient details | The site exposes a livery collection, TV mode, gate/bridge counts, landing/departing/closed runways, ATIS and feed ages. The author describes easter eggs and custom liveries. | Start with two visual signatures and an optional details view. Treat collections, TV mode, status inference and live gate claims as later work. |
| What is observed | The author says AirTrain is schedule-driven and road traffic/parking are decorative. Attribution says Caltrain is timetable-estimated and BART uses its API. Details distinguish transmitting surface aircraft from gate counts. | Label measured, scheduled, inferred and decorative motion distinctly. Silence or absence from a feed is not evidence of inactivity. |
| ATC | Website markup credits Enhanced Radar for ATC transcripts. The runtime showed separate ground/tower feed ages. The HN thread describes listening to LiveATC separately. In-page continuous audio playback was not verified in this review. | The Boston differentiator is intentional in-map listening, preferably Tower or Ground, with captions optional. |
| Implementation evidence | The site credits adsb.fi, flysfo.com, atis.info, FAA NASR runway-lighting data, OpenStreetMap, BART and Caltrain. The author describes trying to snap planes to taxi lines. Browser inspection showed stacked base, lighting, map and aircraft-preview surfaces. An implementation repository, framework, license for code/assets, exact feed timings and model pipeline were not verified. | Build independently from source geography, original art and documented APIs. Test mobile and Firefox early, where HN reports included sluggishness and crashes. |

Primary references: [TinySFO](https://tinysfo.com), [TV mode](https://tinysfo.com/tv), [author and discussion](https://news.ycombinator.com/item?id=50681616).

## Scope and acceptance

| Release | User outcome | Acceptance |
| --- | --- | --- |
| Scene prototype | Explore a recognizable Logan in a browser. | Harbor and airport read immediately. Six runways and terminals A/B/C/E pass mapped checks. Pan, orbit, zoom and reset work on supported desktop and touch devices. Synthetic motion is visibly marked Demo. |
| Live map preview | Find an aircraft, follow it and understand why one disappeared. | One permitted source passes the surface/airborne sampling gate in the roadmap. Click and search resolve to the same selected track. Stale, unavailable and live are visually distinct. Invalid fixes never drive movement. |
| TinyBOS v1 | Hear Boston ATC without leaving the scene. | One licensed, functioning Boston Tower or Ground channel plays from a user gesture. Switching, stop/mute, reconnect and unavailable states are tested. A two-channel experience is preferred. A provider-page link alone qualifies for the preview, not this release. |
| Later | Learn more while watching. | Consider machine captions, MBTA vehicles, gate enrichment, night polish and a passive TV mode individually after the base experience meets its budgets. |

Design for aviation-curious visitors, Boston residents and plane spotters who want 30 seconds of exploration or a longer ambient session. Keep accounts, leaderboards, full flight boards, global tracking, incident detection and archival replay outside v1. TinyBOS is independent and for exploration. Place its explanatory notice and data timestamps in the details/credits layer where visitors can find them.

## Open product decisions

- Is the preferred launch a public map preview before radio is licensed, or a single launch once both gates pass?
- What monthly data budget is acceptable after the launch spike? Hosting and telemetry are a small part of the total if radio is billed per transmission.
- Does Tower East, Tower West or Ground produce the clearest first listening experience? Decide with sample sessions, since runway configuration and channel activity vary.
- When surface coverage is uneven, which terminal-apron gaps still leave a satisfying experience? The coverage report should distinguish a missing apron from a missing airport.
