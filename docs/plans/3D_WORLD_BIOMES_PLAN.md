# Maze-First 3D World Biomes Plan

Status: In progress, 2026-12-16  
Scope: Visual worlds for **2.5D Adventure** and **3D First Person**; 2D Classic and
shared gameplay rules are out of scope.

## Implementation checkpoint — 2026-12-16

Phase 0's foundation and the first part of the Verdant Ruins vertical slice are
implemented on branch `feature/3d-world-biomes`:

- `src/client/worlds/BiomeRegistry.js` — declarative biome/alias registry.
  `forest` resolves to `verdant-ruins`; `earth`, `desert`, `sandstone` and
  `canyon` resolve to `sunstone-canyon`; `crystal` and other ice/glacier
  aliases resolve to `frostspire`; `stone`, `highland`, `meadows` and
  `green-hills` resolve to `highland-meadows`. Kitless themes such as `city`
  return null and keep the legacy wall renderer.
- `src/client/worlds/WorldComposer.js` — pure, deterministic planner producing
  barrier runs, landmark anchors, horizon/ground/atmosphere ids and validation
  helpers. It is runnable in Node and uses no `Math.random()`.
- `src/client/worlds/EnvironmentGeometry.js` and `EnvironmentLayer.js` — the
  Three.js builder and lifecycle owner for the Verdant Ruins kit: procedural
  mossy masonry and hedge barriers, tree landmarks, generated ground and
  360-degree horizon art, leaf motes, and strict disposal of owned resources.
- `RendererThreeJS` now routes supported biomes through the environment layer
  and keeps the original merged-instanced walls, legacy floor and legacy city
  path as an explicit fallback. Camera wall occlusion still uses the same
  authoritative wall grid.
- The client stores the walls event's shared spawn anchor in `gameState` so
  landmark placement is consistent for every client in a room. `?biome=verdant-ruins`
  is available for visual QA; normal play resolves the biome from mission theme.

Automated coverage added: `npm run test:world-composer` (pure barrier/landmark
contracts, determinism, all six generated map styles) and
`npm run test:world-layer` (both 3D modes, forest alias, open layout, legacy
fallback, and WebGL context recovery with the environment active). Screenshots
are written to `output/web-game/world-layer/`.

Still to do for the full Phase 1/2 gate: real-phone profiling, explicit mission
biome metadata, authored GLB landmarks/KTX2 atlases, and the wave-2 biomes. All
three pilot kits (Verdant Ruins, Sunstone Canyon, Frostspire) now have
procedural art, plus the bonus Highland Meadows kit.

### Sunstone Canyon checkpoint — 2026-12-16

The second pilot biome is implemented procedurally on the same branch:

- `sunstone-canyon` kit in `BiomeRegistry.js` with its own barrier families,
  heights, landmark contract, ground/horizon/ambient ids and warm atmosphere.
  `earth` (used by chapter 0 intro-01 and chapter 2) now resolves to this kit.
- `EnvironmentGeometry.js` builds terraced sandstone cliffs with two inset
  stratum slabs, sunbrick ruins with broken crenellation blocks and occasional
  teal glazed cap tiles, a four-pier sun arch with golden sunstone, packed-sand
  ground art, a turquoise-sky/mesa/sun horizon strip with a distant natural
  arch, and dust motes.
- Procedural only for now: no authored GLB/KTX2 landmark or texture assets yet.
- Coverage added: Sunstone composition checks across all six generated map
  styles in `test/world-composer-test.js`; `test-world-layer.mjs` now exercises
  the `earth` alias in 2.5D, Sunstone in first person, and keeps the legacy
  fallback test on the kitless `stone` chapter. Review screenshots live in
  `output/web-game/sunstone-review/`.

Still to do for Sunstone: real-phone review, authored or higher-detail landmark
and texture treatment, and explicit per-mission biome metadata so generated
missions can request this kit directly.

### Frostspire checkpoint — 2026-12-16

The third pilot biome is implemented procedurally on the same branch:

- `frostspire` kit in `BiomeRegistry.js` with a cold twilight atmosphere,
  frosted-masonry and ice-crystal barrier families, a frost-spire landmark,
  frosted-slate ground, aurora horizon and falling snow. `crystal` (used by
  chapter 3 and chapter 5) now resolves to this kit.
- `EnvironmentGeometry.js` adds snow-capped frost masonry with icicles and
  snow-topped battlements, faceted ice-crystal clusters, a tall crystal-spire
  landmark with satellite shards, dark slate/frost ground, and an aurora and
  glacier-peak horizon strip.
- `EnvironmentLayer.js` now supports a falling snow ambient motion in addition
  to the floating leaf/dust motes.
- Barrier geometry was simplified after the first render pass to keep the
  frostspire environment inside the triangle budget on the densest city maps.
- Coverage added: Frostspire composition across all six generated map styles in
  `test/world-composer-test.js`; `test-world-layer.mjs` now exercises the
  `crystal` alias in 2.5D and Frostspire in first person. Review screenshots
  live in `output/web-game/frostspire-review/`.

Still to do for Frostspire: real-phone review, authored/higher-detail landmark
and texture treatment, and explicit per-mission biome metadata. This completes
the three-biome pilot art pass; the next gate is the phone performance review
before wave 2.

### Highland Meadows checkpoint — 2026-12-16

A bonus fourth kit was added for green hills, rocks and cliffs:

- `highland-meadows` in `BiomeRegistry.js` with the previously kitless `stone`
  theme (chapter 1) plus `highland`, `meadows`, `hills`, `green-hills`,
  `grassland` and other aliases.
