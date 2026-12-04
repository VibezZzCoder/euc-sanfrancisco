# Pacific edge

`data/patches/ocean-highway.bin` contains the two Great Highway carriageway centrelines
from Point Lobos Avenue to Sloat Boulevard and the adjoining Point Lobos approach.
Source: City and County of San Francisco, DataSF Street Centerlines (`3psu-pn9h`),
the local `streets-city.geojson` snapshot identified in `data/raw/MANIFEST.json`.
Coordinates are projected into `tools/frame.json` and rounded to centimetres.
The Upper Great Highway uses CNNs 6431101/201 through 6436101/201; the lower,
residential Great Highway and the roads south of Sloat are separate streets.
The rendered widths, seawall profile, windmill and Cliff House dimensions are
interpretations, not surveyed construction plans.

The Dutch Windmill stands at the DataSF 2010 footprint (`area_id` 15555;
minimum ground 8.43 m, measured peak 44.11 m). It replaces the residential
proxy with source ordinal 138316. The garden's map pin is about 32 m north
of the mill itself.

Regenerate with `python3 tools/build-ocean-highway.py`; add `--check` to compare
both the binary and its gzip transport. No download occurs.

The headland rides and is drawn on the native 8 m regional grid (USGS B23 bare-earth
lidar, NAVD88 metres) like the rest of the coast. The first round's 4 m cliff patch
(`data/patches/ocean-cliff.bin`) was retired in round 2: it forced the neighbouring
regional terrain to its finest level and cost 11,400 triangles from 700 m away. A finer
patch can be regenerated without a download:
`node tools/dem-patch.mjs --rect -9984,800,-9728,1280 --cell 4 --out <file>`. The
committed regional shoreline includes © OpenStreetMap contributors, ODbL; see `NOTICE.md`.
No photograph is shipped. Reference studies include *Golden Gate Park Dutch
Windmill, San Francisco* by Junipercypress (CC BY-SA 4.0), *Cliff House from Ocean
Beach crop* by Brocken Inaglory (CC BY-SA 3.0), and the U.S. Army Corps of
Engineers' Ocean Beach aerial by Robert Campbell.

The road long profile is measured at 2 m z stations from the local B23 tiles,
using the mean of the two surveyed carriageway centres. Rebuild the source
with `node tools/ocean-road-profile.mjs`; `--check` verifies it.

`data/patches/ocean-ground.bin` (format `sf-ocean-ground`, version 3) holds only
millimetre corrections to native 8 m regional vertices, shared by the riding and
drawing systems on Full and Light, and the seven mouth records. Rebuild with
`python3 tools/build-ocean-ground.py` (`--check` compares the binary and its gzip;
`--report FILE` lists the places a limit could not be met). It runs in two stages:

1. Seed: `tools/fit-ocean-ground.py` (NumPy, SciPy) smooths the long profile over
   18 m, fits the shelf, slopes the beach to the committed shoreline and applies the
   first round's author controls (`ocean-shelf-controls.npz`, checked by SHA-256 in
   `tools/ocean_shelf_controls.py`). Its result is used only as the target heights.
2. Fit: `tools/ocean_fit.py` solves one linear programme (SciPy HiGHS) over the shared
   grid: carriageway 10 % along / 4 % across; every triangle a paved walk touches
   (inland greenway, the single crossings' sidewalks, the crossing connectors and the
   walk at the esplanade slab's inland edge) 8 % / 3 %; mouth aprons 10 % along and
   3 % across with at most 3 points per metre of facet-gradient change (4 at Point
   Lobos); sand and banks no steeper than the original slope plus 15 points; under the
   esplanade slab the ground keeps 15 mm below it and rises inland by 1 % across its
   edge; behind the seawall it stays below the seats' staircase and each flight's treads
   at every point where those lines cross a facet edge. Street-owned vertices (every
   vertex of a triangle reaching outward of a seam over the street's outer width) and
   the town east of the site keep the untouched survey. Stated surfaces and limits:
   `tools/ocean_regions.py`; census: `python3 tools/ocean_census.py`.

The four single crossings (Balboa, Cabrillo, Fulton, JFK) own their street's outer
width from a seam 14 m beyond the carriageway (one native cell beyond the greenway);
Lincoln and Sloat stay street-drawn junctions with their six terminal-chord sections
(`tools/ocean_split_arms.py`). No land/water class and no regional traffic lane changes;
the two stale inland water cells of the mask beside Lincoln are beach sand on the ground.
`node tools/ocean-street-census.mjs` checks every seam and the street layer's ownership
with the real outer street layer.

## Round 2, part 2 (looks)

Authored for this game from seven reference photographs that are not distributed with it
(121, 131, 133, 135, 136, cliff, park aerial; their credits are kept with them)
and the committed data; nothing borrowed. Positions from the committed data: the Cliff House
at its mapped place (projected 37.7785, -122.5142), the Sutro Baths pools where the ground
mask draws them as water, Seal Rocks at their charted place, the Dutch Windmill at its
mapped footprint. Kerb ramp heights and lines were measured with the committed outer
street layer (`GREEN_RAMPS` in `js/sf-ocean-plan.js`, re-measured by the site test).
Shapes, colours and planting are interpretations at game scale, not surveys.
