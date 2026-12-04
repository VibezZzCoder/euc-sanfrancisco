# Binary data formats

Retained public format/provenance notes from `unable12/slop-sanfrancisco`
`bdd5d37ed5f5cbb93402e677044f49e498b267e2` (original path `docs/formats.md`). Phase 5's
`terrain-region.bin` is historical only and has been removed from this fork; active regional data is `data/region/`.
The old URL remains inert metadata in generated `GEO.data.region`; the loader fetches only the three core entries
and the tiled region. This cleanup does not hand-edit generated geography or alter its reproducibility tools.
Historical bilinear/drawing descriptions below do not replace the current EUC support adapter's contract.

All binary outputs of the pipeline use one container, written by `writeBin` and read by `readBin` in `tools/geo-terrain.mjs`
(runtime reader: `js/data-loader.js`, P1.12):

| Bytes | Content |
|---|---|
| 0–3 | ASCII magic `SFB1` |
| 4–7 | uint32 little-endian `N`: byte length of the JSON header, padded with spaces to a multiple of 4 |
| 8 … 8+N | UTF-8 JSON header |
| 8+N … end | payload (typed arrays, little-endian, 4-byte aligned) |

**Delivery:** the game ships each runtime `X.bin` only as `X.bin.gz`, a lossless gzip copy of exactly those committed
bytes (`tools/compress-data.mjs`; `--check` verifies exact inflation). Generated URLs still name `X.bin`; the loader
fetches `X.bin.gz` and inflates it with `DecompressionStream` unless the host already decoded it (gzip-magic sniff).

## `data/street-surfaces.bin`: core street edges (`sf-street-surfaces`, version 1)

`street-surfaces.bin` contains SFB1 header fields `runs` (triples: start index in the original core mask,
length, material class), `lawns` (inset lawn outlines indexed by original curb island), `verges` (Mission
Bay sidewalk outlines), and `pinched` (road link indices with a building face within 2.7 m). Derived from
the committed DataSF street, curb and park geometry. Rebuild or verify with `python tools/build-core-street-surfaces.py
[--check]` (NumPy, Pillow and Shapely 2). The 4.2 m park-side walk and 2.4 m Mission Bay verges are
estimates; the underlying terrain and its heights are unchanged.