- `EnvironmentGeometry.js` adds two barrier families:
  - `grassy-hill` — a lowered turf core with rounded, wildflower-dotted hill
    mounds supplying the rolling crest.
  - `limestone-cliff` — a gray limestone body and top with inset rock shelves,
    crag teeth, small turf patches and scattered moss.
- Landmark `stone-circle` — a stone henge/trilithon gate braced by a broad
  centre stone, low ring stones, boulders and wildflowers on a rock-and-turf
  plinth.
- Bright meadow ground texture with flat stones, ripples and four wildflower
  colors; a daytime horizon of cumulus clouds, blue-green downs, gray crags and
  tree clumps; golden pollen motes.
- `stone` maps to this biome; `city` and other still-kitless themes keep the
  legacy fallback. Tests cover the alias, a direct first-person override, and a
  dense-city budget regression (roughly 25.7k environment triangles on the
  tested city mission).

Still to do for Highland Meadows: real-phone review, authored/higher-detail
landmark and texture treatment, and explicit per-mission biome metadata.

Review screenshots live in `output/web-game/highland-review/`.

## Decision summary

1. **Keep Three.js.** The game already has a working Three.js/WebGL2 renderer,
   three camera modes, asset loading, context-loss recovery, and phone budgets.
   There is no reason to replace it with a new engine to add better worlds.
2. **Make the maze the world, not an obstacle in front of a landscape.** Generate
   every barrier from the authoritative wall cells, then put the landscape *on*
   those barriers, *above* them, and *behind* them. Never make the maze look
   spacious by removing its walls.
3. **Use a small biome kit, not one-off scenes.** A biome supplies a barrier
   language, ground treatment, landmark, horizon, palette, and optional ambient
   effect. The same kit must handle maze, street, and courtyard layouts.
4. **Pilot three biomes before building six.** Proposed first wave:
   Verdant Ruins, Sunstone Canyon, Frostspire. Wave 2: Tideglass Shore,
   Emberfall, Skyhold.
5. **Use open-source tools end to end.** Blender 5.2 LTS for authoring,
   Material Maker for procedural textures, glTF-Transform + meshoptimizer + KTX2
   for optimization, and Three.js add-ons at runtime. No paid engine or asset
   service is required for the world system.

## 1. What exists today

The current game is a strong base for this plan, but the 3D world layer is still
largely a flat stage.

- The authoritative maze is a boolean grid, shared by the server and clients.
  Players and monsters are **48 px wide**, the grid cell is **25 px**, and
  corridors therefore need to be at least two cells wide. The existing map
  generators already account for this, for example the labyrinth generator uses
  3-cell-wide paths. See [`Constants.js`](../../src/shared/Constants.js) and the
  generators in [`src/shared/map-generators/`](../../src/shared/map-generators/).
  All player, monster, bullet, and line-of-sight rules use this wall data.
- [`RendererThreeJS.js`](../../src/client/RendererThreeJS.js) renders the world in
  Three.js with an elevated chase camera and an eye-level first-person camera.
  Walls are merged and drawn as instanced boxes; the floor is one 3000 x 3000
  flat plane. The city theme has a special building kit, while other themes are
  mostly colour changes. The floor, fog, and a handful of wall/fog colours are
  the visual environment today.
- The 3D theme switch only recognizes `stone`, `earth`, `crystal`, and `city`.
  Other values fall back to stone. The 2D palette table does not define `forest`,
  even though forest is used as a chapter theme. A chapter intended to feel like
  a forest currently looks like generic stone.
- The generated-mission compiler forces compact worlds to `open` regardless of
  the requested layout. In the current working tree all **118** missions under
  `missions/generated/` use `mapStyle: "open"`, while their narrative `theme`
  values (desert, arctic, reef, jungle, volcano, and so on) never become a visual
  biome. These are test missions today, but the same pipeline drives authored
  content.
- Measured locally, approximate blocked-cell coverage by map style is:

  | Style | Blocked cells | Character |
  |---|---:|---|
  | `classic` | ~81% | dense room-and-corridor maze |
  | `narrow` | ~86% | constrained corridors |
  | `labyrinth` | ~27% | long winding 3-cell corridors, very few rooms |
  | `open` | ~8% | scattered buildings, mostly open field |
  | `city` | ~29% | street grid with solid houses |
  | `village` | ~10% | open village |

  Coverage is a useful audit signal, not a quality target. The important point
  is that most generated content currently sits at the sparse end of the range.
- The current performance contract is **30 fps sustained for ten minutes,
  at most 100 draw calls and 150,000 visible triangles, no real-time shadows, and
  a 48 MB texture target / 64 MB hard cap** for the lowest supported phone. A
  recent light test measured 13 calls and about 7,800 triangles, so there is
  headroom, but not enough to fill the scene with high-poly scenery. See
  [`LOW_POLY_3D_TECHNICAL_DESIGN.md`](LOW_POLY_3D_TECHNICAL_DESIGN.md) and
  [`LOW_POLY_3D_PHONE_PROFILE.md`](LOW_POLY_3D_PHONE_PROFILE.md).

### The two gaps this plan closes

1. **Maze and barrier integrity are not expressed visually.** A wall exists in
   collision but often reads as an untextured rectangular prism. When a map is
   mostly empty, there is no convincing geography to make it feel like a place.
2. **Content metadata and layouts do not carry a world.** Biome, map layout, and
   narrative theme are tangled together. Generated content has narrative themes
   but no visual biome, and most generated layouts are forced to the sparsest
   map style.

## 2. Non-negotiable rules

