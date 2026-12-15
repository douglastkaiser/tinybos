# The Living Harbor

[NPS field surveys of the Boston Harbor Islands](https://www.nps.gov/boha/learn/nature/birds.htm) describe nesting waterbirds and the islands' role as a migration stop. The model keeps birds over channels south and east of Logan. The [Stellwagen Bank sanctuary](https://stellwagen.noaa.gov/visit/whalewatching/welcome.html) describes the offshore feeding grounds and the main May–October watching season. TinyBOS shows occasional passage in western Massachusetts Bay east of Deer Island. It does not depict the bank itself or report sightings.

### Field notes

Links lead to the Cornell Lab and NOAA Fisheries species accounts. Group sizes are small illustrative subsets. A raft of sea ducks or a migratory flock may number in the hundreds. Peak is the **design probability** of a group in a clear daylight half hour per site. No survey estimated these probabilities or individual paths.

| Species | Massachusetts pattern and behavior | Model group | Peak |
|---|---|---:|---:|
| [American herring gull](https://www.allaboutbirds.org/guide/Herring_Gull/overview) | Year-round around wharves and nearshore islands, alternates flapping and gliding | 2–6 | 84–100% |
| [Common eider](https://www.allaboutbirds.org/guide/Common_Eider/overview) | Winter rafts near rocky coasts, diving for mollusks | 4–8 | 87% |
| [Double-crested cormorant](https://www.allaboutbirds.org/guide/Double-crested_Cormorant/overview) | Spring to fall island colonies, fishing in adjacent water | 2–5 | 80% |
| [Canada goose](https://www.allaboutbirds.org/guide/Canada_Goose/overview) | Resident and migrant, V flights peak in spring and fall | 5–9 | 52% |
| [Harbor seal](https://www.fisheries.noaa.gov/species/harbor-seal) | Sheltered coastal channels near resting ledges, cold-season emphasis | 1–2 | 53% |
| [Gray seal](https://www.fisheries.noaa.gov/species/gray-seal) | Present year-round in Massachusetts, especially off Cape Cod. Occasional outer harbor swimmer | 1–2 | 16% |
| [Harbor porpoise](https://www.fisheries.noaa.gov/species/harbor-porpoise) | Small groups surfacing off the outer islands, spring and fall emphasis | 2–4 | 9% |
| [Humpback whale](https://www.fisheries.noaa.gov/species/humpback-whale) | Offshore summer feeding season, broad blow and fluking dives | 1–2 | 2.3% |
| [North Atlantic right whale](https://www.fisheries.noaa.gov/species/north-atlantic-right-whale) | Endangered. Winter and spring feeding in regional waters including Cape Cod Bay. Exceptional offshore visitor with V-shaped blow | 1 | 0.4% |

Marine mammals are federally protected. The model exaggerates scale and compresses dive times for legibility. All inspection illustrations are original TinyBOS models rendered in the browser. No external photographs or textures are redistributed.

### Reproduction

In the protected PR preview, Vite development or the GitHub Actions fixture build, use `?month=4&nature=right` for a centered encounter. Months 1–12 select the 15th at 17 UTC. Other keys are gull, goose, eider, cormorant, seal, gray, porpoise, humpback and sail. Use reduced motion for a repeatable surfaced pose. Use all or off for the paired benchmark. The production Pages build ignores these controls.

The simulation interpolates between midmonth weights in Boston civil time. Staggered site rolls and absolute time keep visits stable across refreshes. Sunlight, haze and wind modify visibility, particularly for the seasonal sailing loop. Neither haze nor darkness implies that animals leave the bay. Mapped land clearance includes the outermost formation member. Offshore routes outside the detailed map are fixed open-water locations.

GitHub Actions runs the ecology tests with the workspace suite and captures January, April, July and October in the replay suite. Download living-harbor-review for the stills and budget.json. The benchmark runs 120 fixture aircraft at 1120 × 720 with five warmup frames and 24 sampled intervals per scene. Software rasterizer timings depend strongly on runner load. Compare draw calls and triangle counts alongside the timing samples.
