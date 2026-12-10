# Credits

PARADISE LOST is an original game. The terrain, roads, procedural buildings, vehicles, people, music and sound effects are generated in code.

## Surface materials

The photo-scanned PBR materials in `public/materials/` (albedo, normal and AO/roughness/metal maps) come from [Poly Haven](https://polyhaven.com) and are licensed [CC0 1.0](https://creativecommons.org/publicdomain/zero/1.0/) (public domain). No credit is required; we credit them gladly. `tools/fetch-materials.mjs` downloads them and converts them to 1024 px WebP.

| Material | Authors | Source | Used as |
|---|---|---|---|
| White Stucco | Amal Kumar | https://polyhaven.com/a/white_stucco | `stucco` — Smooth white stucco (Deco, MiMo, houses; tinted pastel) |
| White Stucco 02 | Dimitrios Savva | https://polyhaven.com/a/white_stucco_02 | `stucco2` — Textured stucco (midrise, older buildings) |
| Painted Plaster Wall | Amal Kumar | https://polyhaven.com/a/painted_plaster_wall | `plaster` — Painted render (towers, condos) |
| Concrete Wall 008 | Dario Barresi, Charlotte Baglioni | https://polyhaven.com/a/concrete_wall_008 | `concrete` — Exposed formwork concrete (towers, garages) |
| Concrete Tile Facade | Charlotte Baglioni | https://polyhaven.com/a/concrete_tile_facade | `panel` — Dark rainscreen panels (modern facades, spandrels) |
| Red Brick | Rob Tuytel | https://polyhaven.com/a/red_brick | `brick` — Red brick (Eastside, industrial) |
| Terrazzo Tiles | Amal Kumar | https://polyhaven.com/a/terrazzo_tiles | `terrazzo` — Terrazzo (Deco bases, plazas) |
| Corrugated Iron 02 | Jenelle van Heerden, Sergej Majboroda | https://polyhaven.com/a/corrugated_iron_02 | `corrugated` — Corrugated metal (warehouses, sheds) |
| Clay Roof Tiles 02 | Amal Kumar | https://polyhaven.com/a/clay_roof_tiles_02 | `rooftile` — Clay barrel roof tiles (houses) |
| Roof 09 | Rob Tuytel | https://polyhaven.com/a/roof_09 | `rooftile2` — Weathered roof tiles (older houses) |
| Concrete Floor Worn 001 | Dimitrios Savva, Rico Cilliers | https://polyhaven.com/a/concrete_floor_worn_001 | `roofflat` — Flat roofs |
| Clean Asphalt | Dimitrios Savva | https://polyhaven.com/a/clean_asphalt | `asphalt` — Asphalt (roads) |
| Concrete Pavement | Charlotte Baglioni | https://polyhaven.com/a/concrete_pavement | `pavement` — Concrete sidewalk slabs |
| Grass Ground | Charlotte Baglioni | https://polyhaven.com/a/grass_ground | `grass` — Grass |
| Coast Sand 03 | Rob Tuytel | https://polyhaven.com/a/coast_sand_03 | `sand` — Beach sand |
| Wood Floor Deck | Dimitrios Savva | https://polyhaven.com/a/wood_floor_deck | `wood` — Wood decking (docks, decks) |

Screen-space ambient occlusion uses [N8AO](https://github.com/N8python/n8ao) by N8python (ISC licence).

## Building models

The modelled buildings in `public/models/` are derived from these works. All are licensed under [Creative Commons Attribution 4.0](https://creativecommons.org/licenses/by/4.0/). They were converted by `tools/optimize-models.mjs`: transforms baked, re-scaled to metres, meshes merged and simplified, normal and metal-roughness maps removed, textures resized to 512 px WebP. They are tinted and lit by the game's own shader.

| Model | Author | Source | Used as |
|---|---|---|---|
| Building - beveled corners - shiny | MozillaHubs | https://sketchfab.com/3d-models/building-beveled-corners-shiny-c966bde825cd4254841a0e8b9252eee8 | `mz_bevel` |
| Building - octagonal - shiny | MozillaHubs | https://sketchfab.com/3d-models/building-octagonal-shiny-85dab84154c24e569e62a8dabfd4c8cb | `mz_octa` |
| Building - square - steeple top | MozillaHubs | https://sketchfab.com/3d-models/building-square-steeple-top-bb7b29c238484c3281d1d8033a29583e | `mz_steeple` |
| Building - stretched octagonal - tier | MozillaHubs | https://sketchfab.com/3d-models/building-stretched-octagonal-tier-0915a9de42a040b39a570ad091021527 | `mz_tier` |
| Modern Night Building (Game-ready) | Ishxxn | https://sketchfab.com/3d-models/modern-night-building-game-ready-b43db251a478413b987f15daa37b44b5 | `night_tower` |
| High Rise Building | Lahori 3D | https://sketchfab.com/3d-models/high-rise-building-ae6ce5444bc3478a89a72416a5ebc03b | `teal_tower` |
| High rise building (improved SketchUp reupload) | bean | https://sketchfab.com/3d-models/high-rise-building-improved-sketchup-reupload-b05e137cee37443e91d750cd9e86d91d | `white_condo` |
| High Rise Office Building | Arsen Ismailov | https://sketchfab.com/3d-models/high-rise-office-building-3db1659ca3984bdbb18d9d3838095bea | `office_block` |
| High Rise Building Props | VertaScan | https://sketchfab.com/3d-models/high-rise-building-props-adc2f3679d364051a6a707cc79ad62d5 | `twin_glass` |
| Game Ready Mid Poly Building | ModelMaker | https://sketchfab.com/3d-models/game-ready-mid-poly-building-dc4f6a49d8a7462b9349936b8dc7256e | `classic_block` |
| 3D Lowpoly Game Ready Buildings | Sohail Danish | https://sketchfab.com/3d-models/3d-lowpoly-game-ready-buildings-9bf152962fae47e5b9b8bae2741ec118 | `stripe_tower`, `podium_tower`, `deco_spire`, `twin_bridge`, `grey_tower` |
| commercial building concept | VertaScan | https://sketchfab.com/3d-models/commercial-building-concept-480a1743bf364e629cc5a63aef139fb6 | `glass_atrium` |
| Yyldyz Hotel high polygon architectural Building | menarzuw | https://sketchfab.com/3d-models/yyldyz-hotel-high-polygon-architectural-building-65c71f74ffca4cba9d736a7ee571df41 | `sail_hotel` |
| Parametric high-rise building | randum | https://sketchfab.com/3d-models/parametric-high-rise-building-e6188bfc730b4d1092e34392ca25dc13 | `helix_tower` |

The source files in `Models/` that are not listed here (vehicle and avatar models, an unattributed OBJ and a texture archive) are not used by the game.