### 2.1 The maze is the world

- `walls` and `wallGrid` remain authoritative. The visual layer never creates,
  removes, moves, or hides collision.
- A biome may change the *appearance* of a wall, never its footprint or its
  gameplay meaning.
- Layout choice is separate from biome choice. A forest can be a maze, a city can
  be a labyrinth, and a canyon can be a courtyard. Selecting a biome must never
  make the game more open.
- Scenery outside the playable area, horizon art, and objects above head height
  have **no collision**. They are not counted as barriers.

### 2.2 Barriers must look like barriers

Every blocked cell must have an honest visual equivalent:

1. It covers the full collision footprint at ground level.
2. It is at least solid-looking head height. The first-person eye height is 54
   units and normal walls are 72 units high; a barrier should generally be at
   least 72 units high, with 64 as an absolute floor.
3. It has no ground-level door, gap, arch, ladder, or low vaultable-looking wall
   unless that cell is genuinely open in the wall grid.
4. It is not made of see-through or "maybe I can walk through that" material.
   Use opaque forms, including for magical or energy barriers.
5. It reads as solid through silhouette, value contrast, and a grounded base
   (contact darkening or baked ambient occlusion), even without shadow maps.
6. It cannot be mistaken for background scenery. The boundary of the playable
   area is a real rendered barrier, not a horizon picture.

Correspondingly:

- **No invisible barriers.** Every collision wall must have visible mass.
- **No false doors or gaps.** A doorframe may frame a real opening (a cell that
  is open in the grid); never decorate a solid wall with an enterable-looking
  doorway.
- **No floor-level protrusions into walkable cells.** Bases and trim must stay
  inside the collision rectangle. Roots, canopies, arches, and other overhangs
  are welcome only above head height, and must not imply a blocked passage.
- **No gameplay props in corridors.** Markers, collectibles, and NPCs are
  gameplay objects. Visual props live on blocked cells or outside the playable
  area, except for flat ground decals that cannot be mistaken for obstacles.

### 2.3 Worlds must be shared and deterministic

All players in a multiplayer room see the same maze. Worlds must therefore be
derived from data every client already receives (the wall list and mission
configuration), not from unseeded local randomness. A stable hash of the mission
id plus the wall/collision data is sufficient until seeded maps exist. Visual
landmarks and barrier variation must use that same seed on every client.

## 3. World architecture

```text
Mission config (biome + layout + optional seed)
                  │
                  ▼
       Authoritative map generator
         walls / wallGrid / spawn
                  │
                  ├──────────────┐
                  ▼              ▼
       WorldComposer (client, visual only)     Gameplay systems (unchanged)
         ├─ BarrierPlan                         ├─ movement/collision
         ├─ GroundPlan                          ├─ monsters/bullets
         ├─ LandmarkPlan                        ├─ collectibles/NPCs
         └─ SceneryPlan                         └─ quiz/network state
                  │
                  ▼
       World geometry layers (Three.js)
         barriers, ground, landmarks, horizon, ambient
                  │
                  ▼
       Existing 2D HUD / quiz canvas (unchanged)
```

### 3.1 Layer A: authoritative maze

The map generator's wall array and boolean grid stay as they are. The composer
does not edit them. Collision, bullet blocking, monster movement, and the
first-person camera wall test all continue to use the existing wall data.

### 3.2 Layer B: barrier mass

Barriers are built from the wall cells, with two families:

- **Thin barrier runs** (one or two cells thick, the normal maze wall): generated
  procedurally as ribbons or clusters along contiguous wall runs. Examples:
  mossy ashlar, clipped hedge, sandstone cliff, crystal spine, coral wall,
  basalt colonnade, cloudstone rampart.
- **Block barriers** (larger solid footprints, or explicit building footprints):
  building-like masses, rock outcrops, giant trees, sunken temples. These need a
  solid footprint check, not just a visual bounding box.

A footprint-aware composer chooses the family from the actual wall shape. A
one-cell-wide labyrinth wall cannot carry a large building base. A 9 x 9-cell
solid block can. In all cases, the geometry below head height stays within the
solid cells.

The cheap and flexible default is **procedural barrier geometry in code**:
extruded runs with bevels, top crests, varied heights, and shared-material
vertex colours. This automatically fits every generated map and avoids building
a module for every permutation. Blender is used for the higher-value pieces:
landmarks, special block structures, and far scenery.

Barrier beauty comes from:

- a legible base, body, and crest, rather than one flat box;
- silhouette changes along a run (crenellations, foliage crowns, jagged rock,
  broken ends) that never open a ground-level gap;
- material identity in a small atlas (stone joints, planks, roots, coral) that
  remains readable in first person;
- broad colour variation through vertex colours, not per-object materials;
- occasional overhead features (tree crowns, arches, roots) placed *above*
  corridors as framing, while keeping the floor and collision footprint clear.

### 3.3 Layer C: ground and path

The ground is a flat, walkable plane because gameplay is planar. Beauty should
come from colour and large, quiet pattern, not from height changes that would
contradict collision.

- One ground material per biome, with a subtle seamless tile and broad tonal
  patches. Avoid high-frequency noise and dark puddles that could look like pits.
- Clear value separation: paths and walkable ground are lighter than barrier
  bases. Actors and effects are brighter still.
- Use `map.paths` where a generator provides it; otherwise edge treatment and
  ground detail should follow the wall network. Do not paint false crossable
  lines through walls.
- Ground decals may be added flat, but no ground-clutter meshes in walkable
  cells.

### 3.4 Layer D: landmarks and vertical silhouette

