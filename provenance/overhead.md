# Surface transit contact and suspension wires

`data/overhead-full.bin` and `data/overhead-light.bin` are lossless derivations of the committed San Francisco city, not new geographic surveys. The core terrain, buildings, street and transit data retain the source credits and licence terms in [data-sources.md](data-sources.md), including © OpenStreetMap contributors (ODbL). Pole sites, contact heights, suspension and junction fittings are modeled. Both tiers use their fitted city and street furniture; only the requested tier's `.bin.gz` is fetched.

From the city checkout, run `tools/bake-checked-overhead.sh`. It builds both tiers into a temporary directory, checks the staged geometry with `tests/overhead-acceptance.test.mjs`, then installs the four files. The compiler runs the checkout’s city construction code through the overhead stage in an isolated Chromium page. Playwright fulfills requests directly from the checkout; neither a preview server nor an internet connection is needed. The game never loads the compiler.

`python3 tools/build-overhead.py --check` compares both stored input fingerprints with the current source and verifies each gzip companion against its raw file, without opening a browser. `--fingerprint` prints the digest. The input set includes the parking planner, furniture, signals, trees, core data and regional terrain. Rebuild after integrating changes to these systems.

The offline siting inputs in `tools/overhead/` also use DataSF curb ramps (individual state-plane survey coordinates), Curbs and Islands, sidewalk widths and the street-tree inventory. `tools/overhead/import-ground.py` reproduces the tables from local `curb-ramps-city.geojson`, `curbs-city.geojson`, `sidewalks-city.geojson` and `trees-city.geojson`. A strip behind an open curb is an inferred sidewalk, not a surveyed polygon. The adjacent sidewalk-width record or bracketing curb-side tree cutouts determine which side can carry a mast.

The SFB1 header records the tier, format version, input fingerprint, byte layout, solve census and SHA-256 digests of the reference render buffers. The payload contains four Float64 values per new pole (x, centre y, z, height), Float64 fitting matrices, and Float32 segment endpoints. Full additionally stores the original signed normalized tangent and contact/support width as four bytes per segment. Heights and transforms remain double precision through collision registration. The original renderer used Float32 for GPU positions and instance matrices; no additional coordinate rounding is introduced. See `tests/overhead-network.test.mjs` and `tests/overhead-clearance.test.mjs`.

## Final bake rules (2026-11-30)

- **Mast-free zones** (`tools/overhead/fit.js`, recorded in each header as `stats.zones`, re-checked for every mast by
  `tests/overhead-acceptance.test.mjs`): the arrival run-outs of the parking bake's capture
  (`provenance/core-parking-world.json.gz`, part of this bake's input stamp) plus any arrival it did not cover
  (2 m behind to 27 m ahead of the wheel, 2 m either side), the sites' kerb keep-clear spans (`window.NYC.parkingKeepClear`),
  the ballpark's King Street front, gatehouse and plaza (`SFBallpark.reserveParking` frames widened by 5 m), the
  registered street-site outlines (Full's registry; Light reuses Full's list so both tiers share one rule), and the
  J Church track envelope. Masts also keep out of carriageways, crossings, kerb ramps, parked bays and rail envelopes
  as before (`tools/overhead/sites.js`).
- **Route ends at the edge of the survey** (`node tools/overhead/route-ends.mjs [--check]` → `tools/overhead/route-ends.json`):
  the trolley-wire ways are clipped near the downtown box. A trolleybus end within 40 m of the box edge (or outside it)
  that is not already at a street junction (core road graph or outer street graph, three or more arms, within 15 m) is
  cut back along its route to the first junction, 4 m short of the point nearest to it, and ends on its strain span
  there. Rail ends are kept (streetcars and trains run to the end of their track). The service test exempts exactly
  the recorded chains. Re-run after a change to `streets.bin` or the trolley ways.
- **J Church through Dolores Park** (`jChurch` in `js/sf-hills-plan.js`, injected by `tools/build-overhead.py`): wired as
  an extra rail run over the park right of way (z 3066–3390), masts on reservation strips 2.2–6 m either side of the
  track, none beside the north stop or across 19th Street. It ends at the park edges, where the track leaves the paving.
- **Wall anchors**: a span ending on a building wall gets a strain insulator at the stud (the section-insulator mesh,
  0.7 m along the span), so the wire ends on drawn hardware.
- The three marked breaks stay: Howard (4.7, 545.8) and Clay (201.8, −709.1), where the street itself ends at a mapped
  building and the wire stops on strain masts a few metres short of it, and the Salesforce Transit Center edge.
