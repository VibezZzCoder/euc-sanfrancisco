# Regional street sections

`GEO_RAW=<raw-directory> node tools/build-region-streets.mjs [--check]` reads local
DataSF centreline, curb/island, curb-ramp, sidewalk width, stop and signal exports (`datasf/*-city.geojson`,
one GeoJSON feature per line). It also reads the committed regional road lines and building
boxes. There is no network step. `--check` compares both the raw SFB1 and gzip bytes.

Links follow active public street, island, park, pedestrian and public right-of-way layers (excluding
named stairs, structures typed RAMP or TUNL, and freeways). The public street and endpoint CNN identifiers distinguish true junctions from
crossings and intermediate bend points. Names, street classes and one-way direction come from
the centreline. Stop headings and signal nodes follow the joins used downtown. A missing
control is not evidence that an intersection has no control. Crosswalk patterns are illustrative.

The primary width is the median valid pair of measured cross-sections at 25%, 50% and 75%
of each simplified chord. Rays intersect the actual surveyed curb/island segments, simplified
to 10 cm tolerance. Left and right distances are independent. These sections approximate
junctions. Across the retained network the bake samples
actual closed curb/island rings at 2 m. Their signed distances replace the fitted corner inside
a 48 m square; the edge blends across 6 m. An unclosed nearest ring leaves the fallback in
place. Across the Hayes/Fell west seam the overlay ends at the downtown blocks' clipped west
edge (x = −2523 m); the native 2 m core and collar own the grade on both sides of the join.
Where both sides cannot be matched,
the street class supplies a width (5.5 m on pedestrian/UPROW links; otherwise
9, 12, 16 or 21 m). Walk widths come from `sidewalk_f` in feet, by CNN and side
(or `Both`); an unmeasured walk is 1.5–2.7 m depending on box clearance.
The building boxes do not override surveyed widths or erase streets. Kerb
lifts (15 cm nominal), ramp dimensions and garage dips are estimates. Ramp
locations use the reported intersection CNN and `curbreturnloc` quadrant (`crexist=1`), intersected with the actual street kerb at each crossing. Inventory GeoJSON coordinates are junction centres. Only quantized locations spanning at least 1.2 m of kerb are used. Grade is a
separate terrain input. Street side, direction, usable widths and junctions can
guide placement of future street life. This bake includes no measured lamp
side, station, spacing or ownership.

`data/region/streets.bin` version 4: Float32 world `[x,z]` node pairs, then 24 bytes per
link, little endian. Offsets: 0/2 Uint16 end indices; 4 Uint32 street CNN; 8 Uint16 name index;
10 Int8 direction (positive A→B); 11 Uint8 class; 12/14 Uint16 negative/positive kerb distance
in centimetres; 16/18 corresponding outer walk distances; 20 paint width class; 21 control
(bits 0–1 at A, 2–3 at B: 1 stop, 2 signal); 22 source bits (1 surveyed kerbs, 2/4 reported
walk widths; bit 3 identifies a narrow non-vehicle path); 23 reserved. Positive side is `(-uz,ux)` in the oriented link frame. Names
are in the header. The next `corners.length × 625` signed bytes store 25×25 row-major
distances in eighths of a metre, positive inside the block, −128 unknown. The corner origins
are in `header.corners`. Finally `header.ramps` little-endian int16 `[x,z]` pairs
give ramp positions in half metres. `excludedBuildings` and `walkBuildings` index the original manifest-order building records. Visible instances and collision skip the same `excludedBuildings`; neither source array is compacted. The reason per exclusion is in `street-building-exclusions.json`. A surviving facade clips both the walk and carriageway.

Vehicle-access links retain a 2.4 m strip. Only class-zero `UPROW` and
`STREETS_PEDESTRI` links under 6 m kerb-to-kerb are 1.2 m paved paths. Classes
used by vehicles keep the wider minimum even on narrow streets. Where kerbs
are unsurveyed, the recorded class estimate supplies their width. No path
is flattened; render and wheel use the same ground facets. Vehicle exclusions
for a whole carriageway or an individually impassable box require over 3 m of
longitudinal overlap. A remaining pinch of either class excludes one source
box, by greatest lateral intrusion at that cross-section; the audit includes
its original ordinal, CNN, station, retained ordinals and before/after gap.
Counts are per distinct regional building, not per tile or observation.

For each longitudinal cell the bake projects the clipped box polygons onto
the transverse axis, rounds clear gaps inward to centimetres, and joins only
gaps sharing a full-width interval at their boundary. Each fitted strip is
linear between its end sections and therefore stays in this cell's free gap.
Tapers are bounded by those same gaps. Vehicle widening and narrowing use a five-metre taper; paths retain their original ten-metre transition. `crossings` stores the distance in centimetres from each end to its crossing centre. Negative distances reserve the tested station for diagnostics but suppress incomplete crossing markings. Ramp centres at surveyed junctions are inferred from the modeled walk returns; they are not independently surveyed point coordinates. `pinches` stores the paired centimetre
offsets; ordinary sections use the nominal width without a profile. No valid
chain fails the bake silently. This is a fit to mapped boxes, not a survey of
actual facade condition or demolition. Endpoint indices are build-local; use CNN
and projection for external joins. The bake checks which end of each digitized
line meets its neighbors before assigning from/to CNNs and one-way direction.
See `data-sources.md` for licences.

Authored sites can supersede baked geometry locally without rebaking or changing
CNN identities. Register on the Full `data.streets.registry` after loading data
and before `buildSFRegion` (or before the first tile call for an offline bake):

