# Crissy Field and the Presidio Main Post

The Golden Gate Promenade alignment follows the two **GOLDEN GATE PROMENADE TRAIL**
lines in the City and County of San Francisco's [bikeway network](https://data.sfgov.org/Transportation/SFMTA-Bikeway-Network/ygmz-vaxd).
The two directions of the survey duplicate each other. The game uses one
simplified centreline and an estimated 6 m width. Where the survey overlaps
Marine Drive or Yacht Road, the game path ends at the back of their sidewalks.
The public roads retain their surveyed geometry. The Main Parade lawn occupies
the interior of the block between Montgomery, Sheridan, Anza and Lincoln.

The four-metre promenade shelf uses USGS bare-earth samples to fit the long
profile. Its banks return to the existing regional terrain; the prescribed
grades, retained walk and bridge are game geometry. Neither the street grid
nor the shore classification is regenerated. To reproduce the two inputs,
run `tools/dem-patch.mjs` at `--cell 4` for the inclusive rectangles
`-6224,-2304,-5232,-1520` and `-5232,-2016,-3992,-1064`. Pass the west and
east output paths, in that order, to `tools/build-presidio-ground.py --check`
with NumPy and SciPy available. The binary header identifies both input
files by SHA-256.

The five Montgomery Street barracks use the existing regional footprint boxes
and roof elevations. The front and rear boxes for the same building are
combined: from north to south the source ordinals are 81830/81831, 81826,
81834/81833, 81836/81835 and 81838/81837. Roof pitch, porch dimensions,
window spacing, colours and the exact limits of grass are visual estimates.

The western wood-frame store uses regional box 103205. The bay of Mason
Street hangars uses 81823, 81827, 81840 and 81845. Each substitutes only its
own box, keeps its centre, orientation and roof elevation, and receives a new
solid shell. Gable spans, entrance divisions and clerestory spacing are
estimates from H1. Torpedo Wharf's timber construction and fishing head
are inferred from W1; its ramp meets the promenade edge rather than extending
the public Marine Drive carriageway into the bay.

Six Funston Avenue houses replace paired regional boxes: 81726/81727,
81732/81733, 81736/81737, 81741/81742, 81743/81744 and 81745/81746.
The Officers’ Club replaces 81644; three halls leave a court inside the
surveyed extent. The veranda dimensions and division into wings are estimates.
The north and south sections of the Halleck approach meet opposite sidewalks
on Old Mason link 1865. Its south end meets Halleck link 2445.

Reference photographs (studied, not shipped):

- [Golden Gate Bridge from Crissy Field](https://commons.wikimedia.org/wiki/File:Golden_Gate_Bridge_from_Crissy_Field-3.jpg), Yair-haklai, CC BY-SA 4.0. Aggregate path, palms and waterfront view.
- [Main Post at the Presidio](https://commons.wikimedia.org/wiki/File:Main_Post_at_the_Presidio_(8357c0e4-cd73-b7a1-487d-22bcf49052f8).jpg), National Park Service, public domain. Brick, contrasting trim and raised full-length porches.
- [Crissy Field through northern waterfront](https://commons.wikimedia.org/wiki/File:Crissy_Field_through_northern_waterfront,_San_Francisco,_aerial.jpg), Dicklyon, CC BY-SA 4.0. Relationship between airfield, marsh, beach and marina.
- [Presidio of SF, Anza Street](https://commons.wikimedia.org/wiki/File:Presidio_of_SF_Anza_St._1.JPG), BrokenSphere, CC BY-SA 3.0. Main Post grounds and planting context.
- [A Bridge, Tunnel, and Pier Meet in the San Francisco Bay](https://commons.wikimedia.org/wiki/File:A_Bridge,_Tunnel,_and_Pier_Meet_in_the_San_Francisco_Bay.jpg), Ryan Flores, CC BY-SA 4.0. Torpedo Wharf, western shore and Fort Point.
- [Crissy Field Marsh](https://commons.wikimedia.org/wiki/File:Crissy_Field_Marsh_(16858p).jpg), Rhododendrites, CC BY-SA 4.0. Tidal mud, low grass and lagoon edge.
- [Crissy Field Hangars](https://commons.wikimedia.org/wiki/File:Crissy_Field_Hangars_2006_(5521526753).jpg), Bill Larkins, CC BY-SA 2.0. Tall sliding doors, pale walls and red roofs.