The payload is little-endian signed 16-bit triples: meter X and Z in decimetres,
then yaw in degrees. Source: [SFMTA parking meters, DataSF 8vzz-qzz9](https://data.sfgov.org/d/8vzz-qzz9),
PDDL, snapshot 2026-11-07. Pass the offline GeoJSON with `--meters PATH`.
The bake uses active (`M`) on-street single-space posts only, matches their street names,
rejects alley, narrow-road and junction sites, fits the points to the game's curb
outline, and samples the resulting sites at a minimum spacing of 10 m.

## `data/terrain-<box>.bin`: height field (`format: "sf-terrain"`, version 1)

**Header fields**

| Field | Meaning |
|---|---|
| `cell` | Grid spacing in metres (2) |
| `originX`, `originZ` | World position of sample (0, 0) |
| `w`, `h` | Sample counts along x and z |
| `minH`, `scale` | Height (m NAVD88) = `minH + value * scale` |
| `waterLevel` | Hydro-flattened bay surface (m) |
| `box` | Box name |
| `source` | DEM tiles |

**Payload.** Uint16, `w * h` values, row-major. Row `j` is world z = `originZ + j * cell`, column `i` is world x = `originX + i * cell`.

Samples are point values at those positions; interpolate bilinearly. Water cells hold exactly `waterLevel` (within quantisation).

### `data/terrain-region.bin` (P5.1, PLAN P5-1)
The same format over the `landmarks` box at `cell` 16 m: the DEM's 8 m overview (image 3 of each `CA_SanFrancisco_B23`
tile) sampled bilinearly; off the tiles, nodata or at/under 0 m NAVD88 (the bay, hydro-flattened at different levels):
`waterLevel`. `box` is `landmarks`; `source` names the tiles. Loaded by `js/data-loader.js` as a `Terrain` patch
(`heightAt` outside the core's data) and drawn by `js/sf-ground.js` as interim ground until phase 6.

## `js/sf-geodata.js` landmark fields (P5.1)
`GEO.landmarks[name]` keeps NYC's `{ x, z, w, d, h, levels, area, ring, kind }`; the modelled sites
(`tools/geo-landmarks.mjs` `SITES`) add `base` and `groundTop` (lowest and highest 1 m DEM ground under the outline,
m NAVD88), `topH` (OSM `height`), `ele` (OSM), `slug`, `tier`, `src` (`core`, `named` or `named point`), `inCore`, and
where present `parts` (OSM building parts: `rings` (flat, first outer), `min`, `h`, `colour`, `roof`, `roofH`,
`roofColour`, `desc`), `field` (a ballpark's pitch ring), `buildings` (OSM buildings on the site: `ring`, `h`, `colour`,
`roof`, `name`) and `detail` (a finer DEM patch: `x0, z0, step, nx, nz, h` in decimetres). `GEO.bridges.goldenGate` and
`.bayBridge`: `towers` (`c`, `top`, `parts`), `supports` (`c`, `ring`, `h`, `name`, `support`), `decks` (`layer`, `pts`);
heights in metres over the water.

## `data/buildings-<box>.bin`: building footprints (`format: "sf-buildings"`, version 3)

**Header fields:** `count`, `fields` (`base, roof, peak, ringStart, ringCount, theta, massStart, massCount, shops, type,
palette, bays, garage, era, frontW, row, storeyH, stories, facade, podium`), `tableFloats`, `vertexFloats`, `massFields`
(`cx, cz, w, d`), `massFloats`, and the code names `types`, `palettes`, `eras`, `facades`. Version 2 (P2.5) added
`theta` to `shops` and the masses; version 3 (P4.1) the class fields after `shops`. Read fields by `fields.length`, not
a fixed record size.

**Payload.** Float32:
- first `tableFloats` values: `count` records of `fields.length` floats each;
  - `base`: lowest bare-earth ground under the footprint, m NAVD88;
  - `roof`: median first-return elevation, the main roof, m NAVD88;
  - `peak`: highest first return, m NAVD88;
  - `ringStart`: index of the first vertex in the pool;
  - `ringCount`: number of vertices;
  - `theta`: the building's turn about +y (three.js rotation; its dominant edge direction is -theta in the world);
  - `massStart`, `massCount`: its rectangles in the mass pool (`massCount` 0: drawn as its outline, the rectangles cover
    under 90% of it);
  - `shops`: 1 when its land-use parcel (DataSF Land Use, by block-lot, else the parcel under its centroid) has retail floor space;
  - `type`: index into `types` (`shed, rowhouse, flats, apartment, office-low, warehouse, midrise, tower, civic,
    landmark`; rules in `tools/building-rules.json`, report in `docs/reports/building-types-<box>.md`);
  - `palette`: palette set by neighbourhood (index into `palettes`; colours in `js/sf-style.js`);
  - `bays`: bay windows on the front (row houses and flats `floor(frontW / 3.5)` up to 2; apartments `floor(frontW / 7)` up to 4);
  - `garage`: 1 for a row house or flats whose ground drops more than 0.6 m along its front;
  - `era`: index into `eras` (from the Tall Building Inventory's completion date where joined, else by type: a rule, not data);
  - `frontW`: metres of wall looking onto the road (the widest facing), 0 when no wall does within 12 m;
  - `row`: buildings in its row (joined by shared walls of 3 m or more);
  - `storeyH`, `stories`, `facade`, `podium`: Tall Building Inventory storey height (m, 0 unknown), storeys above grade,
    facade code (index into `facades`), tower/base plan area ratio (0 unknown);
- then the vertex pool of `vertexFloats` values, as `x, z` pairs in world metres. Rings have negative `ringArea()` (NYC convention);
- then the mass pool of `massFloats` values: per rectangle its centre `cx, cz` and size `w` (along local x) and `d`
  (along local z), turned by its building's `theta` (`tools/rect-cover.mjs`).

## `data/groundmask-<box>.bin`: ground classes (`format: "sf-groundmask"`, version 1)

**Header fields:** `cell` (1 m), `originX`, `originZ` (world position of the corner of cell (0, 0)), `w`, `h`, `classes`
(names by value: `asphalt, sidewalk, lawn, sand, rock, waterEdge`).

**Payload.** Uint8, `w * h` values, row-major. Cell `(i, j)` covers x in `[originX + i * cell, originX + (i + 1) * cell)` and
z likewise. Written by `tools/geo-groundmask.mjs`; sampled with nearest filtering by the terrain material (`js/terrain-mesh.js`).

## Phase 6: `data/region/`

`manifest.json` version 1 lists all assets, grid bounds, source DEM filenames, building exclusions/counts,
mask classes, trees, ferry polylines, cargo scenery anchors and the shared water datum. World axes and metres
are the same as the core. Tiles load with at most eight concurrent requests.

| Asset | Payload | Interpretation |
|---|---|---|
| `city-<x>-<z>.bin` | Uint16, row-major | `sf-terrain`, 8 m cells, 1 km tiles, 126×126 samples including shared edges |
| `horizon-<x>-<z>.bin` | Uint16, row-major | `sf-terrain`, 32 m cells, 4 km tiles, 126×126 samples |
| `buildings-<x>-<z>.bin` | Int32, seven values per box | local x, local z, base, roof, width, depth, yaw; header origin and scales convert to world metres/radians |
| `groundmask.bin` | Uint32 runs | high 24 bits = run length; low 8 bits = class index; row-major R8 mask at 4 m |
| `trees.bin` | Float32, four values per tree | world x, ground elevation, world z, estimated height |
| `roads.bin` | Float32, four values per segment | world ax, az, bx, bz from DataSF centrelines; runtime drapes estimated dashed paint on the regional terrain |

Terrain height = `-100 + q * 0.05` metres NAVD88. Omitted tiles are entirely water and reconstruct at
`manifest.waterLevel`. City terrain takes precedence over horizon terrain; the core and fine landmark
patches retain their existing priority. Coastlines classify water before quantization.

Building scales are `[0.1,0.1,0.1,0.1,0.1,0.1,0.0001]`; x/z origins are 1,200 m cell origins.
Core-touching boxes are excluded with a 60 m safety margin, as are modelled landmark centres and tiny masses.
The source snapshot still contains all 177,023 footprints; exclusions are counted, not silently lost.

Mask classes: urban, asphalt, park, sand, rock, forest, cemetery, industrial, water (indices 0–8).
Headers include class counts and measured/fallback road-width segment counts. Runtime rejects invalid runs
and incomplete coverage. The inherited development server compressed binary responses; the replacement loopback
preview streams files with no-store headers. Compression is a host setting, not part of this binary format.

Regenerate with `node --max-old-space-size=8192 tools/geo-region.mjs`; source fetch commands are in
[data-sources.md](data-sources.md). The 366 outputs total 18.16 MB; the largest is 2.48 MB. A repeat build was byte-identical.
The old `data/terrain-region.bin` is reproducible from the retained Phase 5 tools but is no longer retained or packaged;
the runtime no longer loads it. Removing it saves source/package bytes, not active startup transfer or live memory.
## Light terrain package (local tier, 2026-11-10)

`data/light-terrain.bin` is an SFB1 header plus aligned typed arrays, delivered as its lossless `.bin.gz` copy.
`tools/build-light-terrain.mjs` derives it solely from existing committed runtime data; it performs no geographic
downloads/regeneration. `--check` verifies output bytes and `provenance/light-terrain.json` source/output SHA-256s.
The source geographic attribution and ODbL terms remain in `NOTICE.md` and `provenance/data-sources.md`.

The `sf-light-terrain` version1 header describes a byte-offset/length layout for Float32 native8m city heights,
Float32 visual-only256m horizon heights, a bounded Float32 subset of source road segments for Yerba Buena's existing
arrival consumer, and the exact original4m ground classes encoded per row (Uint32 row offsets, Uint16 exclusive
column ends, Uint8 class values). Core data stays separate. The horizon is never installed as physical support.
The runtime validates grid dimensions, layout ownership, row coverage/class ranges and metadata before installation.

### Regional house kit (Full world)

`data/region/house-fronts.bin` is an SFB1 companion to the committed regional building boxes, in exactly `manifest.buildings.files` / record order. Width, depth, yaw, lowest ground and median roof already live in those boxes. Version 3 has a fixed 24-byte record per original box, followed by a packed table of frontage units:

|Offset|Field|
|---|---|
|0–3|Four bytes: neighbourhood (1-based `PLACE_DATA.neighborhoods`, 0 outside), facade family, inferred street side (+z, +x, −z, −x in original box coordinates), corner side (0 none, 1 right, 3 left)|
|4–11|Four signed little-endian int16 ground heights in decimetres relative to source base, in street-facing order: rear left/right, front left/right. These sample the regional USGS terrain.|
|12–19|Four unsigned little-endian int16s: assessor construction year, lot width in centimetres (zero if unavailable or outside 3.5–24 m), peak above median in decimetres, stable palette seed. Zero year means unknown.|
|20–23|Little-endian uint32 index into the four-byte unit table. Primary units in face order, then units on the adjacent street face if present.|

Each unit holds two little-endian words. Low 13 bits give the door and garage threshold respectively (2 cm ticks, biased by 1024, relative to the drawn foundation). Door bit 15 marks an exposed unit and bits 13–14 are the low two shop-label bits; garage bits 15, 14, 13 indicate mirrored ground layout, reserved lettering, and the third label bit. A closed unit uses the side/rear panels (window openings only). The two axes sample the near DEM triangle separately via `entranceGroundAt(x,z)` in the baker; horizontal sills step at the unit boundary. The original source ordinal is allocated before any exclusion; never index these tables with a surviving instance index. Pure cultural/institutional/educational use (positive `cie` and no residential units, retail, PDR, MIPS, visitor or medical use) selects the civic family. Its label does not identify a particular institution.

**Integration:** pass `loadHouseCity(fetchBin, city.loadSFRegion, [mastRule, peakRule])` at the Full call in `js/main.js`. Each synchronous predicate receives `{sourceOrdinal,x,z,w,d,rot,base,height,corners}` (`corners`: four `{x,z}` world positions in perimeter order; metres and radians). `loadSFRegion` calls `decodeBuildingTiles` before any omission. Returning true skips the tuple for both the mesh and registered physics. The source arrays are immutable. Do not compact them again in either site module. In `tools/build-house-fronts.mjs`, `entranceGroundAt(x,z)` is the single ground-height seam: prefer the street owner's sidewalk surface if it covers this projected point, otherwise retain the near DEM triangle. Rebake the kit after integrating that surface.

`house-quads.bin` contains sparse 12-byte records: uint32 ordinal, then four XY pairs (signed int8 from −127 to 127, scaled by half the local box width and depth). These surveyed, tapered quadrilaterals have registered prisms, the same centimetre-rounded corner offsets as the drawn near wall, and a 200–360 m transition to the original box. Only surveyed quadrilaterals with unambiguous matching base/roof and box extents, no holes and 75–94% box coverage enter this set. Other footprints retain the source box decomposition; a complex or perforated building is not reconstructed from its parcel.

`tools/build-house-fronts.mjs` streams the seven DataSF layers below (snapshot 2026-11-28) from `data/raw/datasf` or `$GEO_RAW/datasf`; `--check` verifies both outputs and their gzips byte-for-byte. Land use is spatially joined at the box centre, choosing the smallest containing record. The assessment key is the footprint's `mblr` without `SF`, falling back to the containing parcel's `blklot`/`mapblklot`; leading zeroes are significant. Conflicting nonzero years on a key are unknown. Commercial use and construction date are evidence for a family, not a survey of an individual shop or style. Frontage is the chord through the lot measured across the wall, not an inferred driveway.

Rebuild and verify from this checkout:

```sh
node tools/build-house-fronts.mjs --write --check
```

`--write --check` computes the output once, writes both binaries and their gzips and checks
that the installed bytes equal those computed. `--check` alone independently recomputes all four
and rejects stale files without writing. The fronts header’s `inputSHA256` hashes sorted logical
path / SHA-256 pairs: the seven raw GeoJSON byte streams, regional manifest, all regional building
and city height tiles, region mask, `js/sf-places.js`, `tools/frame.json`, `tools/geo-base.mjs` and
the baker itself. It has no expiry time: validity ends when an input changes. At the sidewalk
merge, load the street surface files via the baker’s `read(relativePath)` and fingerprint any
additional imported height helper in the dependency list. The bake cannot detect inputs that
are used outside those paths. The facade atlas is generated separately and is not a sidewalk input.

|DataSF resource|SHA-256 of streamed city GeoJSON|
|---|---|
|[Named streets](https://data.sf.gov/d/3psu-pn9h)|`c5751123a393ae2ec06b9364341079a02072e70be8f58d3c56c1cc90162c2c0a`|
|[Kerb lines](https://data.sf.gov/d/emxt-b6yg)|`4277081e7fad15cbdd74f0b07a5e3c87946b3b0a83b30312ef9695df543fd7a1`|
|[Land use](https://data.sf.gov/d/c5ge-t6pj)|`4bffda13fad988b4bbb71527c0b6955fe2e185490c1af21d7a191538de7c73f2`|
|[Building footprints](https://data.sf.gov/d/ynuv-fyni)|`76b8d992e98975e930f7db4e39e3665c32fac20a8ab5eae94057f94253d64837`|
|[Analysis neighbourhoods](https://data.sf.gov/d/j2bu-swwd)|`cfb7e11f2042b0a01efdceafa3e754c8a6b7521063cd3bac342a64ac5947c1d5`|
|[Active parcels](https://data.sf.gov/d/acdm-wktn)|`28606ee0278f22664bec1d56fee600c9370bc26ac6edf5e531a167cf79210567`|
|[2025 closed assessor roll](https://data.sf.gov/d/wv5m-vpq2)|`41b80c5747ab1d9a5125a1ef2d90277008531a38137d3a62006b8b4f1e8cfe2d`|

`house-atlas.bin` is a 1024² RGBA8 linear mask, painted by `tools/build-house-atlas.py` (Pillow; `--check` regenerates and compares). Channels mix wall paint, secondary trim, window glazing and neutral masonry. Each 128² tile depicts an upper or ground storey. The authored art is original; no photographic imagery is shipped. All three files use the standard `.bin.gz` delivery path. Light world loads none of them.

### Street integration switch (off in the merged housing candidate)

`js/sf-house-street-config.js::useHouseSidewalks` is shared by the Full loader and the baker.
After the outer streets merge, set it to `true` and run the frontage command above. Full resolves
`streets.bin` once before building filtering predicates; the streets constructor must reuse the
returned `houseStreetGraph`. Only surviving source ordinals in its `walkBuildings` set register a
walk face. Peaks and the graph’s `excludedBuildings` use the same predicate hook. Leave the Light
loader alone. No street graph is requested, and no sidewalk datum has been baked, with the switch off.

The bake fingerprints the switch/Peaks exclusion list and its sidewalk helper. When switched on it
also fingerprints the actual street graph (including both ID lists), both fine elevation grids, the
core and Twin Peaks DEM, core ground mask, native sampler, draping and street/site inputs. The
unbound layer registers walk faces, Twin Peaks ownership and the core rim sampler before any tile
is queried. An exposed axis probes outwards by 2, 12, then 32 cm for a sidewalk before falling back
to the sampler at the face. The integration pass must still compare the resulting heights against the
running streets build and review the long doorless rows using its actual sidewalk side.
