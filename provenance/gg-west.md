# Western Golden Gate Park

`tools/build-gg-west.py` writes `data/patches/gg-west.bin` (and `.gz`) from local inputs only: DataSF Street
Centerlines (`3psu-pn9h`, through the committed regional street graph), Recreation and Park Properties (`gtr9-ntp6`,
the park's outline, `data/raw/datasf`), the USGS 1 m bare-earth survey through `tools/dem-patch.mjs` (lake surfaces are
hydro-flattened), the native 8 m city grid both tiers share (`data/light-terrain.bin`) with Ocean Beach's corrections
to it, and the committed regional buildings, trees and ground classes. See [city data sources](data-sources.md)
for credits and database terms. The generator makes no network requests. `--check` rebuilds in memory and compares
both copies byte for byte.

## What comes from a survey, what is authored

- **Lakes** (Elk Glen, Lloyd, Middle, North, South, Spreckels, Stow): outlines and water levels are the DEM's
  hydro-flattened level regions (each lake's own constant level). Stow Lake splits into two bodies at its two land
  necks, where the real bridges are. Mallard and Metson Lakes are not flat regions in the DEM: they are drawn as a
  wet-meadow tint, not as water. Shore heights are fitted, not surveyed.
- **Drives:** the PARKS links west of Crossover Drive, kept street-owned. `PARK_DRIVES`, `CAR_FREE` (SF Rec & Park's
  car-free route) and `SERVICE_ONLY` are listed in `js/sf-gg-west.js`; the bake reads them from there.
- **Authored (estimates):** the woodland's extent, species, spacing and heights; the meadows; the walks round the
  lakes; the path entrance (no allowed source maps the park's paths); the Polo Field's oval, track and stand (the oval
  is the largest level region the DEM shows there); the Bison Paddock's outline, fence and the five static bison; the
  Murphy Windmill (from photograph W03: tower, gallery, cap and sails as simple shapes, replacing regional building
  box 140208; the millwright cottage, box 139826, is kept); bollards where the car-free route meets a car road.
- **Reference photographs** W01–W09 (not distributed with the game; their credits are kept with them) informed
  colours and shapes. No photograph or aerial pixel is shipped.

## Format

SFB1 header (`format: "sf-gg-west"`, `version: 2`): field origin `x0`/`z0`, size `w`/`h` and `cell` (4 m);
`grades` (sparse `[cityGridIndex, metres]` overrides of the shared 8 m grid, never inside the eastern package's
planting); `lakes` (name, kind, level, water, ring, holes, box); `coping` (Spreckels' basin edge); `walks` (points,
width, closed, optional `entrance`); `keep` (keep-clear cells for the street-tree pass); `polo`, `paddock`, `murphy`,
`bollards`, `drives`, `carFree`, `arrivals`, `windows`, `count`. Body: an RGBA ground field (R forest floor and wet
tint, G paving seen from afar, B lake signed distance, A override), then seven bytes per tree as in
`gg-woodland.md`.
