import type { FeatureTag } from './types';

/**
 * Tags de feature padrão. `exclusive: true` significa "normalmente você só quer UM mod
 * fazendo isso" — o montador de pack avisa quando há dois ou mais.
 * Tudo isso é editável na página de Features.
 */
export const DEFAULT_TAGS: FeatureTag[] = [
  { id: 'chunk-gen', name: 'Geração de chunks', color: '#e0803a', exclusive: true, description: 'Acelera/paraleliza a geração e o carregamento de chunks (C2ME, Noisium...).' },
  { id: 'lod', name: 'LOD / distância de render', color: '#3aa0e0', exclusive: true, description: 'Renderiza terreno distante com nível de detalhe reduzido (Distant Horizons, Voxy, Bobby...).' },
  { id: 'render-engine', name: 'Motor de renderização', color: '#9b6be0', exclusive: true, description: 'Substitui o pipeline de render (Sodium, Embeddium...).' },
  { id: 'render-opt', name: 'Otimização de render', color: '#b48be8', exclusive: false, description: 'Otimizações de render complementares (ImmediatelyFast, ...).' },
  { id: 'shader-loader', name: 'Carregador de shaders', color: '#e0c03a', exclusive: true, description: 'Iris, Oculus...' },
  { id: 'entity-culling', name: 'Culling de entidades', color: '#4fc08d', exclusive: true },
  { id: 'block-culling', name: 'Culling de blocos/faces', color: '#3f9e74', exclusive: true },
  { id: 'lighting', name: 'Motor de iluminação', color: '#f0e070', exclusive: true, description: 'Starlight, ScalableLux...' },
  { id: 'logic-opt', name: 'Otimização de lógica/tick', color: '#5bb5a6', exclusive: true, description: 'Lithium, Radium, Canary...' },
  { id: 'memory', name: 'Memória / startup', color: '#7c8a99', exclusive: false, description: 'FerriteCore, ModernFix, ...' },
  { id: 'network', name: 'Rede', color: '#6a7fdb', exclusive: false },
  { id: 'worldgen', name: 'Worldgen', color: '#5b8c3a', exclusive: false },
  { id: 'terrain', name: 'Formato do terreno', color: '#8c6a3a', exclusive: true, description: 'Mods que reescrevem o noise/forma do terreno (Tectonic, ...).' },
  { id: 'biomes', name: 'Biomas', color: '#6fa83f', exclusive: false },
  { id: 'structures', name: 'Estruturas', color: '#a8803f', exclusive: false },
  { id: 'minimap', name: 'Minimapa', color: '#d65a8a', exclusive: true },
  { id: 'worldmap', name: 'Mapa-múndi', color: '#c44a7a', exclusive: true },
  { id: 'recipe-viewer', name: 'Visualizador de receitas', color: '#e06a5a', exclusive: true, description: 'JEI, REI, EMI.' },
  { id: 'inventory', name: 'Organização de inventário', color: '#c0905a', exclusive: true },
  { id: 'library', name: 'Biblioteca / API', color: '#667788', exclusive: false },
  { id: 'qol', name: 'QoL', color: '#88aa66', exclusive: false },
];

/** Sugestão de tags para mods conhecidos, pelo slug do Modrinth. */
export const KNOWN_MODS: Record<string, string[]> = {
  'c2me-fabric': ['chunk-gen'],
  'c2me-neoforge': ['chunk-gen'],
  noisium: ['chunk-gen'],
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
  'ferrite-core': ['memory'],
  modernfix: ['memory'],
  ksyxis: ['memory'],
  krypton: ['network'],
  immediatelyfast: ['render-opt'],
  tectonic: ['terrain', 'worldgen'],
  lithostitched: ['library', 'worldgen'],
  terralith: ['biomes', 'worldgen'],
  'biomes-o-plenty': ['biomes', 'worldgen'],
  'oh-the-biomes-weve-gone': ['biomes', 'worldgen'],
  'when-dungeons-arise': ['structures', 'worldgen'],
  yungs: ['structures', 'worldgen'],
  'xaeros-minimap': ['minimap'],
  'xaeros-world-map': ['worldmap'],
  journeymap: ['minimap', 'worldmap'],
  jei: ['recipe-viewer'],
  rei: ['recipe-viewer'],
  emi: ['recipe-viewer'],
  'inventory-profiles-next': ['inventory'],
  'fabric-api': ['library'],
  'cloth-config': ['library'],
  architectury: ['library'],
};

/** Mapeia categorias do Modrinth para tags (sugestão fraca). */
export const CATEGORY_TO_TAG: Record<string, string> = {
  worldgen: 'worldgen',
  library: 'library',
};

export function suggestTags(slug: string | undefined, categories: string[]): string[] {
  const out = new Set<string>();
  if (slug && KNOWN_MODS[slug]) KNOWN_MODS[slug].forEach((t) => out.add(t));
  for (const c of categories) if (CATEGORY_TO_TAG[c]) out.add(CATEGORY_TO_TAG[c]);
  return [...out];
}
