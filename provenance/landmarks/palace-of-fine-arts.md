# Palace of Fine Arts

## Facts
- Coordinates 37 48 10 N, 122 26 54 W (Wikipedia); OSM way 288371295 at 37.802918,-122.448385 (height 48 m, start_date 1915).
- Built 1915 for the Panama-Pacific International Exposition (Bernard Maybeck); demolished 1964 and rebuilt in poured-in-place concrete and steel, 1964-1974.
- Rotunda: 162 ft (49 m) high, open; octagonal with eight piers; hemispherical dome with eight coffered insets. Diameter UNKNOWN. A search summary mentions another source giving 135 ft; Wikipedia and a state historic survey give 162 ft.
- Colonnade: a pergola/colonnade about 1,100 ft (340 m) wide around the rotunda and lagoon (Wikipedia: "wide, 1,100 ft pergola around a central rotunda"). Column height UNKNOWN. A search summary mentions Corinthian columns and "30" (not verified).
- Lagoon: small artificial lagoon in front (east side of the rotunda); reflects the buildings.
- Exhibition hall: large curved (semicircular) building behind the colonnades, separated from the lagoon by them; now houses the Exploratorium (1969-2013) and the 966-seat Palace of Fine Arts Theatre. Dimensions UNKNOWN.
- Site: about 17 acres (search summary).

- OSM details: main way 288371295 (building=temple, height 48 m). Rotunda parts: dome part way 456820271 (height 51 m, min_height 25 m, dome roof 2 m) centred 37.802918,-122.448404; drum part 456820274 (40 m, min 25 m); part 1549377350 (35 m, min 25 m); seven 'column' parts of height 36 m (ways 1549377328, 1549377331, 1549377334, 1549377335, 1549377338, 1549377341, 1549377345) plus a 36 m part 1549377344, arranged around the rotunda and the colonnade ends (so colonnade/rotunda columns about 36 m tall in OSM; this looks too tall for plain colonnade columns and may be the rotunda piers); lagoon-side colonnade/pergola parts 17 m tall (ways 1550664397, 1550664399, 1550664401) and 12 m (ways 1550664405-1550664409); exhibition hall roofs 'building=roof' 19-21 m (ways 288371306, 288371310, 288371313, 288371314); small pavilions 1-5 m.

- OSM footprint of way 288371295 (rotunda and colonnade shell, minimum bounding rectangle): 67.4 x 58.3 m (221 x 191 ft).

## Sources
- https://en.wikipedia.org/wiki/Palace_of_Fine_Arts (opened)
- Search results (pages not opened): https://demo2.parks.ca.gov/pages/1067/files/CHL_San%20Francisco_Palace%20of%20Fine%20Arts.pdf , https://sah-archipedia.org/buildings/CA-01-075-0036
- OpenStreetMap via Overpass (way 288371295)

## Historical upstream model (P5)
OSM's parts: rotunda drum and dome to 51 m, its 36 m piers, the two long curved bands as the pergola colonnade (columns every 4 m under a 3.5 m entablature). **Estimates:** stone and dome colours (from photographs), column spacing. **Not modelled:** the lagoon and the exhibition hall. Stands on the interim region ground (PLAN P5-1).
> Retained upstream model/source notes; see [provenance scope](INDEX.md).

## Current garden and architecture

The eight open arches, shallow dome, paired columns and two pergolas use the landmark pin, the retained hall footprint and centre lines fitted to the DataSF SF16 buildings. The Full tier adds sculpted planter groups, attic panels and three rings of recessed coffers. Column spacing, sculpture, colours, hall bays and lighting are estimates from photographs. The reflected elevation is an approximation projected onto the lagoon, rather than a second rendering of the scene.

The Full terrain patch is 145 × 201 samples at 2 m spacing from USGS `USGS_1M_10_x54y419_CA_SanFrancisco_B23.tif` (NAVD88 metres, public domain). Its header identifies the exact source SHA-256. The flat water returns are about 1.64 m; the water plane is set at 1.82 m so that it intersects the sloping bank. Light builds a coarse bowl without requesting the USGS patch. Both use the same public walks, architecture and bank recovery. The paths follow the water contour and the positions of Baker, Lyon and Marina streets; the garden boundary is fitted inside DataSF Recreation and Park property 111. Path widths, planting, the small planted island, furniture and the finish of the walks are estimates.

The three approach mouths use the park side of the mapped Marina, Lyon and Baker sidewalk profiles. Both terrain grids grade the full paving width, with a four-metre planted transition beyond the last supporting triangle. Beyond 600 m, the rotunda and arm silhouettes and a 16 m ground grid replace the detailed grounds.

Reproduce the patch with `node tools/dem-patch.mjs --rect -4208,-1784,-3920,-1384 --cell 2 --out data/patches/palace.bin`; append `--check` to compare bytes. `tools/compress-data.mjs --check` checks its delivery copy. Data sources and regional attribution also apply: [data sources](../data-sources.md).

The two-tone finish follows reference 101 and details 003–005: burnt terracotta shafts, ochre-buff trim, shaded attic reliefs and a weathered pink-orange dome. The fixed garden planting frames the openings seen in 101 and 006. Species, heights and individual trunk positions are visual estimates; the Full trees reuse regional leaf cards and trunk registration. The lagoon reflects the preset sky and a simplified west-bank elevation; 008 is the nighttime reference.
