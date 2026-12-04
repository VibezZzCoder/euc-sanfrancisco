# Golden Gate visitor areas: full-tier bare earth

Source: USGS 3D Elevation Program, 1 m product, public domain, NAD83 UTM zone 10N, NAVD88 heights in metres. The exact source filenames and SHA-256 digests are embedded in each raw `SFB1` header. Primary survey: `CA_SanFrancisco_B23`, tile `x54y419` (`34ade3c7249f61ac8d8eaf7973f67c9e5c3304ec9d4500dcb79d11b332cb9957`). Secondary: `CA_NoCAL_Wildfires_B5b_2018` for the south; `CA_NoCal_Wildfires_B5b_QL1_2018` for Marin. Both products have zero missing samples. Mapped water uses the committed regional shoreline mask (City and County of San Francisco; © OpenStreetMap contributors, ODbL), SHA-256 `7aee37cbb9fd4dc6dcf376671c9a22a6f4e4b4785b092d518f2325bbc88a68d6`.

| Raw file in `data/patches/` | Inclusive world rect (x0,z0,x1,z1) | Grid | Raw SHA-256 |
|---|---|---|---|
| `golden-gate-south.bin` | -6752,-2528,-6376,-1952 | 189 × 289 at 2 m | `478e6e7fef35cc3ee49dd5b5bcaff9ad1024952531c8005616c74953ab2cd2bf` |
| `golden-gate-marin.bin` | -7152,-5016,-6512,-4624 | 321 × 197 at 2 m | `d45f099b18f27d1fc017240de357b461778c8c86fce75ef38f4c5fecbf2880bb` |
| `golden-gate-flank.bin` | -7248,-4624,-6672,-4176 | 145 × 113 at 4 m | `408d80f9e4c1f3ea601a0a86c1983a3db001d0259b0becca0ce4fb9deb59b4c4` |

Reproduce using `tools/dem-patch.mjs` from the `city-data` branch, with the documented source tiles in `data/raw/dem/`: `node tools/dem-patch.mjs --rect=<rect> --cell <grid-spacing> --out data/patches/<file> --check`. Omit `--check` to write the output, then run `node tools/compress-data.mjs`. The exposed flank uses the same two surveys as Vista Point, with zero missing nodes. Its 4 m spacing follows the visible coastal relief without paying for car-park-scale resolution across the hillside.

The game decodes one shared Float32 height field per site. A 16 m border eases into the existing regional triangles. The narrow strips beneath the playable bridge landings retain their earlier profile and blend back to measured terrain. Fine terrain is not a model of a bridge deck, seawall masonry, building height or surveyed kerb. The visitor-area layouts and vegetation placement are estimates. The Light tier uses the existing lightweight terrain without fetching these files.
