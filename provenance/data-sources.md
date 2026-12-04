# Data sources

**Provenance, not current gameplay instructions.** Retained from `unable12/slop-sanfrancisco`
`bdd5d37ed5f5cbb93402e677044f49e498b267e2` (original path `docs/data-sources.md`). The phase/flight descriptions
below document that source snapshot. SF EUC's first release requires usable regional riding, not flight arrivals.
Runtime data is committed. A DataSF and USGS refresh was approved on 2026-11-28 for city-wide street and building work. Existing OpenStreetMap inputs are unchanged. The Phase 6 commands below describe the historical build.
Historical reports and research describe the upstream snapshot; this public record retains the source endpoints and data terms.

**Historical source review: 2026-10-22.** Dataset IDs, fields and licences are listed below. This file documents the
inputs used by `tools/fetch-geodata.mjs` (P1.5).

## Endpoints
| Source | How | Notes |
|---|---|---|
| DataSF | `https://data.sf.gov/resource/<id>.geojson` with `$where=within_box(<geom>, latN, lonW, latS, lonE)`, `$order=:id`, `$limit=50000`, `$offset` | The old host `data.sfgov.org` redirects (`curl -L`). Metadata: `/api/views/<id>.json`. Search: `/api/search/views.json?q=` |
| USGS DEM (P5.1: the `landmarks` box also fetched the x54y418 and x54y419 `CA_SanFrancisco_B23` tiles, 289 MB, for the sites west of the core and the interim region ground) | TNM API `https://tnmaccess.nationalmap.gov/api/v1/products?datasets=Digital%20Elevation%20Model%20(DEM)%201%20meter&bbox=lonW,latS,lonE,latN` → `items[].downloadURL` | Prefer project `CA_SanFrancisco_B23` |
| OSM | Overpass via `tools/overpass.sh` (3 endpoints, retries, validation; from NYC) | Set a descriptive User-Agent |

## Datasets and the geometry column used in `within_box`
| Dataset | ID | Geometry column | Filter |
|---|---|---|---|
| Building Footprints | `ynuv-fyni` | `shape` | none |
| Streets – Active and Retired | `3psu-pn9h` | `line` | `active=true` |
| Curbs and Islands | `emxt-b6yg` | `the_geom` | none |
| Sidewalk Widths (2014) | `4g86-grxu` | `shape` | none |
| Traffic Signals | `ybh5-27n2` | `shape` | keep all; the engine uses `type='SIGNAL'` |
| Stop Signs | `4542-gpa3` | `shape` | none |
| Street Tree Inventory | `tkzw-k3nq` | `point` | none |
| Muni Stops | `i28k-bkz6` | `shape` | none |
| Muni Simple Routes | `9exe-acju` | `shape` | none |
| MTA Bike Network Linear Features | `ygmz-vaxd` | `shape` | none |
| San Francisco Land Use | `c5ge-t6pj` | `the_geom` | none |
| Recreation and Parks Properties | `gtr9-ntp6` | `shape` | none |
| Tall Building Inventory | `5kya-mfst` | `polygon` | none |

Check each geometry column name against `/api/views/<id>.json` once in P1.5. The names above come from the column lists; one wrong name returns an HTTP 400, so it fails loudly.

