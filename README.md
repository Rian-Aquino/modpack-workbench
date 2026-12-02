# Modpack Workbench

Hub de ferramentas para montar modpacks de Minecraft: catálogo de mods, features para achar mods que fazem a mesma coisa, grafo de dependências e um montador de pack que avisa sobre problemas.

## Rodar

```powershell
npm install
npm run dev
```

Abra http://localhost:5178. Os dados ficam no navegador (IndexedDB); use **Importar / Backup → Exportar backup** para salvar uma cópia.

## O que tem

| Página | Para quê |
|---|---|
| **Catálogo** | Lista com filtros (loader, versão do MC, feature, fonte), ações em lote e ficha de cada mod (features, notas, dependências, relações manuais, mods com as mesmas features). |
| **Adicionar mods** | Busca no Modrinth, colar um link ou criar uma entrada manual. |
| **Importar / Backup** | Lê o HTML de favoritos exportado do Chrome/Edge/Firefox (mantém as pastas) ou uma lista de links. Links do CurseForge são procurados no Modrinth pelo mesmo slug e ficam marcados como "revisar". |
| **Features** | Tags como "Geração de chunks", "LOD", "Culling". Uma tag **exclusiva** gera aviso quando 2 ou mais mods dela entram no mesmo pack. Tem sugestão automática para mods conhecidos e uma tela de triagem para mods sem feature. |
| **Grafo** | Dependências exigidas, opcionais, incompatíveis e embutidas (do Modrinth) mais as relações manuais e a sobreposição de features. Mostra o catálogo, um pack ou uma feature. |
| **Modpacks** | Escolha MC + loader. O pack avisa sobre versão incompatível, dependência faltando (com botão para importar e adicionar), conflito e feature duplicada. Mostra quais versões do MC atendem mais mods, permite fixar a versão de um mod e exporta **.mrpack**, Markdown ou CSV. |

## Stack

Vite + React + TypeScript, Dexie (IndexedDB), Cytoscape (com dagre) para o grafo e JSZip para o .mrpack. Não tem backend: a API pública do Modrinth é chamada direto do navegador.

## Estrutura

- `src/lib/`: modelo de dados (`types.ts`, `db.ts`), cliente do Modrinth, importação, parser de favoritos, checagem do pack (`packCheck.ts`), versões e exportação
- `src/lib/featureKb.ts`: features padrão e a base de mods conhecidos para sugestão (edite à vontade)
- `src/pages/`: uma página por seção
- `ROADMAP.md`: próximos passos (também aparece na página Roadmap)