* `registerStreetSite({id,polygon,heightAt,ends})`: simple `[x,z]` footprint,
  either winding, or `polygons` for a union of simple rings. The footprint must
  cover the whole authored right of way, including sidewalks; at each mouth the
  boundary crosses both road edges perpendicular to the declared heading.
  `ends` entries are `{x,z,width,heading}`: metres, absolute world coordinates,
  full roadway width, heading in radians from +Z toward +X **out of the site**.
  `heightAt` supplies the finished absolute road surface across that station.
* `registerStreetGround({id,x0,z0,x1,z1,step,heightAt})`: inclusive extent of
  the rideable ground field, world-grid spacing 1, 2, 4 or 8 m, absolute terrain
  height. Register the same source installed in the host terrain. Last registered
  source takes precedence on overlap. Only local height samples cross threads.
* Registration is per world and closes before legacy paint, trees or tiles are
  built. Light never imports the street registry. A site changes no map CNNs.

### Centreline length ledger

The local source contains 2,024.85 km of polylines (length in the game
projection before simplification). The following are mutually exclusive
dispositions; a crossing contributes only its interior portion to downtown.

| Disposition | km |
|---|---:|
| Regional sections with surveyed kerbs | 1,280.346 |
| Regional sections using class-default kerbs | 236.389 |
| Inside the pre-existing downtown kerb raster | 317.090 |
| RAMP/TUNL structures (no at-grade overlay) | 7.309 |
| Freeway layer | 103.412 |
| Private streets / private parking | 34.058 / 1.238 |
| Paper streets / paper freeways / paper water | 8.525 / 17.558 / 18.700 |
| Pseudo links | 0.217 |
| Difference between raw and simplified line lengths | 0.003 |

The overlay adds 453.901 km relative to the 1,062.833 km graph. No street is
rejected for building overlap or missing survey width. Counts describe
centreline coverage, not clearance of building boxes or a ride test of every
metre. A downtown classification is geographic ownership; it does not certify
that every individual downtown path has a matching drawn kerb.

Reinstated CNN lengths (metres, prior graph versus current):

| Street | CNN | Before (m) | Now (m) |
|---|---:|---:|---:|
| CORONA ST | 13798000 | 0.0 | 93.7 |
| WRIGHT LOOP | 19927000 | 0.0 | 403.7 |
| RAMSEL CT | 19662000 | 0.0 | 95.3 |
| EL POLIN LOOP | 15062000 | 0.0 | 214.0 |
| UPPER TER | 13018002 | 0.0 | 148.2 |
| UNNAMED 080 | 12965000 | 0.0 | 100.3 |
| TUNNEL AVE | 12712000 | 0.0 | 121.4 |
| TUNNEL AVE | 12713000 | 0.0 | 109.9 |
| TUNNEL AVE | 12714000 | 0.0 | 164.2 |
| TUNNEL AVE | 12715001 | 0.0 | 106.9 |
| TUNNEL AVE | 12715002 | 0.0 | 28.0 |
| EDGEHILL WAY | 5082000 | 0.0 | 365.7 |
| CONSERVATORY ACCESS RD | 4358000 | 0.0 | 139.7 |
| CHRISTMAS TREE POINT RD | 3996000 | 0.0 | 326.4 |

Two Full-only survey patches use the USGS 1 m bare-earth source and world frame from
`tools/dem-patch.mjs` (data worktree). Regenerate with `--cell 4 --rect -3008,1216,-2624,1728`
for `data/region/streets-alamo.bin` and `--cell 4 --rect -8576,3584,-8064,4096` for
`data/region/streets-sunset.bin`; add `--check` to verify. The native SFB1 headers include
the source raster names and hashes. Both rectangles end on street tile boundaries. A 16 m
margin blends to the original 8 m facets, whose edge vertices remain authoritative. The
sidewalk, stripe and base meshes all sample the same selected grade. This is not a surveyed
kerb height. These small trial patches load at startup; citywide 4 m terrain does not.

## Distant markings

For the distant view, `street-paint.bin` identifies 102,634 replaceable original paint
pieces (at most 16 m each). A set bit means the midpoint lies along a parallel fitted
street. The 7×7 live tile map hides these older marks only where replacement markings
have been published. Other roads retain the original estimate.

## Tree placement in the Full street world

`node tools/build-street-trees.mjs [--check]` runs offline using the committed street graph,
regional building boxes, neighborhood polygons and original tree inventory. The latter already
contains 109,192 DataSF positions plus 4,282 estimated park/forest trees; replacing it with the
raw 138,900-point inventory would also reintroduce downtown's separately drawn trees. Species
are still rendering estimates. Corrected positions are inferred planting sites, not a survey
of tree pits: clear the rendered carriageway, corners, ramps, lowered driveways, building
boxes and rear sidewalk edge, then select the nearest free kerb-side site tested at 1 m stations
within 24 m on an adjoining graph chord. Prefer existing safe trees. Keep 6 m between street
trees; drop one if no qualifying site is available. For comparison, 46,437 successive
inventory-tree gaps on the same side of measured mid-block sections have a median of
7.95 m (quartiles 5.46 / 13.86 m; projected along the chord, gaps ≤1 m excluded).
Six metres is a placement floor within this observed range, not a city planting ordinance.

`street-trees.bin` is SFB1 with sorted int32 triples: original tree index, x and z in cm;
`x = 0x7fffffff` means omission. The header gives the counts by original DataSF analysis
neighborhood. In Full only, apply once to the common tree buffer before generating visible
trees or trunk prisms. `tests/street-tree-clearance.test.mjs` checks physical trunk radii
against the final road and paint triangles, including triangles in adjacent tiles.