Landmarks do most of the work of making a maze feel like a world: a giant tree
above a hedge maze, a sun-arch above a canyon wall, a crystal spire rising from
a solid block, or a distant temple tower.

- 2–4 landmarks per map, placed on existing solid footprints (or via a narrow
  support rising from a wall run with all wider parts above head height).
- At least one landmark should be visible from the spawn area in the 2.5D camera
  orientation. Landmarks are also wayfinding anchors.
- Landmarks live in blocked cells or outside the playable region. They never
  replace a floor area or create a new obstacle.
- Use a short landmark palette: one dominant silhouette, one accent colour, one
  cheap emissive detail. They must read at 400 x 600 phone size.
- Authored in Blender, optimized into GLB, instanced where repeated. Landmark
  budgets are deliberately small (see section 6).

### 3.5 Layer E: horizon and scenic backdrop

A 3000 x 3000 world cannot show its distant edge from the middle on a phone.
Large terrain meshes are also expensive and can conflict with short first-person
fog. Use two complementary, non-colliding layers:

1. **A seamless 360-degree horizon matte** behind everything: a low-resolution
   painted/render strip showing the biome's distant place (treetops and broken
   aqueducts for Verdant Ruins, mesas for Sunstone Canyon, glacier peaks for
   Frostspire, and so on). It is rendered inside a large sky cylinder or dome
   with `fog: false` so it remains readable in both camera modes. This is one
   draw call and gives every map an immediate sense of place.
2. **Optional near-backdrop 3D forms** outside the playable boundary: a handful
   of merged meshes for a treeline, sea stacks, or a distant range. These provide
   parallax near the boundary but are never required for the look. They do not
   collide and stay out of the playable region.

The horizon screen is a support layer, not a replacement for real barriers.
Every biome must still have modelled walls, landmarks, and ground in the
playable region. The horizon texture must be seamless at the wrap point and
match the fog colour at the horizon line.

Sky treatment can remain a background colour or a simple vertex-colour dome. Do
not add an HDRI/PMREM pipeline for this.

### 3.6 Layer F: ambient motion (optional)

Sparse, cheap atmosphere: leaf or pollen motes, dust specks, snow, bubbles,
rising embers, or high cloud wisps. One small particle system per map, around
40–80 points, disabled on the lowest quality tier if needed. No full-screen fog
planes, alpha-heavy foliage, or per-frame geometry creation.

### 3.7 Data contract sketch

A biome definition should be data, not a switch statement in the renderer:

```json
{
  "id": "verdant-ruins",
  "label": "Verdant Ruins",
  "barrierFamilies": {
    "thin": ["mossy-masonry", "hedge-ribbon"],
    "block": ["cloister-block", "great-root-block"],
    "boundary": "forest-wall"
  },
  "ground": "moss-and-flagstone",
  "atlas": "worlds/verdant/atlas.ktx2",
  "horizon": "worlds/verdant/horizon-360.ktx2",
  "landmarks": ["worlds/verdant/landmark-great-tree.glb"],
  "ambient": "leaf-motes",
  "fog": { "color": "#b8d6b0", "near": 620, "far": 1450 }
}
```

The mission supplies an explicit biome id separate from `mapStyle`; the renderer
reads the biome registry, builds a visual plan, and falls back to the existing
stone look with a diagnostic warning if a kit is missing. Unknown biome values
must never silently borrow an unrelated biome's look.

## 4. Art direction

### 4.1 Visual target

**Bright, faceted storybook adventure** with sacred imagery and a sense of
wonder, not generic dark dungeon horror. Large readable shapes, a limited
palette, strong silhouettes, warm/cool contrast, and a few carefully placed
landmarks. The existing authored monsters are already stylized low-poly, so the
environment should sit beside them rather than trying to be photoreal.

Five axes make a biome recognisable:

1. barrier silhouette and material;
2. ground colour and pattern;
3. landmark/skyline;
4. sky and horizon colour;
5. small ambient motion.

Changing only the tint of the stone walls is not variety.

### 4.2 Readability hierarchy

At normal phone size and during combat:

- **Actors and pickups** are the brightest, highest-contrast elements, with
  existing rim/emissive cues preserved.
- **Walkable ground** is mid-value and relatively quiet.
- **Barriers** are darker or more saturated masses with clear top edges.
- **Horizon and far scenery** are lowest contrast and close to fog colour.
- Landmarks carry the strongest accent colour but sit above the playable layer,
  so they do not compete with targeting.

In first person, wall faces fill most of the view, so materials must hold up at
close range. In 2.5D, wall tops and the skyline matter most. Every biome kit must
be reviewed in both views.

### 4.3 Biome slate

The first wave deliberately spans green, warm mineral, and cold mineral worlds.

