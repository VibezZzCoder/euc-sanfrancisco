# Core kerb parking

`tools/build-parking.py` builds `data/parking-core.bin` and its lossless gzip. Run with `GEO_RAW` pointing at the raw geographic input directory; `--check` rebuilds and compares both delivered and source bytes. DataSF parking meters (`8vzz-qzz9`, SHA-256 `848e0729c066d5ba6feda537838da3b6b1eaefc27a027bb3804edd52bbfaa007`) and parking regulations (`hi6h-neyh`, `a13011d841e4b049a8d37eba956cf44a3d31065f8b2197e957d27b36e465b80a`), PDDL, retrieved 2026-11-28. The committed core inputs retain their DataSF, USGS and © OpenStreetMap contributors credits and licence terms (see `data-sources.md`). This is a scene layout, not a legal parking inventory. Residential occupancy and the position of individual cars are estimated.

SFB1 version 1, little-endian, 16 bytes per pose, indexed by 64 m tile at load. Signed 16-bit x,z in decimetres, y in centimetres, heading/pitch/roll in 0.0001 rad; unsigned 16-bit appearance seed; flags byte (bit 0 downtown, 1 by active grey or green meter, 2 perpendicular); reserved byte. Integer coordinates are in the core world frame. Input angles use Three YXZ order. Runtime checks can reject a candidate because the live scene contains a driveway, vehicle lane, building or other obstruction. A site near a meter is not a second surveyed meter position.

The header also contains `parkingLinks`, the numeric indices into the pinned core `roadGraph.links`. Full-tier parking frees space on eligible multi-lane approaches before building road paint or spawning traffic. It retains existing travel lanes and terrain profiles, keeps at least one in each existing direction, and remaps movements to the surviving lane indices. Changing the core graph requires rebaking this file. The solver surveys each legal kerb every 1.14 m and tries alternate insets. After quantization, construction clearance and turn exclusions, it packs non-overlapping spaces in survey order. Without a meter it still looks for a bay.

`core-parking-lanes.json` is the final directed-lane ledger: one row per changed directed edge, keyed by `roadGraph.links[link]` and `arrivalNode`; `edge`, `from` and `to` are local graph IDs. `oldOffsets` and `newOffsets` are lane centres in metres, positive toward the right of travel. `removed` contains **old zero-based lane indices**. Retained centres do not move, but removal of the outer lane can move the rightmost lane used by the overhead solver. Match by link, direction and endpoints at integration. The bake captures the same non-OBB construction obstacles the live road builder receives. `crossSlopeLinks` additionally marks the steep one-way Filbert block; its existing right lane is kept for traffic. Transverse bays can pack more closely than longitudinal ones where all four wheels and the entire footprint pass. A 9.5% along-street grade triggers a geometric trial; this is a modeling threshold, not evidence of a posted 90° sign or a citywide legal threshold. Flags bit 3 marks a daytime commercial loading bay inferred from an active on-street yellow meter on Stockton. These use van or pickup bodies, never appear at midnight, and still exclude bus stops, other restrictions and through lanes.

## Rebuild after merging street geometry

From this checkout, with Python (Playwright Chromium installed), Node and the raw DataSF downloads in `data/raw`
(or `GEO_RAW` pointing at them):

Sites and arrivals (2026-11-30): the capture runs the same reservations the game runs before it fits a bay
(`reserveStreetAccess`'s hydrants, stop poles and garage doors, `SFBallpark.reserveParking`, every
`window.NYC.parkingKeepClear` span), so a site's keep-clear is a bake-time exclusion and the run-time reservation in
`main.js` is a safety net that should find nothing. It also reserves a run-out ahead of every map arrival and toolbar
stop inside the core (`SF_DESTINATIONS[].arrival`, `TELEPORT_LOCATIONS`): 2 m behind to 27 m ahead of the wheel,
1.5 m either side of its line plus the car's own half width; the corridors are stored as `runouts` in the world capture.
A site that needs kerb space kept free adds a `parkingKeepClear` span and the bake is re-run.

The capture checks each car against the emitted verge rings and each open-door footprint against crossings, stair mouths, the registered lower trunk sections and the registered pole and meter solids. Parking precedes the overhead fit: the wire compiler reserves the final Full door envelopes when fitting new masts.

```sh
python tools/build-parking.py
python tools/build-parking.py --check
```

The first command captures the constructed static world only if its inputs changed. Chromium reads this checkout through local request interception; no server is required. The second command runs without a browser: it checks the world fingerprint, solves against the saved road obstacles and feasible-site IDs, compares raw/gzip placement, source links and lane ledger, then runs the four access regressions in `tests/parking-access.test.mjs`. The capture and its source fingerprint are in `core-parking-world.json.gz`. These and `core-parking-links.bin` are compiler evidence, not runtime fetches. Each signed 16-bit link entry names the near-side source `roadGraph` link or −1 for an internal shape station without an arrival link.

Candidate generation uses the actual `crexist=1` ramp inventory (`curb-ramps-city.geojson`). The exclusion includes an 80 cm door zone and one metre beyond the body/door zone. Final rows exclude the rotated tyre sidewalls sinking more than 5 cm into the triangulated DEM. Lane decisions use at least two day/night occupied sites whose width actually overlaps each removed lane on the directed edge. Each pass restores unneeded lanes and recomputes the swept paths until the decisions stop changing. The original road graph's directed edges remain the units of lane reassignment. `lanePlan` in the SFB1 header identifies the exact original offsets on each such edge. Light does not read the header or modify its graph.

Parallel headings use the active **DataSF street centreline** (`streets-city.geojson`, `streetname`, `oneway`, and geometry). Select the nearest aligned piece of the road being fitted; `F` follows digitization, `T` reverses it, and `B` uses the right-hand kerb. Internal shape stations need no simulated lane to supply a heading. The separate raw-segment regression checks every delivered parallel pose and prints coordinates where an endpoint or overlapping carriageway makes the match ambiguous.

The capture fingerprint includes runtime JavaScript (including tree seed data and the signal fitting code), all upstream shipped raw/gz binary datasets (downstream overhead outputs excluded) including `street-surfaces.bin` when present, and the raw streets, ramps, meters and parking regulations. The solve fingerprint also includes the bake and lane-planning code. A fingerprint change forces recapture; it does not itself make a rendered prop a collision obstacle.
