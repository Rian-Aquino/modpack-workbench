import { db } from './db.ts';
import type { TagKind } from '../../shared/community.ts';

type Seed = [id: string, name: string, kind: TagKind, description?: string, children?: Seed[]];

/**
 * Taxonomia inicial. É inserida com "insert or ignore": tags novas adicionadas aqui entram
 * no banco, mas edições feitas pela moderação nunca são sobrescritas.
 */
const TAXONOMY: Seed[] = [
  ['performance', 'Performance', 'category', 'Mods que deixam o jogo mais rápido ou mais leve.', [
    ['perf-render', 'Renderização', 'category', '', [
      ['render-engine', 'Motor de renderização', 'capability', 'Substitui o pipeline de renderização do jogo (Sodium, Embeddium…).'],
      ['render-opt', 'Otimização de render pontual', 'feature', 'Otimizações específicas que costumam somar a um motor de render (texto, mapas, HUD…).'],
      ['entity-culling', 'Culling de entidades', 'capability', 'Deixa de renderizar entidades e block entities fora de vista.'],
      ['block-culling', 'Culling de blocos e faces', 'capability', 'Deixa de renderizar faces de blocos que não aparecem.'],
      ['particle-culling', 'Culling de partículas', 'capability'],
      ['lod', 'LOD / terreno distante', 'capability', 'Renderiza terreno distante com menos detalhe (Distant Horizons, Voxy…).'],
      ['shader-loader', 'Carregador de shaders', 'capability', 'Carrega shader packs (Iris, Oculus…).'],
      ['background-fps', 'FPS em segundo plano', 'capability', 'Reduz FPS quando a janela está sem foco ou o jogador inativo.'],
    ]],
    ['perf-world', 'Mundo e servidor', 'category', '', [
      ['chunk-gen', 'Geração de chunks em paralelo', 'capability', 'Paraleliza/reorganiza a geração e o carregamento de chunks (C2ME…).'],
      ['noise-opt', 'Otimização do noise de worldgen', 'capability', 'Acelera os cálculos de noise/densidade da geração de terreno (Noisium…).'],
      ['lighting', 'Motor de iluminação', 'capability', 'Reescreve o cálculo de luz (Starlight, ScalableLux…).'],
      ['logic-opt', 'Otimização de lógica/tick', 'capability', 'Otimiza física, IA, redstone e outros sistemas por tick (Lithium, Radium…).'],
      ['network', 'Otimização de rede', 'capability', 'Reduz uso de banda/CPU dos pacotes (Krypton…).'],
    ]],
    ['perf-memory', 'Memória e inicialização', 'category', '', [
      ['ram-reduction', 'Redução de uso de RAM', 'capability', 'Reduz memória usada, p.ex. deduplicando dados de blocos e modelos (FerriteCore…).'],
      ['startup-time', 'Tempo de inicialização', 'capability', 'Acelera o carregamento do jogo e dos mods.'],
    ]],
  ]],
  ['world', 'Mundo e worldgen', 'category', '', [
    ['terrain', 'Formato do terreno', 'capability', 'Reescreve a forma do terreno (montanhas, oceanos, continentes). Ex.: Tectonic.'],
    ['biomes', 'Novos biomas', 'feature'],
    ['structures', 'Estruturas', 'feature', 'Adiciona estruturas, vilas, dungeons.'],
    ['caves', 'Cavernas', 'feature'],
    ['dimensions', 'Dimensões', 'feature'],
    ['worldgen-lib', 'Biblioteca de worldgen', 'feature', 'Ferramentas para outros mods/datapacks de worldgen (Lithostitched…).'],
  ]],
  ['interface', 'Interface', 'category', '', [
    ['minimap', 'Minimapa', 'capability'],
    ['worldmap', 'Mapa-múndi', 'capability'],
    ['recipe-viewer', 'Visualizador de receitas', 'capability', 'JEI, REI, EMI.'],
    ['inventory-sort', 'Organização de inventário', 'capability'],
    ['mod-menu', 'Lista/configuração de mods', 'capability'],
    ['tooltips', 'Tooltips e informações', 'feature', 'Mostra informações extras (Jade, WTHIT, tooltips…).'],
    ['hud', 'HUD', 'feature'],
  ]],
  ['gameplay', 'Gameplay', 'category', '', [
    ['tech', 'Tecnologia e automação', 'feature'],
    ['magic', 'Magia', 'feature'],
    ['storage', 'Armazenamento', 'feature'],
    ['mobs', 'Criaturas', 'feature'],
    ['farming', 'Agricultura e comida', 'feature'],
    ['building', 'Construção e decoração', 'feature'],
    ['adventure', 'Aventura e exploração', 'feature'],
    ['qol', 'Qualidade de vida (QoL)', 'feature'],
  ]],
  ['visual', 'Visual e áudio', 'category', '', [
    ['animations', 'Animações', 'feature'],
    ['ambient-sound', 'Som ambiente', 'feature'],
    ['visual-effects', 'Efeitos visuais', 'feature'],
  ]],
  ['traits', 'Características', 'category', 'Como o mod é, não o que ele faz.', [
    ['library', 'Biblioteca / API', 'trait', 'Não faz nada sozinho; outros mods dependem dele.'],
    ['lightweight', 'Leve', 'trait'],
    ['vanilla-plus', 'Estilo vanilla+', 'trait'],
    ['highly-configurable', 'Muito configurável', 'trait'],
  ]],
  ['ecosystem', 'Ecossistemas', 'category', 'Addons e integrações.', [
    ['create-addon', 'Addon de Create', 'ecosystem'],
  ]],
];

export async function seedTaxonomy() {
  const now = Date.now();
  const rows: { id: string; name: string; description: string; parent_id: string | null; kind: string; status: string; alias_of: null; created_by: null; created_at: number; updated_at: number }[] = [];
  const walk = (nodes: Seed[], parent: string | null) => {
    for (const [id, name, kind, description = '', children] of nodes) {
      rows.push({ id, name, description, parent_id: parent, kind, status: 'approved', alias_of: null, created_by: null, created_at: now, updated_at: now });
      if (children) walk(children, id);
    }
  };
  walk(TAXONOMY, null);
  const before = Number((await db.selectFrom('tag').select((eb) => eb.fn.countAll().as('n')).executeTakeFirst())?.n ?? 0);
  for (const r of rows) await db.insertInto('tag').values(r).onConflict((oc) => oc.column('id').doNothing()).execute();
  const after = Number((await db.selectFrom('tag').select((eb) => eb.fn.countAll().as('n')).executeTakeFirst())?.n ?? 0);
  if (after > before) console.log(`[db] taxonomia: ${after - before} tag(s) nova(s)`);
}