| Biome | Barrier families (thin / block) | Ground | Landmark and skyline | Horizon | Ambient |
|---|---|---|---|---|---|
| **Verdant Ruins** | mossy ashlar and hedges / cloister ruins, giant roots | clover and worn flagstone | a vast tree over a broken arch; ruined aqueduct | hazy treetop sea and distant terraces | drifting pollen/leaves |
| **Sunstone Canyon** | layered sandstone cliffs / rock-cut tombs, watchtowers | packed sand and sun-bleached paving | a natural sun arch or obelisk | mesas, buttes, a pale sun disc | dust motes |
| **Frostspire** | blue ice blocks and frosted masonry / frozen vaults, crystal clusters | dark slate with pale frost | a great crystal spire | glacier wall, icy peaks, aurora band | slow snow |
| **Highland Meadows** (bonus) | grassy hills and limestone crags / rocky shelves and crag teeth | meadow grass with wildflowers | a stone circle / trilithon henge on a rock-and-turf plinth | rolling downs, gray crags, cumulus clouds | drifting pollen |
| **Tideglass Shore** (wave 2) | coral walls and tide-carved blocks / shell shrines, sunken temple | wet sand and tide stone | a colossal shell arch or lighthouse | sea horizon, sea stacks, bright cloud bank | bubbles, water glints |
| **Emberfall** (wave 2) | black basalt columns and scorched ramparts / forge gate, furnace shrine | charcoal stone and ash paths | a furnace gate or drifting ember plume | volcano silhouette and smoke band | rising embers |
| **Skyhold** (wave 2) | pale cloudstone and marble ramparts / sky temple, wind-carved spires | pale marble paving and cloud-shadow patches | a floating ring or statue over the cloud sea | floating islands and cloud sea | thin cloud wisps |

The existing city/village kit can become a **Lantern District** biome later.
`city`, `shadow` and `void` remain supported fallbacks; `stone` now resolves to
Highland Meadows. They do not need to be redesigned before the first three new
biomes prove the pipeline.

### 4.4 Example: the Verdant Ruins vertical slice

A classic maze arrives with 80% of its cells blocked. The composer turns each
wall run into a mossy stone mass or clipped hedge, adds a broken-crest variation
along exposed edges, and places one great tree on the largest solid cluster near
the centre. The ground is clover with worn flagstone near the walls. A 360-degree
horizon shows a hazy treetop sea crossed by broken aqueducts. Above head height,
one root arch frames a corridor; below head height, every root stays inside the
wall footprint. In 2.5D the tree crown and horizon establish the place; in first
person the hedge faces and sky do. No wall cell has become walkable, and the map
still plays exactly as before.

## 5. Open-source software investigation

### 5.1 Recommended stack

