/**
 * Sugestões de tags da comunidade para mods conhecidos, pelo slug do Modrinth.
 * Aparecem como "sugestões" (um clique para votar) — nunca viram voto sozinhas.
 */
export const KNOWN_MODS: Record<string, string[]> = {
  'c2me-fabric': ['chunk-gen'],
  'c2me-neoforge': ['chunk-gen'],
  noisium: ['noise-opt'],
  distanthorizons: ['lod'],
  voxy: ['lod'],
  bobby: ['lod'],
  sodium: ['render-engine'],
  embeddium: ['render-engine'],
  rubidium: ['render-engine'],
  iris: ['shader-loader'],
  oculus: ['shader-loader'],
  entityculling: ['entity-culling'],
  moreculling: ['block-culling'],
  starlight: ['lighting'],
  scalablelux: ['lighting'],
  lithium: ['logic-opt'],
  radium: ['logic-opt'],
  canary: ['logic-opt'],
  'ferrite-core': ['ram-reduction'],
  modernfix: ['ram-reduction', 'startup-time'],
  ksyxis: ['startup-time'],
  krypton: ['network'],
  immediatelyfast: ['render-opt'],
  'dynamic-fps': ['background-fps'],
  tectonic: ['terrain'],
  lithostitched: ['worldgen-lib', 'library'],
  terralith: ['biomes'],
  'biomes-o-plenty': ['biomes'],
  'oh-the-biomes-weve-gone': ['biomes'],
  'when-dungeons-arise': ['structures'],
  'xaeros-minimap': ['minimap'],
  'xaeros-world-map': ['worldmap'],
  journeymap: ['minimap', 'worldmap'],
  jei: ['recipe-viewer'],
  rei: ['recipe-viewer'],
  emi: ['recipe-viewer'],
  jade: ['tooltips'],
  modmenu: ['mod-menu'],
  'inventory-profiles-next': ['inventory-sort'],
  'fabric-api': ['library'],
  'cloth-config': ['library'],
  architectury: ['library'],
  create: ['tech'],
};

/** Mapeia categorias do Modrinth para tags da comunidade (sugestão fraca). */
export const CATEGORY_TO_TAG: Record<string, string> = {
  library: 'library',
  technology: 'tech',
  magic: 'magic',
  storage: 'storage',
  mobs: 'mobs',
  food: 'farming',
  decoration: 'building',
  adventure: 'adventure',
};

export function suggestTags(slug: string | undefined, categories: string[]): string[] {
  const out = new Set<string>();
  if (slug && KNOWN_MODS[slug]) KNOWN_MODS[slug].forEach((t) => out.add(t));
  for (const c of categories) if (CATEGORY_TO_TAG[c]) out.add(CATEGORY_TO_TAG[c]);
  return [...out];
}
