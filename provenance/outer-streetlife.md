# Outer street life: lamps and kerb parking (Full tier only)

`node tools/build-outer-streetlife.mjs [--check]` writes `data/region/lamps.bin` and `data/region/parking-outer.bin`
(each with `.gz`). No network, no random state. Each header stamps, by SHA-256, only the data that output reads:
lamps: `streets.bin`, `trees.bin`, `street-trees.bin`, `house-fronts.bin`, `manifest.json`, the regional building
files and the list of buildings the runtime removes; parking: `streets.bin`, `house-fronts.bin`, `manifest.json`, the
building files, the removed list and `raw/datasf/parking-regulations-city.geojson` (DataSF, PDDL). `--check`
regenerates both and compares the bytes.

**No street-light inventory exists for San Francisco in the approved sources** (DataSF and USGS only; see
`qa-artifacts/sf-city/data/INVENTORY.md`). Lamps are placed by rule, not surveyed:

- arterials (DataSF centreline class 2–4, or 14 m or more between kerbs): both kerbs, staggered, about 40 m apart
  on each kerb, grey steel standards with a mast arm;
- other streets: mostly one kerb per block (chosen from the CNN; where that kerb has no room at a station, the other
  kerb, and the junction fillers below may stand on either), about 48 m apart, a wooden utility pole with a short arm
  and a cross-arm, as on Noriega, Balboa and in the Inner Richmond (reference photos 001–003,
  not distributed with the game);
- one more at a junction left without a standard within 18 m;
- never within the crossing gap of a junction (crossing distance plus 4 m), never on a footway, never downtown (the
  core has its own lamps), never on a median or traffic island (the roadside rule below), never within 1.8 m of the
  J Church alignment (`js/sf-hills-plan.js`, whose right of way crosses Church Street's walk at 18th); a pinched
  link (a facade squeezes the walk) uses its fitted kerb profile. On divided roads the steel standards therefore
  stand on the outer kerbs only (no reference photo shows median standards).

Each pole stands 0.5–0.65 m behind the kerb face and is accepted only where the street layer itself classifies the
ground as raised walk (kerb face ≥ 0.3 m in front, ≥ 0.9 m of walk behind, not a ramp or a driveway dip), with its
whole footprint on the walk, at least 1.1 m clear of every trunk and 0.4 m clear of every building box. Pole heights,
arm lengths and head heights are estimates from the photos. Record: 12 bytes per lamp (x, z Float32; link Uint16;
kind Uint8; kerb side Int8), sorted by 64 m tile. Runtime drops lamps inside registered visitor sites and on links
a site has taken.

**House fronts** (`house-fronts.bin`, refitted thresholds): every lot of a street face is a front point. A garage door
is counted only where the house drawing paints a carriage door (`carriageDoor`, `tools/build-house-atlas.py`): kinds 1,
2 and 5 always, kinds 0 and 3 only on odd panel variants, the variant computed as the shader does
(`floor(fract(f32(seed × 0.38197)) × 4)`, seed = (hash mod 977 + lot) mod 1024). Its driveway runs straight to the kerb
the door faces and keeps that kerb clear over the drawn door (half-width min(1.5 m, 0.24 × lot)) plus 0.5 m each side.
Each lot's front walkway (0.3 of the lot from its centre, 1.5 m wide) is a mouth that a lamp pole keeps clear of;
cars may stand across it. A residential (non-arterial) lamp stands only where a
building front lies within 30 m of the pole, so bare hill and park-edge roads (Twin Peaks Boulevard above the last
houses) stay dark. Buildings the Full runtime removes have no front.

**Roadside kerb, not an island** (spaces and poles): past the kerb face the drawn street field must stay off the
carriageway (walk, verge, lot, site or the core) for **6 m**, and the same street's other carriageway must not be met
within **45 m** with nothing built in between. Chosen from the distance to carriageway again measured past the kerb at
every candidate space (183,052): no gap in the distribution; everything under 12 m lies on divided arterials
(medians, traffic and channelising islands, refuges: Geary, Great Highway, Portola, Alemany, Junipero Serra, Lincoln
Way, Dolores, Sloat, San José, 19th Avenue), no sidewalk with a frontage road or alley within 6 m was found; at
25-31 m lie both wide medians (Park Presidio) and the greenbelt between 36th/37th Avenue and Sunset Boulevard
(a real roadside kerb), so beyond 6 m only the same street counts. The measurement record
is kept with the development notes and is not distributed with the game.

**Kerb parking** (no parking survey exists): spaces packed along each kerb face with 1.05 m between them. The drawn
model's whole plan (cars 5.05 m, hatchback 4.44 m, widest body half-width 1.091 m; scooter 1.95 × 0.78 m) lies on
carriageway: four corners and both long-edge mid-points, and every 2.5 cm along its length the kerb-side edge is
carriageway and the line 1.3 m from the axis is not. The kerb face, measured every 10 cm, must lie 1.0-1.3 m from the
graph's nominal axis and bend by at most 0.18 m along the body; the space is then moved sideways so its axis is
1.105 m from the kerb's nearest point (the body 1.4 cm off the kerb face, its far side 2.196 m out: every parked body
lies within 2.2 m of the drawn kerb face). A full space is 5.05 m; where it does not fit, a 4.45 m space (drawn as a hatchback);
where only a lot's 3.6 m between two garage doors remains (Sunset row houses), a 2.2 m space for a motor scooter. The
kerb is the street layer's, not the graph's (a divided road's graph kerb can be a lane line in the middle of the
asphalt), and a roadside kerb by the rule above. No footprint within 1.8 m of the J Church alignment. Pinched links (a facade squeezes the walk) use their
fitted kerb profile. After all links are placed, spaces whose rectangles (length + 0.3 m by 2.3 m; scooter 1.0 m)
intersect are deduplicated across and within links: the lower link index, then station, wins. Nothing within 6 m of the far edge of a crosswalk (California daylighting), across a driveway, within
4.2 m of a kerb ramp, or on a kerb DataSF marks "No parking any time"; on two-way streets only where 3 m of lane
remains beside the cars on that side, on one-way streets only where 3.5 m remains. No perpendicular or angled parking
(none of the reference photos shows it on an outer block). A space within 20 m of a shop front is commercial. Record:
x, z Float32, link Uint16, kerb side Int8, flags Uint8 (12 B), sorted by 64 m tile, followed by one byte per link
(bit 0 parking on the negative side, bit 1 on the positive side `(-uz, ux)`): the source of
`streets.parkingOn(edgeIndex, side)`. Occupancy by hour is runtime (`js/sf-outer-parking.js`).