| Tool/project | License | Role | Recommendation |
|---|---|---|---|
| [Three.js](https://github.com/mrdoob/three.js) | MIT | Runtime renderer, currently pinned at 0.185.1 in this repo | **Keep it.** Use its existing `GLTFLoader`, and add `KTX2Loader`, meshopt decoding, `InstancedMesh`, and `BufferGeometryUtils` where needed. |
| [Blender 5.2 LTS](https://www.blender.org/releases/5-2/) | GPL-2.0-or-later (tool); artwork you make is yours | Landmarks, block structures, far scenery, baking, GLB export; Geometry Nodes for clustered/varied kit pieces | **Primary authoring tool.** Long-term support through July 2028. |
| [A.N.T. Landscape](https://extensions.blender.org/add-ons/antlandscape/) | GPL-2.0-or-later | Heightfield/mountain blockouts for far scenery | Use for non-playable terrain bases; do not use its heightfield as gameplay collision. |
| [Sapling Tree Gen](https://extensions.blender.org/add-ons/sapling-tree-gen/) | GPL-3.0-or-later | Parametric trees for canopy/skyline pieces | Use selectively; current 1.3.0 requires Blender 5.2 LTS. Convert to low-poly meshes and opaque canopy clusters before export. |
| [Material Maker](https://github.com/RodZill4/material-maker) | MIT | Procedural seamless base-colour textures and atlases | Use for ground and barrier surfaces; export small maps, not high-resolution PBR sets. |
| [Blockbench](https://github.com/JannisX11/blockbench) | GPL-3.0 | Approachable low-poly prop/landmark modelling and texturing | Optional secondary modeller; authored assets are your own. |
| [glTF-Transform](https://gltf-transform.dev/cli) | MIT | Inspect, prune, join, simplify, compress GLB | Use in the build pipeline. |
| [meshoptimizer](https://github.com/zeux/meshoptimizer) | MIT | Geometry and animation compression/simplification | Use through glTF-Transform (`meshopt`). |
| [Basis Universal](https://github.com/BinomialLLC/basis_universal) / KTX2 | Apache-2.0 (Basis) | Compressed GPU textures | Use KTX2 textures and Three's `KTX2Loader`; this is the main texture-memory win on phones. |
| [LDtk](https://github.com/deepnight/ldtk) | MIT | 2D level/maze/zone editor | Optional, for authoring layouts or set-piece footprints if the procedural generators are not enough. The exported grid must still become the authoritative wall data. |
| [Tiled](https://github.com/mapeditor/tiled) | GPL-2.0 (app), BSD for libtiled | Alternative 2D map editor | Optional alternative to LDtk. |

Asset libraries worth using with the authoring tools:

- [Poly Haven](https://polyhaven.com/license): textures and models under CC0.
- [Kenney](https://kenney.nl/support): game assets under CC0.
- [KayKit](https://kaylousberg.itch.io/kaykit-complete): packs under CC0.
- [Quaternius](https://quaternius.com/license.html): current assets use the
  Quaternius Asset License (QAL), not CC0. The license allows free commercial use
  and no attribution, but forbids redistributing the assets themselves as assets.
  Existing documentation that calls every Quaternius pack CC0 is out of date;
  keep per-asset provenance and check the license in effect when a pack was
  obtained.

### 5.2 Engines considered but not chosen

| Option | License | Why not for this job |
|---|---|---|
| [PlayCanvas Engine](https://github.com/playcanvas/engine) | MIT engine; editor frontend open-sourced under MIT in 2025 | The strongest open-source browser editor alternative. It would still mean replacing a working Three.js renderer, input integration, recovery handling, and UI/game hooks. Revisit only if the whole game moves into a visual editor workflow. |
| [Babylon.js](https://github.com/BabylonJS/Babylon.js) | Apache-2.0 | A complete engine with WebGL/WebGPU, physics, navigation, GUI, and strong tools. More framework than this game needs, and the migration cost buys no world-design capability that Three.js lacks. |
| [Godot](https://godotengine.org/) | MIT | Excellent editor, but the web export targets WebGL2 only, single-threaded export is the recommended default, threading needs cross-origin isolation, Safari/mobile have caveats, and the WebAssembly engine adds a large runtime. It would also replace the JavaScript gameplay/server integration. Not a drop-in renderer. |

Three.js is the only engine already wired into the shared JS game, mission
system, and Three-view recovery path. The remaining world capability comes from
authoring tools and an environment composition layer, not a new engine.

### 5.3 Runtime add-ons worth adopting

- **KTX2Loader** for compressed GPU textures. Three's docs describe Basis/KTX2
  support and the required transcoder files. See [Three.js KTX2Loader](https://threejs.org/docs/pages/KTX2Loader.html).
- **Meshopt / Draco** decoding through `GLTFLoader`; the loader supports
  `EXT_meshopt_compression`, `KHR_draco_mesh_compression`, and
  `KHR_texture_basisu`. Meshopt decoding is fast and a good default for this
  project. See [GLTFLoader](https://threejs.org/docs/pages/GLTFLoader.html).
- **InstancedMesh** for repeated props/trees and **merged geometry** for static
  barrier runs. Three's own guidance notes that many separate meshes mean many
  draw requests, and merging produces large speedups. See [InstancedMesh](https://threejs.org/docs/pages/InstancedMesh.html)
  and [Optimize Lots of Objects](https://threejs.org/manual/pages/optimize-lots-of-objects.html).

## 6. Mobile web rendering rules and budgets

The target remains a **decent mid-range phone**, not a flagship and not a desktop
software renderer. Keep WebGL2 as the baseline; do not require WebGPU. Existing
resolution caps and fallback behavior stay in place.

### 6.1 Budgets

| Resource | Existing overall cap | New environment target | Hard rule |
|---|---:|---:|---|
| Draw calls | 100 | ≤ 12 for the world | Total must stay under 100 |
| Visible triangles | 150,000 | ≤ 30,000 for the world | Total must stay under 150,000 |
| GPU textures | 64 MB hard cap | 1 atlas (≤ 1024²), 1 ground tile (≤ 512²), 1 horizon matte (≤ 1024 × 256) per biome, KTX2 | Total ≤ 64 MB |
| Materials | One per character family | 2–3 per world (e.g. barrier atlas, ground, unlit horizon) | No material per wall/prop |
| Lights | Existing hemisphere/sun style | 0 additional lights | No per-scene dynamic light rigs |
| Shadows/post-processing | None | None | Do not add shadow maps, bloom, SSAO, SSR, or TAA |
| Ambient particles | Small | ≤ 1 small system, 40–80 points | Optional per quality tier |
| Frame rate | 30 fps sustained for 10 minutes | Same | No interval below 24 fps for more than two seconds |

Use the existing `window.lowPoly3DStats` and extend it with environment-specific
counts so these limits are testable in CI and on a device.

### 6.2 Rendering rules

- **One material per barrier family**, using a small shared atlas and vertex
  colours for variation. Do not create one material or one mesh per wall.
- **Build static barrier geometry once per map**, not per frame. Prefer one
  merged mesh per material; add spatial chunks only if profiling shows a real
  benefit and the extra draw calls still fit the budget.
- **Use a cheaper material model for environment families** where it passes the
  art review. Flat-shaded Lambert-style lighting and baked vertex darkening are
  enough for faceted walls; keep PBR/more expensive materials for characters
  where needed.
- **No real-time shadows.** Bake contact darkening and ambient occlusion into
  vertex colours and texture atlases. Use explicit base trim rather than
  shadow maps.
- **No alpha foliage or translucent crystals.** Opaque leaf clusters, faceted
  crystals, and opaque water/energy surfaces avoid overdraw and sorting bugs.
  Water that replaces a wall should be visibly deep and contained by a solid
  rim, not a transparent flat sheet.
- **No full-screen effects.** Sky colour, fog, a horizon matte, and small
  particles provide atmosphere. No screen-space fog planes or post stacks.
- **Use the horizon matte as a background element** with fog disabled, or it
  will disappear at mid-map distances. Match its lower edge to the fog colour.
- **Keep the skyline cheap.** A large tree is low-poly opaque blobs and a
  handful of cards' worth of geometry, not thousands of leaves. Use LOD or a
  simpler far mesh only when the authored version is too large.
- **Do not allocate geometry, materials, or textures during gameplay.** Build the
  world plan when the wall set or biome changes, then reuse it. Rebuild and
  dispose correctly when a level resets or a WebGL context is restored.
- **Retain the recovery path.** Any new scene objects must survive context loss
  and restore: the environment is rebuilt from data (walls + biome), not from
  cached WebGL objects. Verify the existing fallback and recovery screens still
  work in both camera profiles.
- **Only download the current biome's large assets.** A biome's atlas, landmark
  GLBs, and horizon texture are loaded on demand and cached; they should not all
  ship in the initial bundle.

### 6.3 Asset budgets

- Barrier geometry is generated in code and is not counted as an authored model.
- Authored landmarks: 2,000–6,000 triangles each, 2–4 per map maximum.
- Repeated props: 100–800 triangles, instanced.
- Authoritative models: one GLB per landmark kit; no per-instance materials.
- Textures: base colour only for most world assets. Skip normal/roughness maps
  unless a specific asset proves it needs them.
- Keep glTF files free of embedded cameras, lights, unused animations, and
  redundant meshes. Run `gltf-transform inspect` and the existing
  `npm run validate:3d` pipeline before integration.

An asset build command can be standardized around something like:

```bash
gltf-transform optimize in.glb out.glb \
  --simplify --compress meshopt --texture-compress ktx2 --texture-size 1024
```

Pin the tool version in the repo and choose texture modes per asset; the
important policy is Meshopt geometry + KTX2 base-colour textures, not a
particular CLI line.

## 7. Production pipeline

1. **Write a one-page biome brief.** Five-axis identity, barrier families,
   ground, landmark, horizon, accent colour, explicit bans (no fake doors, no
   alpha foliage, no extra lights).
2. **Block out in the game, not only in Blender.** Use primitives and palette
   blocks in both 2.5D and first person to confirm silhouette, value hierarchy,
   path readability, and scale against the 48-unit player and 72-unit walls.
3. **Build the kit.**
   - Procedural barrier families in a dedicated client module.
   - Ground material in Material Maker or Blender, exported small.
   - 2–4 landmarks in Blender; optionally use Sapling for a hero tree, but
     convert/decimate to the triangle budget and opaque clusters.
   - 360-degree horizon matte painted or rendered in one consistent art style.
   - Optional ambient particle object.
4. **Seed and place.** Derive the seed from mission id + wall list. Allocate
   landmarks only on suitable solid footprints. Prefer a landmark visible from
   spawn. Reject placements that violate the footprint rules.
5. **Optimize and validate.** Export GLBs, run glTF-Transform, check material
   count, textures, triangle budget, origin, scale, and missing references.
6. **Integrate through the composer.** Keep all environment-specific logic out of
   `RendererThreeJS`; it should ask for a world plan and add/remove the resulting
   group. Keep the existing city special case working until it can be migrated
   into its own kit.
7. **Review on device.** Capture a fixed contact sheet (same maps/spawn/cameras
   across biomes) at 400 x 600. Then play on a real mid-range phone in both 3D
   modes for the ten-minute gate.

### 7.1 Preview harness

Add a `tools/world-preview.html` analogous to the current 2D terrain preview.
It should let a reviewer choose map style, biome, seed, and view camera, then
show environment draw calls/triangles/materials and capture screenshots. This is
the fastest way to audition the three biomes across classic, labyrinth, narrow,
and open maps without completing missions. It is also the canonical visual QA
surface for the project.

### 7.2 Content model cleanup

- Add an explicit biome field to mission/environment data (for example
  `environment.biome`). Carry it through the mission compiler and runtime the
  same way `worldTheme` travels today.
- Add a semantic mapping layer for existing narrative themes. A mission about a
  desert should resolve to Sunstone Canyon; a mission about an arctic station to
  Frostspire; a mission about a reef to Tideglass Shore. Do not treat arbitrary
  display strings as renderer theme ids.
- Fix the chapter `forest` gap; map existing `stone`, `earth`, `crystal`, `city`,
  `shadow`, and `void` values to explicit biome ids or documented fallbacks.
- Keep `mapStyle` separate. Do not use the biome id as a layout preset.

## 8. Delivery plan

Effort figures are rough order-of-magnitude estimates for one developer or
technical artist; art asset production can dominate.

### Phase 0 — Foundation and preview (2–4 days)

- Add the biome schema, registry, explicit fallback, and environment counters in
  `lowPoly3DStats`.
- Add biome metadata to mission runtime data and a clean mapping for current
  themes (including forest).
- Build the world preview harness.
- Encode the barrier honesty checks as automated tests: visual coverage of every
  blocked cell, no ground-level visual volume in walkable cells, no opening in a
  solid run, deterministic placement across two clients.

**Exit:** preview harness loads any supported map with the existing stone biome;
tests demonstrate that the new layer cannot alter collision or render hidden
walls.

### Phase 1 — Verdant Ruins vertical slice (4–7 days)

- Implement procedural barrier families, ground, one landmark kit, horizon matte,
  and ambient leaf motes.
- Verify on `classic`, `narrow`, `labyrinth`, and `open` maps.
- Run both 2.5D and first-person views; confirm the horizon does not kill
  suspense, walls still occlude, and no wall gap or false door exists.
- Desktop-budget check and short real-phone check.

**Exit:** one biome feels like a designed place in both camera modes and remains
within the environment target. This is the art/technical quality bar.

### Phase 2 — Sunstone Canyon and Frostspire (8–12 days)

- Reuse the schema with genuinely different silhouettes, materials, horizons,
  and landmarks. No palette swaps.
- Build landmarks and horizon art in Blender/Material Maker; use KTX2 and Meshopt
  in the shipped files.
- Map the generated test missions and existing chapters to the three biomes and
  show the result in the preview harness.

**Exit gate (before wave 2):**
- three biomes are distinguishable in side-by-side phone-size thumbnails;
- both 3D modes meet the honesty rules on all supported map styles;
- environment stays inside its budgets and total renderer stays inside the
  existing phone caps;
- the ten-minute real-phone run succeeds for each biome;
- 2D Classic has no visual or interaction regression.

### Phase 3 — Maze-first layout repair (4–7 days)

- Replace the blanket compact-world `open` override with a layout decision that
  keeps real barriers while reserving rooms/clearings needed for objectives.
  Candidate: an enclosed courtyard preset with a true perimeter and distributed
  solid structures, rather than an open field.
- Stop forcing narrative themes and layouts into the same choice. Use the biome
  mapping from Phase 2 and pick layout from mission needs.
- Add optional deterministic layout seeds; validate connectivity, corridor
  clearance (at least two cells for the 48-unit player), spawn safety, and
  reachability of every objective.
- If authored/set-piece layouts are needed, evaluate LDtk as an authoring tool;
  its exported grid still becomes the server-authoritative wall data.

**Exit:** a generated mission can be a forest, canyon, or city while retaining
maze-like or enclosed-courtyard barriers, and all gameplay tests still pass.

### Phase 4 — Wave 2 and polish (10–15 days)

- Add Tideglass Shore, Emberfall, and Skyhold using the proven kit pipeline.
- Refresh the city kit as Lantern District if schedule allows; keep a documented
  fallback for shadow/void.
- Optional low-tier quality profile: fewer ambient particles, simpler landmark
  variant, lower horizon update frequency if applicable.
- Full phone matrix, context-loss tests, offline cache update, and release notes.

**Exit:** each biome passes the phone profile and the visual review; no new
engine or gameplay mode has been introduced.

## 9. Accept what must not change

- Shared rules, server authority, networking, quiz flow, collision, monster AI,
  mission progression, and 2D Classic.
- Wall-grid authority and first-person wall occlusion.
- Existing WebGL/context-loss fallback behavior.
- Existing overall performance caps.

The world layer may change *what walls look like and what is visible above and
beyond them*. It may not change *where players and monsters can go, see, or
shoot*.

## 10. Main risks and mitigations

| Risk | Mitigation |
|---|---|
| Pretty horizon with plain walls | Make barrier mass and landmarks the first art priority; treat the horizon as support. Do not ship a biome on the strength of its skybox alone. |
| Mobile performance regression | Hard environment sub-budgets; one material family per atlas; no shadows/post; real-phone ten-minute runs; profile before and after each kit. |
| Visual clutter hides actors | Strict walkable-cell clearance; quiet ground; actor/accent contrast hierarchy; test with a full monster load. |
| Biomes feel like recolours | Require different barrier silhouette, ground pattern, landmark, horizon, and ambient language before approval. |
| Landmarks or trim accidentally obstruct gameplay | Footprint-aware placement, 64-unit overhead rule, automated walkable-cell check, and manual comparison of wall vs visual plan. |
| False doors or gaps | Generate openings only from open cells; never author a decorative ground-level door/arch on a solid wall. |
| Unseeded decoration differs between players | Derive the visual seed from server-provided wall/mission data; no `Math.random()` in the runtime composer. |
| Horizon matte looks flat or seams show | Seamless wrap, fog-matched lower edge, art review from both cameras; keep near 3D landmarks doing the parallax work. |
| Asset licence surprises | Per-asset provenance record; use CC0 libraries first; treat Quaternius packs under QAL for current downloads and update the existing CC0 wording. |
| Scope creep to six biomes/other engines | Phases 0–2 must pass before wave 2 or any engine revisit. |

## 11. Immediate first week

1. Approve the "maze-first, barrier-honest" visual contract and the three-biome
   pilot list.
2. Add the biome registry/fallback and explicit mission biome field, plus the
   existing-theme mapping (especially forest).
3. Build the world preview harness and the visual-footprint parity test.
4. Implement Verdant Ruins as the only new biome with procedural barriers, one
   authored landmark, horizon, and ambient motes.
5. Review it in 2.5D and first person at phone size, then run the phone profile
   before starting Sunstone or Frostspire.

## References

- Three.js project and license: <https://github.com/mrdoob/three.js>
- Three.js loaders and compression:
  [GLTFLoader](https://threejs.org/docs/pages/GLTFLoader.html),
  [KTX2Loader](https://threejs.org/docs/pages/KTX2Loader.html),
  [DRACOLoader](https://threejs.org/docs/pages/DRACOLoader.html)
- Three.js performance guidance:
  [InstancedMesh](https://threejs.org/docs/pages/InstancedMesh.html),
  [Optimize Lots of Objects](https://threejs.org/manual/pages/optimize-lots-of-objects.html)
- MDN, [WebGL best practices](https://developer.mozilla.org/en-US/docs/Web/API/WebGL_API/WebGL_best_practices)
- Blender: [5.2 LTS release](https://www.blender.org/releases/5-2/),
  [license](https://www.blender.org/about/license/),
  [FAQ on artwork ownership](https://www.blender.org/support/faq/)
- Blender extensions: [A.N.T. Landscape](https://extensions.blender.org/add-ons/antlandscape/),
  [Sapling Tree Gen](https://extensions.blender.org/add-ons/sapling-tree-gen/)
- [Material Maker](https://github.com/RodZill4/material-maker)
- [Blockbench](https://github.com/JannisX11/blockbench)
- [glTF-Transform CLI](https://gltf-transform.dev/cli)
- [meshoptimizer](https://github.com/zeux/meshoptimizer)
- [Basis Universal](https://github.com/BinomialLLC/basis_universal)
- [LDtk](https://github.com/deepnight/ldtk) and [Tiled](https://github.com/mapeditor/tiled)
- Asset licences: [Poly Haven](https://polyhaven.com/license),
  [Kenney](https://kenney.nl/support),
  [KayKit](https://kaylousberg.itch.io/kaykit-complete),
  [Quaternius](https://quaternius.com/license.html)
- Alternatives reviewed: [PlayCanvas engine](https://github.com/playcanvas/engine),
  [Babylon.js](https://github.com/BabylonJS/Babylon.js),
  [Godot web export documentation](https://docs.godotengine.org/en/latest/tutorials/export/exporting_for_web.html)