## OSM queries (in `tools/queries/`)
- `coast.overpassql`: `natural=coastline` in the box (plus `place=island` polygons for Alcatraz, Treasure Island, Yerba Buena, Angel Island).
- `piers.overpassql`: `man_made=pier` ways and relations.
- `landuse.overpassql`: `leisure=park|golf_course`, `landuse=forest|grass|cemetery|industrial`, `natural=wood|scrub|beach|cliff|water`.
- `landmarks.overpassql`: names in the phase 5 tiers (`building`, `man_made`, `leisure=stadium`, `tourism`), with `out geom tags`.
- `landmarks-named.overpassql` (P5.1): fetched for the `landmarks` box only (`node tools/fetch-geodata.mjs --box landmarks --only osm --osm landmarks-named`): the modelled landmarks by exact name, Sutro Tower's relations, every `building:part` (OSM's 3D drawings), the bridges' supports, towers (`tower:type=bridge`), outlines and deck ways, baseball pitches, the buildings on Alcatraz and round the Painted Ladies, the Powell & Market turntable node; `(._; >>;)` and `out geom`, so building relations keep their parts. `tools/geo-landmarks.mjs` reads it (report: `docs/reports/landmarks.md`).
- `rail.overpassql`: `railway=tram|light_rail|funicular|rail` ways, plus `route=tram|light_rail|trolleybus` relations; `trolley_wire=yes` ways. It ends `out geom` (P4.6), so the relations keep their members: the transit runs and stops are built from them.
- `roads-tags.overpassql`: `highway=*` ways with `lanes|width|bridge|tunnel|layer|oneway` tags, used to enrich DataSF links.
- `peaks.overpassql`: `natural=peak` with `ele`, used for terrain checks.

## Manifest fields (`data/raw/MANIFEST.json`)
`{ file, source, url, queryHash, retrievedAt, bytes, sha256, rows, license, box }`

## Licenses
| Source | License | Attribution text |
|---|---|---|
| DataSF datasets above | PDDL (Land Use: CC0) | "City and County of San Francisco / DataSF" (courtesy, not required) |
| USGS 3DEP | Public domain (the 1 m product metadata explicitly says “All 3DEP products are public domain”; links below) | "USGS 3D Elevation Program" |
| OpenStreetMap | ODbL 1.0 | "© OpenStreetMap contributors"; the generated `sf-geodata.js` is an ODbL derived database (state this in `NOTICE.md`) |

## Phase 6 regional snapshot (2026-10-22)

The city box is 37.70–37.84 N, 122.53–122.35 W; horizon coverage is 37.65–37.95 N,
122.65–122.10 W. These are coverage bounds, not inferred feature locations. The existing four
`CA_SanFrancisco_B23` tiles supply 8 m city samples from their overviews.

The horizon uses USGS **1/3 Arc Second n38w123, 20250826**, published 2025-08-27, selected through
TNM's elevation catalog. The [pinned USGS GeoTIFF](https://prd-tnm.s3.amazonaws.com/StagedProducts/Elevation/13/TIFF/historical/n38w123/USGS_13_n38w123_20250826.tif)
is 222,936,410 bytes: NAD83 geographic coordinates, NAVD88 elevations in metres, USGS 3DEP public-domain data.
`tools/fetch-horizon.mjs` records its SHA-256, URL, retrieval time, license and datum in
`data/raw/horizon/MANIFEST.json`. Other source hashes and retrieval dates remain in `data/raw/MANIFEST.json`.

```bash
node tools/fetch-geodata.mjs --box city --only datasf,osm,dem
node tools/fetch-horizon.mjs
node tools/fetch-geodata.mjs --box horizon --only osm --osm coast
node tools/fetch-geodata.mjs --box horizon --only osm --osm ferries
node --max-old-space-size=8192 tools/geo-region.mjs
```

The city snapshot has 177,023 footprints and 138,764 inventory tree records. Regional output excludes core
objects, tiny masses and modelled landmark sites; see `docs/reports/region.md`. Roads use citywide curb
intersections, then core street-name width medians, then explicit class estimates when unmatched.

OSM directed coastlines preserve land below sea level while flattening tidal water (the national DEM has
some bay samples at +0.6 m). Ferry way IDs 27989500, 31772645, 98771919 and 662437195 supply the Alcatraz,
Larkspur, Sausalito and Oakland paths. OSM attribution and ODbL terms in `NOTICE.md` continue to apply.
Ferry dimensions, 9 m/s speed, departures, cargo anchorage/motion, building colours and tree heights/densities
are scenery estimates, not operating schedules or surveyed measurements. Cargo candidates are derived
from the Oakland path and checked against water; currently one qualifies. Oakland building footprints
are absent from DataSF and are omitted; its real terrain is present.

