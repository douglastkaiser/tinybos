# Logan geography and review

| File | Source, version and rights |
| --- | --- |
| `logan-faa.json` | FAA NASR APT BASE, RWY and RWY_END records, cycle effective November 26, 2026. Filtered to BOS. Uses runway-end WGS84 coordinates, runway width and length, displaced threshold distances, marking codes and lighting inventory. FAA government data. [Distribution](https://www.faa.gov/air_traffic/flight_info/aeronav/aero_data/NASR_Subscription/2026-11-26) · [APT CSV](https://nfdc.faa.gov/webContent/28DaySub/extra/26_Nov_2026_APT_CSV.zip) · [Airport diagram](https://aeronav.faa.gov/d-tpp/2612/00058AD.PDF) |
| [Download `logan-osm.json`](logan-osm.json) | © OpenStreetMap contributors. OSM API 0.6 bounding-box extracts fetched December 4, 2026. Shoreline uses FOSSGIS split WGS84 land polygons based on the December 2, 2026 23:00 UTC database. The derived file is available under [ODbL 1.0](https://opendatacommons.org/licenses/odbl/1-0/). [OSM copyright](https://www.openstreetmap.org/copyright) · [Land polygon distribution](https://osmdata.openstreetmap.de/data/land-polygons.html) |
| `manifest.json` | SHA-256 of the upstream files used by this build. Each OSM filename gives the bounding box in lon,lat,lon,lat order, with `local.osm` representing `-71.027,42.348,-70.99,42.38`. |

For an offline rebuild, place the pinned source files in a folder with the manifest's filenames. Use `aptcsv.zip` for the FAA download and `land.zip` for the split WGS84 land polygons archive. Run `pnpm geo /path/to/inputs` on Debian with `python3-gdal` installed. Verify input hashes against the manifest when reproducing this snapshot. Upstream's current downloads change over time. The committed extracts are sufficient to rebuild the site without contacting a geographic service.

The compiler clips shoreline land polygons to the bounds, simplifies them at 0.000018°, reconstructs terminal and apron multipolygons from member ways, filters small context footprints and keeps original source IDs. The scene renderer builds mesh batches procedurally. Taxiway widths use numeric source tags when present and a 17 m visual default otherwise. Surrounding buildings with unreported heights use levels or a stylized default. Terminal roof profiles, lighting spacing and runway paint are visual models. The tower and Terminal E use original stylized massing on mapped footprints.

## Geographic QA

Compared the six centerlines and their endpoints against the November 26 FAA airport diagram and the [USGS National Map imagery export](https://basemap.nationalmap.gov/arcgis/rest/services/USGSImageryOnly/MapServer) in WGS84. All 12 rendered runway endpoints are the projected FAA endpoints. All six projected endpoint separations agree with published runway lengths to within 10 m. A separate visual overlay checked runway alignments, the passenger apron, terminal massing, taxiways and the engineered shoreline. Image capture vintage varies and the published runway endpoint can differ from the edge of adjoining pavement.

Twelve image picks gave the following approximate point-to-nearest-feature distances. The reference pixels are in a 1000 × 833 coordinate grid for the USGS export for bbox `-71.030,42.342,-70.982,42.382`. These are visual checks, with about 4–5 m per grid pixel. The first pass used a 1600 × 1333 export. A second pass used a 3600 × 3000 export to reidentify four ambiguous features in the same locations and measured them in the same grid.

| Layer | Image controls (x, y → distance) | Within milestone tolerance |
| --- | --- | --- |
| Engineered shoreline | (41, 499) → 6 m; (466, 735) → 4 m; (908, 506) → 9 m; (657, 92) → 15 m | 4/4 within 20 m |
| Terminal footprints | (91, 222) → 6 m; (251, 307) → 10 m; (244, 451) → 5 m; (147.17, 360.49) → 1 m | 4/4 within 15 m |
| Taxiway centers | (312.11, 483.23) → 2 m; (317.89, 592.84) → 6 m; (860, 428) → 7 m; (439.56, 354.22) → 4 m | 4/4 within 15 m |

The imagery comparison covers these visual features. A dated pavement survey would be needed for broader accuracy claims. Marsh outlines represent the OSM coastline convention and can differ from the photographed waterline with the tide.


## M1.5 scene styling and compiled assets

The same FAA and OSM files feed both tiers of the build. No source positions were edited. The compact mesh stores horizontal positions in quarter-meter increments (maximum 0.125 m per axis) and heights in 1/64 m increments. Navigation geometry tests still use the original WGS84 source, and the codec test checks its rendering precision separately.

The terminal facades and roof treatments follow mapped building footprints. Jet bridges, service vehicles, lighting masts and stand markings are original illustrative details generated from the terminal and apron outlines. Their counts, precise positions and apparent heights do not represent actual stands, equipment or operating conditions. Aircraft appearance and motion are synthetic. The static variants and screenshots contain no third-party media or liveries.
