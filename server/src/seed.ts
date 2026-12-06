import { db } from './db.ts';
import type { TagKind } from '../../shared/community.ts';

type Seed = [id: string, name: string, kind: TagKind, description?: string, children?: Seed[]];

/**
 * Initial taxonomy. It is inserted with "insert or ignore": new tags added here go into
 * the database, but edits made by moderators are never overwritten.
 */
const TAXONOMY: Seed[] = [
  [
    'performance',
    'Performance',
    'category',
    'Mods that make the game faster or lighter.',
    [
      [
        'perf-render',
        'Rendering',
        'category',
        '',
        [
          ['render-engine', 'Rendering engine', 'capability', 'Replaces the game rendering pipeline (Sodium, Embeddium…).'],
          ['render-opt', 'Targeted render optimization', 'feature', 'Specific optimizations that usually stack with a rendering engine (text, maps, HUD…).'],
          ['entity-culling', 'Entity culling', 'capability', 'Stops rendering entities and block entities that are out of sight.'],
          ['block-culling', 'Block and face culling', 'capability', 'Stops rendering block faces that are not visible.'],
          ['particle-culling', 'Particle culling', 'capability'],
          ['lod', 'LOD / distant terrain', 'capability', 'Renders distant terrain with less detail (Distant Horizons, Voxy…).'],
          ['shader-loader', 'Shader loader', 'capability', 'Loads shader packs (Iris, Oculus…).'],
          ['background-fps', 'Background FPS', 'capability', 'Lowers FPS when the window is unfocused or the player is idle.'],
        ],
      ],
      [
        'perf-world',
        'World and server',
        'category',
        '',
        [
          ['chunk-gen', 'Parallel chunk generation', 'capability', 'Parallelizes/reorganizes chunk generation and loading (C2ME…).'],
          ['noise-opt', 'Worldgen noise optimization', 'capability', 'Speeds up the noise/density math of terrain generation (Noisium…).'],
          ['lighting', 'Lighting engine', 'capability', 'Rewrites the light calculation (Starlight, ScalableLux…).'],
          ['logic-opt', 'Logic/tick optimization', 'capability', 'Optimizes physics, AI, redstone and other per-tick systems (Lithium, Radium…).'],
          ['network', 'Network optimization', 'capability', 'Reduces the bandwidth/CPU used by packets (Krypton…).'],
        ],
      ],
      [
        'perf-memory',
        'Memory and startup',
        'category',
        '',
        [
          ['ram-reduction', 'RAM usage reduction', 'capability', 'Reduces the memory used, e.g. by deduplicating block and model data (FerriteCore…).'],
          ['startup-time', 'Startup time', 'capability', 'Speeds up loading the game and the mods.'],
        ],
      ],
    ],
  ],
  [
    'world',
    'World and worldgen',
    'category',
    '',
    [
      ['terrain', 'Terrain shape', 'capability', 'Rewrites the shape of the terrain (mountains, oceans, continents). E.g. Tectonic.'],
      ['biomes', 'New biomes', 'feature'],
      ['structures', 'Structures', 'feature', 'Adds structures, villages, dungeons.'],
      ['caves', 'Caves', 'feature'],
      ['dimensions', 'Dimensions', 'feature'],
      ['worldgen-lib', 'Worldgen library', 'feature', 'Tools for other worldgen mods/datapacks (Lithostitched…).'],
    ],
  ],
  [
    'interface',
    'Interface',
    'category',
    '',
    [
      ['minimap', 'Minimap', 'capability'],
      ['worldmap', 'World map', 'capability'],
      ['recipe-viewer', 'Recipe viewer', 'capability', 'JEI, REI, EMI.'],
      ['inventory-sort', 'Inventory sorting', 'capability'],
      ['mod-menu', 'Mod list/settings', 'capability'],
      ['tooltips', 'Tooltips and info', 'feature', 'Shows extra information (Jade, WTHIT, tooltips…).'],
      ['hud', 'HUD', 'feature'],
    ],
  ],
  [
    'gameplay',
    'Gameplay',
    'category',
    '',
    [
      ['tech', 'Tech and automation', 'feature'],
      ['magic', 'Magic', 'feature'],
      ['storage', 'Storage', 'feature'],
      ['mobs', 'Creatures', 'feature'],
      ['farming', 'Farming and food', 'feature'],
      ['building', 'Building and decoration', 'feature'],
      ['adventure', 'Adventure and exploration', 'feature'],
      ['qol', 'Quality of life (QoL)', 'feature'],
    ],
  ],
  [
    'visual',
    'Visuals and audio',
    'category',
    '',
    [
      ['animations', 'Animations', 'feature'],
      ['ambient-sound', 'Ambient sound', 'feature'],
      ['visual-effects', 'Visual effects', 'feature'],
    ],
  ],
  [
    'traits',
    'Traits',
    'category',
    'What the mod is like, not what it does.',
    [
      ['library', 'Library / API', 'trait', 'Does nothing on its own; other mods depend on it.'],
      ['lightweight', 'Lightweight', 'trait'],
      ['vanilla-plus', 'Vanilla+ style', 'trait'],
      ['highly-configurable', 'Highly configurable', 'trait'],
    ],
  ],
  ['ecosystem', 'Ecosystems', 'category', 'Addons and integrations.', [['create-addon', 'Create addon', 'ecosystem']]],
];

export async function seedTaxonomy() {
  const now = Date.now();
  const rows: { id: string; name: string; description: string; parent_id: string | null; kind: string; status: string; alias_of: null; created_by: null; created_at: number; updated_at: number }[] =
    [];
  const walk = (nodes: Seed[], parent: string | null) => {
    for (const [id, name, kind, description = '', children] of nodes) {
      rows.push({ id, name, description, parent_id: parent, kind, status: 'approved', alias_of: null, created_by: null, created_at: now, updated_at: now });
      if (children) walk(children, id);
    }
  };
  walk(TAXONOMY, null);
  const before = Number(
    (
      await db
        .selectFrom('tag')
        .select((eb) => eb.fn.countAll().as('n'))
        .executeTakeFirst()
    )?.n ?? 0,
  );
  for (const r of rows)
    await db
      .insertInto('tag')
      .values(r)
      .onConflict((oc) => oc.column('id').doNothing())
      .execute();
  const after = Number(
    (
      await db
        .selectFrom('tag')
        .select((eb) => eb.fn.countAll().as('n'))
        .executeTakeFirst()
    )?.n ?? 0,
  );
  if (after > before) console.log(`[db] taxonomy: ${after - before} new tag(s)`);
}