## Phase 7 neighborhood labels and arrivals

The 41 Analysis Neighborhoods polygons come from the City and County of San Francisco / DataSF
[Analysis Neighborhoods dataset](https://data.sfgov.org/Geographic-Locations-and-Boundaries/Analysis-Neighborhoods/p5b7-5n3h),
[GeoJSON endpoint](https://data.sfgov.org/resource/j2bu-swwd.geojson), fetched 2026-10-23.
`tools/geo-neighborhoods.mjs` transforms the snapshot into the north-up local frame, retains polygon holes,
rounds vertices to 0.1 m and chooses interior label points. `js/sf-places.js` embeds the source URL and SHA-256.
The ignored raw snapshot is `data/raw/neighborhoods-p7.geojson`. Re-fetching the live endpoint may produce a newer snapshot.

Regional flight destinations project onto measured DataSF city street segments: Steiner St (Painted Ladies), Marine Dr
(Golden Gate viewpoint), and the highest sampled Twin Peaks Blvd segment midpoint. OSM landmark anchors determine the
first two headings; Twin Peaks faces the downtown world origin. These are flight arrivals because regional roads do not
have the core’s driving network. No landmark coordinate or terrain elevation is invented.

## City-wide refresh (2026-11-28)

The city box already reaches 37.84° N, including both bridge landings. `tools/fetch-geodata.mjs --box city --only dem` looks up USGS 3DEP 1 m GeoTIFFs through The National Map. The four `CA_SanFrancisco_B23` tiles (UTM zone 10, x54/55 and y418/419, published 2024-08-26) are preferred. Other 1 m surveys at x54y419 can fill missing pixels on the Marin side; overlapping tile bounds alone do not guarantee a usable elevation. `tools/dem-patch.mjs --rect x0,z0,x1,z1 --cell 1|2|4 --out file.bin` reuses the core’s pixel-centred four-sample filter, land-only Gaussian and Uint16 encoding. Rectangles use inclusive world coordinates with a maximum side of 2,048 m. `--check` verifies contributing GeoTIFF hashes against the raw manifest and regenerates the output for byte comparison. The source names, SHA-256, missing sample count and NAVD88-metre datum are in the SFB1 header. Missing bare-earth samples are filled at the core water level; check for inland gaps before using a coastal patch.

At Vista Point the `CA_NoCal_Wildfires_B5b_QL1_2018` x54y419 tile (published 2020-01-14) supplies bare earth missing from `CA_SanFrancisco_B23`. Its non-QL1 neighbour from the same tile index (`CA_NoCAL_Wildfires_B5b_2018`, published 2020-03-18) fills some missing coastal samples at Fort Point. All three product metadata records specify public domain, NAVD88 metres and NAD83 UTM; see [SF](https://prd-tnm.s3.amazonaws.com/StagedProducts/Elevation/1m/Projects/CA_SanFrancisco_B23/metadata/USGS_1M_10_x54y419_CA_SanFrancisco_B23.xml) and [Marin QL1](https://prd-tnm.s3.amazonaws.com/StagedProducts/Elevation/1m/Projects/CA_NoCal_Wildfires_B5b_QL1_2018/metadata/USGS_1m_x54y419_CA_NoCal_Wildfires_B5b_QL1_2018.xml). On the outer coast the patch cutter uses the existing 4 m regional water mask to normalize mapped water below 5 m to the common bay level, retaining dry land and upland reservoirs. Where used, the patch header records the mask SHA-256, its OpenStreetMap attribution and ODbL terms. `missingLand` flags missing raw samples on mapped regional land.

DataSF source: City and County of San Francisco. `tools/fetch-geodata.mjs --box city --only datasf` queries intersecting features, retains their full source geometry, orders by row ID and checks counts against the server. The street-tree and curb-ramp inventories use bounded latitude and longitude instead. Each feature occupies one line of the resulting FeatureCollection so offline processing can stream one feature at a time. `--datasets streets,curbs` selects named tables; `--verify` checks every local source hash. OpenStreetMap inputs are unchanged. Fields and licences of the additional datasets (metadata: `https://data.sf.gov/api/views/<id>.json`):

| Dataset | ID | Column | Licence | Fields of interest |
|---|---|---|---|---|
| Parcels – Active and Retired | `acdm-wktn` | `shape` | PDDL | `active=true`, `mapblklot`, `blklot`, `zoning_code`, `zoning_district`; polygon edges are lot boundaries |
| Assessor Historical Secured Property Tax Rolls | `wv5m-vpq2` | `the_geom` | PDDL | Architectural subset of closed roll 2025: `parcel_number`, `year_property_built`, `use_code`, `use_definition`, `number_of_stories`, `lot_frontage`, `lot_depth`; multiple assessments may refer to one building |
| Speed Limits per Street Segment | `3t7b-gebn` | `shape` | PDDL | `cnn`, `speedlimit`, `status`, `schoolzone_limit` |
| Parking Meters | `8vzz-qzz9` | `shape` | PDDL | `active_meter_flag`, `on_offstreet_type`, `street_seg_ctrln_id`, `cap_color`, `orientation` |
| Parking regulations (except non-metered color curb) | `hi6h-neyh` | `shape` | PDDL | `regulation`, `days`, `hours`, `rpparea1`, `conflict` |
| Curb Ramps | `ch9w-7kih` | `latitude,longitude` (`location` is a legacy Socrata location column) | PDDL | `crexist`, `cnn`, `curbreturnloc`, `positiononreturn`, `sloperangeid`, condition flags |
| Analysis Neighborhoods | `j2bu-swwd` | `the_geom` | PDDL | `nhood`; polygon holes retained |
| Zoning Map – Zoning Districts | `3i4a-hu95` | `the_geom` | PDDL | `zoning`, `districtna`, `zoning_sim`, `gen` |

The existing Land Use table has parcel/group geometry and use/floor-space fields (`resunits`, `retail`, `pdr`, `mips`, `mapblklot`), but no year-built column. Curbs and Islands contains **linework**; `tools/geo-curbs.mjs` closes and traces it into block/island polygons. Muni Simple Routes describes transit service paths, not the position or installation of overhead wires.
# Twin Peaks detailed terrain

`data/patches/twin-peaks.bin` is a 2 m cut from USGS 3DEP `CA_SanFrancisco_B23`, tile `USGS_1M_10_x54y418_CA_SanFrancisco_B23.tif` (public domain; NAD83 UTM zone 10N, NAVD88 metres). Source SHA-256 `ff3afb13eb3bc64996aa3318825efef82b34ead35ad4c8342b7136e04ca4d07f`. Verify with `node tools/dem-patch.mjs --rect -4416,3504,-3696,4464 --cell 2 --out data/patches/twin-peaks.bin --check`. Expected binary SHA-256 `00e0f2ac2f0f8d0cc219534cb2df83676ce9b47ab1f6699b7debc249abe7c6f5`. Full uses a 16 m blended perimeter where it meets the existing regional terrain. Light does not fetch this file.

`tools/build-twin-peaks-lines.mjs --check` verifies the local excerpt from DataSF streets (CNN 12768000, 12770000, 12771000, 12773000, 3996000) and kerbs (object IDs 5636–5638). The kerb curves are simplified to 22 cm. The three open kerb lines show the edges and openings of the lookout; links between their ends and the bay striping are inferred. The eastern branches are traced against the elevation model and photographs.
### Christmas Tree Point service island

`js/sf-twin-peaks-compound.js` carries four exterior rings from the same DataSF SF16 building-footprint download as the regional houses. Source building IDs are printed beside each ring. Coordinates use `tools/frame.json` and are rounded to 1 cm. The reddish service roof, separate antenna pads, fenced yard and two local masts follow photo 022 (2018) and ground photographs 021/028/034. Their heights and finishes are estimates. The 309.19 m first return in the footprint data is an elevation. Kerbs 5636–5638 and the local 2 m terrain constrain the parking margins; the striping itself is inferred.
