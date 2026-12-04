# SF Spin-off: EUC Thrills — Early Access / Work in Progress

> **Early Access / Work in Progress.** On desktop, explore downtown, the outer neighbourhoods, the Golden Gate
> and the route west through Golden Gate Park to Ocean Beach. The game runs with both WebGPU and
> WebGL2. Expect a long first load and unfinished corners; see [Known rough spots](#known-rough-spots). Phones get a
> lighter world: the detailed core and the landmarks, with bare outer neighbourhoods (see [Phones](#phones)).
> Feedback is very welcome.

**[Play now](https://vibezzzcoder.github.io/euc-sanfrancisco/)**

**[EUC Thrills website](https://euc.erodmen.com/)**

Ride an electric unicycle through a living 3D San Francisco. Climb the real hills, roll down to the waterfront,
cross the Golden Gate and explore Twin Peaks, the Painted Ladies, the Castro and the outer neighbourhoods. Houses,
parked and moving cars, pedestrians, cable cars, streetcars and fog share the streets. This is a free, separately hosted city
destination in [*EUC Thrills*](https://github.com/VibezZzCoder/EUC-thrills) by VibezZzCoder.

The riding comes from *EUC Thrills*: the wheel's physics, the riders and the crashes. The city started as
[Kamil's Slop San Francisco](https://github.com/unable12/slop-sanfrancisco), itself derived from
[Mr.doob's Slop New York](https://github.com/mrdoob/slop-newyork), both MIT; see
[How this was built](#how-this-was-built). It is not meant to merge back.

Exploration comes first. There is no score: roam, find a route and enjoy the city. The steep grades are real and
intentional, so leave room to brake on descents. Simple tricks are optional extras.

Choose from eleven reviewed riders: **Cool Rider, Trollina, Red Rider, Adonisb2, Maribel Vargas, Wheel in Motion,
The Drunkard, FloWithZo, Seal on a Wheel, Wyldist and Gnarwheel**. Each has their own look, wheel and mapped crash
sounds. Browse profiles, then confirm a rider; browsing does not load the whole roster. Each profile shows the rider's
portrait from EUC Thrills' own rider chooser, loaded only when the picker first opens; three of them carry the Maribel
Vargas, Wheel in Motion and Gnarwheel marks under those riders' existing terms. City brands are fictional or
generic. Reviewed participant marks, including Wyldist's separately owned SMLS sleeve mark, are the narrow
owner-approved exception. Street, district and landmark names are kept as place names. See the
[rights notice](NOTICE-EUC-THRILLS.md).

<p align="center">
  <a href="screenshots/golden-gate.webp"><img src="screenshots/golden-gate.webp" width="420" alt="Cool Rider on the Golden Gate Bridge roadway at Golden Hour, with passing cars and both red towers framed by suspension cables." /></a>
  <a href="screenshots/golden-gate-night.webp"><img src="screenshots/golden-gate-night.webp" width="420" alt="Cool Rider on the Golden Gate Bridge at night, with the floodlit orange tower filling the view ahead, lit deck lamps and car headlights." /></a>
</p>

<p align="center">
  <a href="screenshots/painted-ladies.webp"><img src="screenshots/painted-ladies.webp" width="420" alt="Cool Rider on the Alamo Square lawn at Golden Hour, looking past the Painted Ladies’ gabled roofs to the downtown skyline." /></a>
  <a href="screenshots/twin-peaks.webp"><img src="screenshots/twin-peaks.webp" width="420" alt="Cool Rider beside a viewing scope at Twin Peaks in Golden Hour light, with San Francisco’s street grid and skyline spread out below." /></a>
</p>

<p align="center">
  <a href="screenshots/market-street.webp"><img src="screenshots/market-street.webp" width="420" alt="Cool Rider on Market Street at Golden Hour, beside a red-and-white F-line PCC streetcar under trolley wires, with pedestrians and distant cars." /></a>
  <a href="screenshots/ferry-building.webp"><img src="screenshots/ferry-building.webp" width="420" alt="Cool Rider on the Embarcadero at Golden Hour, with palms, curving rail tracks and the Ferry Building’s clock tower and arches." /></a>
</p>

<p align="center">
  <a href="screenshots/lombard-coit.webp"><img src="screenshots/lombard-coit.webp" width="420" alt="Cool Rider facing downhill on Lombard Street at Golden Hour, with brick switchbacks, flowering hydrangeas and Coit Tower beyond." /></a>
  <a href="screenshots/stockton-tunnel.webp"><img src="screenshots/stockton-tunnel.webp" width="420" alt="Cool Rider beside a passing car at midday, facing the masonry south portal of Stockton Tunnel and the lights inside." /></a>
</p>

<p align="center">
  <a href="screenshots/chinatown.webp"><img src="screenshots/chinatown.webp" width="420" alt="Cool Rider facing Chinatown’s green-roofed Dragon Gate at Blue Hour, with red lanterns down Grant Avenue and warm shop windows." /></a>
  <a href="screenshots/palace-of-fine-arts.webp"><img src="screenshots/palace-of-fine-arts.webp" width="420" alt="Cool Rider on the lagoon path at Golden Hour, facing the Palace of Fine Arts rotunda and its colonnade reflected in the water." /></a>
</p>

<p align="center">
  <a href="screenshots/ocean-beach.webp"><img src="screenshots/ocean-beach.webp" width="420" alt="Cool Rider above the Sutro Baths ruins at Golden Hour, looking down a post-lined path to the stone-walled pools and sunlit Pacific." /></a>
  <a href="screenshots/outer-neighbourhood.webp"><img src="screenshots/outer-neighbourhood.webp" width="420" alt="Cool Rider on Lawton Street in the Outer Sunset at midday, with pastel row houses, street trees, walkers and cars down the block." /></a>
</p>

<p align="center">
  <a href="screenshots/castro.webp"><img src="screenshots/castro.webp" width="420" alt="Cool Rider on Castro Street at Blue Hour, with the illuminated Castro Theatre blade sign and rainbow banners above parked cars." /></a>
  <a href="screenshots/market-night.webp"><img src="screenshots/market-night.webp" width="420" alt="Cool Rider on Market Street at Night, with triple-globe lamps along both sidewalks, lit windows and wet reflections on the road." /></a>
</p>

*Captured in-game on the Full world with WebGPU, High graphics, 100% 3D resolution and Clean View (H) at 2560×1440, downscaled to 1280×720. Click any image for full size.*

## What is in the city

- **Outer neighbourhoods on desktop.** Beyond downtown, streets follow the city's own street survey (1,517 km, kerb ramps,
  crosswalks and stop bars), with street-facing houses that have doorsteps, garages, bays and lit windows at night,
  33,997 street lamps and 167,059 kerbside parking spaces. Cars have 2,086 km of routes counting each direction,
  stop at signs and give way to the rider; pedestrians walk the sidewalks. There are 26 street decks over freeway,
  rail and creek cuts. Where a street runs underneath, you can ride it too.
- **Downtown:** 23,641 parked spaces, traffic, cable cars and an F-line streetcar, overhead trolley and streetcar
  wires, Chinatown's Grant Avenue, Union Square and the Powell turntable, Civic Center with City Hall and UN Plaza,
  Grace Cathedral, Pioneer Park and Coit Tower.
- **Market Street's lamps** (Full world): 256 triple-globe standards line the sidewalks from the Embarcadero to 15th
  Street. Of these, 85 also support trolley wires. At night they cast warm pools on the kerb lanes and sidewalks.
- **The waterfront** from the ballpark to Pier 39: the Ferry Building, the numbered piers, Fisherman's Wharf, South
  Beach Harbor and the ballpark's King Street front.
- **The Golden Gate Bridge** with its approaches, Vista Point, Fort Point and the Waldo arches; the towers are lit at
  night.
- **Twin Peaks**, **Sutro Tower**, **Lombard's crooked block**, the **Filbert Steps**, **Alamo Square and the Painted
  Ladies**, **Mission Dolores and Dolores Park**, the **Palace of Fine Arts**, the **Presidio and Crissy Field**.
- **The Castro** (Full world only): the Castro Theatre with its marquee and lit blade sign, rainbow crossings at Castro
  and 18th, rainbow banners on the lamp poles of Castro Street and Harvey Milk Plaza with its flag. Find it in the
  toolbar's **Teleport** list or on the map.
- **Golden Gate Park** end to end: the Conservatory, the Music Concourse and its museums, seven lakes, the Polo Field,
  the bison paddock and the Murphy Windmill; then **Ocean Beach** with the seawall promenade, the Cliff House and
  Sutro Baths.
- **Hilltops:** Dirt paths climb to Mount Davidson's cross and the summits of Bernal Heights, Corona Heights and
  Grandview. Wild hills are dry summer grass; lawns vary from worn to lush.

Four times of day: Midday, Golden Hour, Blue Hour and Night. After dark, lit windows stand out against darker
buildings. Blue Hour has a deeper dusk sky. Wet road patches catch headlights, the Ferry Building and Coit Tower
floodlights fade across the stonework, and UN Plaza's skate court takes on a quieter dusk colour. On Full, street
lamps light the pavement beneath them. These lighting changes leave Midday, Golden Hour and the Golden Gate's own
lights alone. Landmarks were modelled from public map data and visual references; they are not surveyed replicas.

## Play

Open the [play link](https://vibezzzcoder.github.io/euc-sanfrancisco/) in an up-to-date desktop browser with hardware
acceleration. The first load downloads and builds a large city. On our test desktop, the title appeared in about
**36 seconds** with the files served locally; a slower device or connection can take longer. Choose a rider if you
like, then press **Ride**. A user gesture unlocks sound.

Use the map (`M`) to find places and jump to them (65 mapped arrivals on Full). A map pin marks a place; an arrival is only accepted
when there is a safe spot to stand. Chase Center, the Salesforce Transit Center and Coit Tower open with the landmark
in frame. When enough parked cars are missing from the arrival view, a jump to the Painted Ladies, Zion or another
outer destination shows a dark cover with the place's name. Preparation gets up to 1.5 s before the cover fades;
toolbar tests measured about 0.5–0.9 s. Downtown and the Light world skip the cover; neither Twin Peaks nor the
Golden Gate viewpoint needed it in testing. With a controller, use the map: the toolbar's **Teleport** list
doesn't support controller navigation.

The title link and the pause menu's confirmed return action go back to the
[EUC Thrills main menu](https://vibezzzcoder.github.io/EUC-thrills/) in the same tab.

### Controls

| | Keyboard and mouse | Gamepad (Xbox layout) |
|---|---|---|
| Accelerate / brake, then reverse | `W` / `S` or `↑` / `↓` | RT / LT, or left stick |
| Steer | `A` / `D` or `←` / `→` | Left stick |
| Hop (kerbs!) | `Space` | A |
| Charge / tuck | `Shift` | X |
| Get up after a crash | `R` | B |
| Camera | `V` / `Shift+V` cycle forward / backward; mouse drag orbits, wheel zooms | Y; right stick orbits |
| Map | `M` | Start |
| Pause / menu | `Escape` or `P` | View / Back |
| Rider picker | `C` | LB / RB |
| Hide HUD / toggle sound | `H` / `N` | |

**Touch (phones and tablets, portrait and landscape):** the floating left stick steers and controls throttle and
braking; **HOP**, **CHARGE** and **GET UP** sit on the right. Drag outside the controls to orbit the camera and
pinch to zoom. Rotating, folding or resizing releases held gestures: lift and touch again.

The upper-left **3D resolution** (100/75/50%) and **Graphics** (High/Medium/Low) controls reduce rendering cost;
**Frame rate** sets a rendering cap, with Auto following your display. They change rendering only; routes, physics,
traffic and the city stay the same. The speedometer shows mph and km/h. The [player guide](PLAYER_GUIDE.md) covers
every control, the map, recovery and settings. Fresh phone sessions default to **Medium / 75%**; desktop defaults to
**High / 100%**. Your saved choices take precedence. The pause menu shows **Build [UTC timestamp] · [actual
backend]**: include that text with reports. If a previous attempt stopped, a loading note shows the last recorded stage.

### Phones

Phones start on **WebGL2** with the **Light world**: the detailed downtown core and the rebuilt landmarks in lighter
form (Golden Gate, Twin Peaks, Golden Gate Park, Ocean Beach, the Presidio, the hilltops and others). The outer
neighbourhoods stay bare terrain there: no outer streets, houses, parked cars or outer traffic. The Castro and the
added lamps on Market Street are not built there either. On iPhone, open the
play link in Safari and use **Share → Add to Home Screen** for a separate SF web app.

The owner played earlier Light builds on an iPhone, including a 15-minute Home Screen session with no reloads, and
reported the previous live build "all good" on a phone. **This release has not been run on a physical phone.**
Light used more browser memory in desktop measurements (see [How this was built](#how-this-was-built)); if a phone
reloads, please report it with the pause-menu build ID.

### Address switches

Add these to the play link (for example `?tier=light`); remove them to return to the defaults.

| Switch | Effect |
|---|---|
| `?tier=light` / `?tier=full` | Choose the world on any device (phones default to Light, desktops and tablets to Full). |
| `?webgpu=0` / `?webgpu=1` | Force WebGL2, or request WebGPU (also on phones). A supported WebGPU failure can trigger one reload into WebGL2. |
| `?outerlife=0` | Full world: leave out the outer neighbourhoods' moving cars, walkers, lamps and parked cars. |
| `?outertraffic=0` | Full world: leave out only the outer moving cars and walkers. |
| `?parked=0` | Full world: removes the kerbside parking fleet. Cars built into landmarks such as Twin Peaks remain. |
| `?shadowskip=0` / `?shadowskip=1` | Redraw the far sun-shadow layer every frame, or reuse it on alternate frames while it still covers the view (the Full default). |
| `?castro=0` | Full world: leave out the Castro (the theatre, plaza, crossings and the Teleport and map entries). |
| `?cop=0` | No Officer Dorkins. |
| [`?perf=1`](https://vibezzzcoder.github.io/euc-sanfrancisco/?perf=1) | A read-only panel: backend, draw calls, triangles, frame-interval mean/p95 and intervals over 50 ms (not GPU timings or displayed FPS). |

## Officer Dorkins

Keep an eye out for Officer Dorkins on his hover-wheel. If he pursues you, hop or swerve away, or break sight and
gain distance to escape. Three paddle knockdowns are warnings; a fourth leads to booking at County Jail. During
booking, choose **Skip booking** or, after the paperwork, **Back to riding**. Release positions are checked for
clearance; if every exit is blocked, try again or reload to resume your previous committed riding checkpoint.

During a pursuit, a red-and-blue marker shows Dorkins on the radar and, when in view, the full map. A distant
officer appears at the radar's edge to indicate his direction. The marker shows horizontal position, so he may be
on another level; it disappears when the chase ends and is not a waypoint or arrival target. See the
[player guide](PLAYER_GUIDE.md#officer-dorkins-experimental) for booking and controller details. The chase and
booking are experimental.

## Skateparks

- **UN Skate Plaza:** an 18×104 m Jefferson-inspired plaza with 11 features, linked banks and rollers, tabletop,
  manual pad, bench, rail and opposing curved quarters for back-and-forth riding. A 4 m central strip stays clear.
- **Zion / Waller Street:** a 38×76 m Pier 62-inspired park on the grass beside Waller, with 9 features, broad flow
  lines, an 8 m-wide opposing halfpipe and a quarter/deck with a banked return.
- Use **Teleport**, or search the map for **UN Plaza**, **United Nations**, **Zion** or **Waller**. Skateboard icons
  mark both parks on the map and minimap.
- The parks use original gameplay layouts adapted from the NYC destination, not surveyed replicas. Enter halfpipes
  at moderate speed and ease off before the curved faces; full throttle can carry you over a lip. See the
  [skatepark riding guide](PLAYER_GUIDE.md#skatepark-riding) and [source provenance](provenance/nyc-skateparks.json).

## How this was built

The game is developed privately; this repository carries curated releases. The riding, riders and crash sounds come from
*EUC Thrills*, VibezZzCoder's own game. The city began as Kamil's Slop San Francisco (commit `bdd5d37`), built on
Mr.doob's Slop New York. This city rework is VibezZzCoder's original work, and the game now goes far beyond the
original fork. Git counts the following JavaScript files under `js/`, including map tables and excluding the
generated `js/euc/` library:

| | At the fork point | Now |
|---|---:|---:|
| JavaScript files | 41 | 175 |
| Lines in them | 26,430 | 70,272 |
| Original files unchanged | | 4 of 41 (5 removed) |

82 of the 175 files were added in this release.
Earlier adaptations from VibezZzCoder's New York edition include the
[rider integration](provenance/nyc-integration.json), [graphics settings](provenance/graphics-quality.json) and
[skateparks](provenance/nyc-skateparks.json). The stairs follow the [San Juan edition's design](provenance/README.md).
New map data for the outer city came from DataSF and the USGS
3D Elevation Program ([provenance/data-sources.md](provenance/data-sources.md)).
The Castro Theatre and its street were built as geometry. Photographs by
[The wub](https://commons.wikimedia.org/wiki/File:Castro_theatre,_San_Francisco_2023-02-19.jpg),
[JCruzTheTruth](https://commons.wikimedia.org/wiki/File:Castro_Street,_looking_south_from_Castro_Theatre,_San_Francisco_(September_2012).jpg)
and [Evan0512](https://commons.wikimedia.org/wiki/File:Muni_route_33_trolleybus_at_18th_and_Castro,_September_2021.jpg)
([CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/)) were visual references only; none is used as
a game texture or distributed with the game.

**Costs of the rework.** Headless Chromium on one Linux desktop, compared locally with the previous release's source:
Full (WebGPU, High, 100%, 1900×1980) loaded in about 36 s during development versus 24 s previously. Standing
with the frame cap off, the sampled views showed no consistent slowdown from the lighting or Market's lamps. In
development tests Light (WebGL2, 1280×720) loaded in 26 s versus 21 s. At the Light starting view (960×600),
JavaScript heap after collection went from 284 to 303 MiB and backing storage from 438 to 442 MiB. These are browser measurements, not device memory totals.

Checks during development included the source test suite, 15 data freshness checks, boot and ride on
Chromium WebGPU and WebGL2 (Full and Light), WebKit phone layouts, shimmer in motion and rides through the
reworked streets. During desktop Chrome playtests the owner preferred the previous release at Blue Hour and Night.
Before the lighting changes, four blind reviews compared 192 stills: 24 cameras at four hours in each build.
Of 384 ratings, 365 favoured the rework, 15 the previous release and four were ties. The reviews singled out the
older streets' reflections and darker skyline; the stills also differed in city detail. After riding again, the
owner chose the new lighting and kept Market Street's lamps. **Not run:** any physical phone, Firefox, a
hardware controller or a listening test.

## Known rough spots

- **Long first load:** brief hosting errors while
  downloading city data are retried; other assets can still fail transiently and need a reload.
- **Overhead wires** stop at the edge of the downtown core; the outer trolley routes have none yet.
- **Not rebuilt yet:** the Bay Bridge and Yerba Buena Island, Alcatraz, the area round Chase Center, downtown
  shopfronts and most of the Castro beyond its theatre, plaza and crossings (the theatre's ornament is plain, the plaza
  stands at street level and there are no shop signs). Upper Market, Geary at Fillmore (a stopgap) and at Masonic still need work. Bay Bridge
  traffic on the upper west span may extend beyond the visible deck.
- **Three crossings over cuts** (Geneva, Paulding, Alemany West) are not decks yet: the street dips into the cut.
  Some tunnel approach ramps sit awkwardly behind the portal walls.
- **Shimmer:** tree edges can shimmer at blue hour, and some far trees, conifers especially, change brightness on
  approach (far conifers read darker than near ones). Water glints can
  flicker at Pier 40 and McCovey Cove; Golden Gate railing pickets can shimmer against bright water.
- **Parked cars** in the outer neighbourhoods can fill in for a moment after a map arrival. A few building
  walls stand over the kerb at some Marina and Bernal corners, and some hill streets have no traffic.
- **Arrivals:** the Golden Gate viewpoint, de Young Museum and Powell turntable can be hard to identify from the
  arrival view. At Coit Tower the wheel starts below the frame in phone-sized portrait and landscape views; it came
  into view after about 1.5 m in testing.
- **Night:** window reflections on wet roads are soft glows, not long streaks. Lamp pools are weaker at Blue Hour than
  at Night and run warm and broad in the Castro and on Fillmore. Some pier decks show little or no pool under their
  lanterns. A lamp near a tunnel
  portal can light the first metres inside. Coit Tower still reads as a white shaft from afar, and the lit waterfront
  windows are flat pale panels.
- **Market Street's lamps:** gaps include the south side from 8th to about 10th, where the map data has no sidewalk
  block, and the north side near 10th and 11th. Seven wire spans cross a lamp post high up, and branches touch some
  posts. A wire appears to loop in front of the Ferry Building in some views; one at City Hall has a small kink.
- **The Castro:** the marquee and blade sign overhang the parking lane with nothing solid there; the floodlit front is
  bright and even at midnight.
- **The streetcar:** a riding wheel can meet up to 0.3 m of invisible corner at its rounded nose.
- **Dorkins:** chase, booking and the map marker still need testing across routes and devices.
- **Phones, tablets and foldables:** emulated layouts do not establish physical-device stability; Android, foldable
  transitions and long sessions still need review. Lower graphics settings are not a guaranteed remedy.
- **Firefox** was not run for this release. Earlier releases passed on Linux Firefox with WebGL2, while Firefox's
  experimental WebGPU ran out of memory and stalled after falling back. Report the backend and address you used.

## Feedback

Please report bugs and ideas through
[GitHub Issues](https://github.com/VibezZzCoder/euc-sanfrancisco/issues), also available from the pause menu's
**Feedback / bugs** link. The pause menu's **Player guide** opens this repository's guide; both links open a new tab
and keep SF paused. Helpful details: where you were (street or destination), the rider, your device, browser and
graphics card, the backend shown on screen, your Frame rate / 3D resolution / Graphics settings, the pause-menu build
ID, the input device and the steps that led to the problem. Please say whether you used a physical phone or tablet, a
foldable or a desktop browser. See also [CONTRIBUTING.md](CONTRIBUTING.md).

## Run it locally

No build step and no install. Use Node.js 24 or newer:

```bash
node tools/serve.mjs
# then open http://127.0.0.1:8002
```

The preview binds only to your own machine and serves the game files. Stop it with **Ctrl+C**.

## Developing

- `node --test tests/*.test.*` runs the headless tests (Node.js 24).
- `node tools/build-static.mjs` then `node tools/check-static.mjs` builds and checks the runtime file set in
  `dist/`; `node tools/serve.mjs --dist` previews it.
- City data is delivered as lossless gzip copies (`data/**/*.bin.gz`); `node tools/compress-data.mjs --check`
  confirms each one inflates to the exact committed `.bin` beside it. The raw files stay in the repository as the
  test and source-of-truth form of the database.
- The city data tools in `tools/` include `--check` modes for streets, street trees, parking, traffic and wires.
  Some compare regenerated data; others verify input fingerprints and delivery copies. Rebuilding some data requires
  the original geographic inputs and additional tools; see [data provenance](provenance/README.md).
- `js/euc/` is generated; do not edit it. The base is EUC Thrills v1.1.0
  `5f45fff19b258e140833841ba2473069af751a12`, with six reviewed code files from
  `d37efc07cddc0d76ff7aa585901710d357b8e5a1` (v1.4.0). Red Rider, Trollina, FloWithZo, Adonisb2 and
  Officer Dorkins use the character art from EUC Thrills v1.6.1 (`35ce848ec4c1fa40e3eb63e61eb312c48ba6416b`).
  With clean local checkouts of all three, run `npm ci` in the v1.1.0 checkout to install its TypeScript dependency,
  then from the SF directory:

  ```bash
  node tools/vendor-euc.mjs --src ../EUC-thrills --donor ../EUC-thrills-latest --art ../EUC-thrills-1.6.1 --check
  ```

- three.js (one pinned commit) and the Inter and Overpass fonts are kept in the repository (`vendor/three/`,
  `fonts/`), so the game loads only from its own host. `node tools/vendor-three.mjs --check` confirms them.
- The offline geography tools and queries under `tools/` are kept for provenance and reproducibility. The game does
  not need them: the generated data is already included.
- Source identities and provenance: [provenance/README.md](provenance/README.md).

### Fork authors

**[Read the public fork guide](FORK_GUIDE.md)** before repurposing the roster. Independently branded forks with
original characters are encouraged. MIT code and CC BY original assets have no EUC Thrills branding condition;
real identities, supplied logos, contributed recordings and SMLS have separate rights. For an independent game,
replace identity-bearing material unless separately permitted. Hiding chooser entries or renaming riders is not
removal: trace imports, embedded payloads, audio and actual distributed output. Keeping the name grants no rights.
The address switches above (`?tier=light`, `?outerlife=0`, `?parked=0`, `?castro=0`, `?perf=1`) help compare cost with and without
parts of the city.

## License and data

- Code: [MIT License](LICENSE). © 2026 Mr.doob (Slop New York), Kamil
  ([@unable0_](https://x.com/unable0_); San Francisco contributions) and VibezZzCoder (EUC adaptation and authored
  riding features). Keep the copyright lines in every copy.
- *EUC Thrills* code: MIT, © 2026 VibezZzCoder ([js/euc/LICENSE](js/euc/LICENSE)). Original rider/wheel asset work:
  CC BY 4.0, **excluding real identities and the supplied/third-party material identified in the notice**.
  Assets from *EUC Thrills* by VibezZzCoder — CC BY 4.0 — https://github.com/VibezZzCoder/EUC-thrills. See
  [NOTICE-EUC-THRILLS.md](NOTICE-EUC-THRILLS.md), which must travel with every copy. Audio files and their licences
  are listed in [audio/euc/PROVENANCE.md](audio/euc/PROVENANCE.md); contributed recordings and generated vocal layers
  have their own terms there.
- San Francisco geographic data: **City and County of San Francisco / DataSF** (PDDL; Land Use CC0),
  **USGS 3D Elevation Program** (public domain) and
  **© [OpenStreetMap contributors](https://www.openstreetmap.org/copyright)** under the
  [Open Database License (ODbL 1.0)](https://opendatacommons.org/licenses/odbl/1-0/). The OpenStreetMap-derived
  parts of the generated city data are a derivative database under the ODbL and stay openly available in this
  repository, in the generated JavaScript and in `.bin` files with lossless `.bin.gz` delivery copies. Credits are also shown
  in the game. Sources and transformations: [provenance/data-sources.md](provenance/data-sources.md) and
  [provenance/formats.md](provenance/formats.md); landmark references:
  [provenance/landmarks/INDEX.md](provenance/landmarks/INDEX.md).
- three.js: MIT ([vendor/three/LICENSE](vendor/three/LICENSE)). Inter and Overpass: SIL Open Font License 1.1
  ([fonts/OFL-Inter.txt](fonts/OFL-Inter.txt), [fonts/OFL-Overpass.txt](fonts/OFL-Overpass.txt)).
- Full map of materials and licences: [LICENSING.md](LICENSING.md) · city and data notice: [NOTICE.md](NOTICE.md).

This project is not affiliated with or endorsed by Mr.doob, Kamil, any rider, the City and County of San Francisco,
or any manufacturer or brand. This is a game, not real-world EUC riding instruction.
