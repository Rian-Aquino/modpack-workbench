# Roadmap

## v0.1 — MVP (feito)
- [x] Catálogo de mods: loader, versões do MC, link, notas, fonte (Modrinth / CurseForge / manual)
- [x] Features (tags) com flag "exclusiva" + base de mods conhecidos para sugestão automática
- [x] Triagem rápida de mods sem feature
- [x] Importação pela API do Modrinth: descrição, categorias, versões, dependências (exige / opcional / incompatível / embutido)
- [x] Importação de favoritos do navegador (HTML exportado) e listas de links, com filtro por pasta
- [x] Links do CurseForge: vínculo automático com o Modrinth pelo slug (marcado para revisão)
- [x] Relações manuais: "exige", "opcional", "conflita com"
- [x] Grafo de dependências (catálogo, por pack ou por feature), com sobreposição de features
- [x] Montador de modpack: avisos de feature duplicada, dependência faltando, conflito e versão incompatível, com correção em 1 clique
- [x] Ranking "melhor versão do MC" para os mods do pack
- [x] Fixar versão específica de um mod no pack
- [x] Exportar pack: .mrpack (Modrinth/Prism/ATLauncher), Markdown, CSV
- [x] Backup/restauração em JSON

## v0.2 — CurseForge e qualidade de dados
- [ ] Integração com a API do CurseForge (exige chave de API; precisa de um proxy pequeno por causa de CORS)
- [ ] Mesclar manualmente duas entradas (mesmo mod no Modrinth e no CurseForge)
- [ ] Detecção de duplicados no catálogo por nome parecido
- [ ] Reimportar favoritos sem duplicar (diff: só links novos)
- [ ] Atualização periódica dos metadados (mods que ganharam versão nova)

## v0.3 — Montagem avançada
- [ ] Resolver automaticamente dependências em cadeia ("adicionar tudo que falta")
- [ ] Sugestões: "para esta feature, você tem estes mods no catálogo"
- [ ] Separar mods de cliente / servidor no pack, exportar pacote de servidor
- [ ] Configs e overrides (arquivos de config, datapacks, resource packs) no .mrpack
- [ ] Comparar dois packs (diff de mods e versões)
- [ ] Upgrade de pack: "o que falta para levar este pack para a versão X do MC?"
- [ ] Busca automática da versão mais nova do loader (NeoForge/Fabric)

## v0.4 — Importação e exportação
- [ ] Importar instâncias do Prism/MultiMC/CurseForge App (pasta `mods/` por hash → Modrinth)
- [ ] Importar .mrpack e manifest.json do CurseForge
- [ ] Exportar para packwiz e para zip de CurseForge
- [ ] Extensão do navegador para mandar a página atual direto ao catálogo

## Futuro
- [ ] Sincronização entre dispositivos (backend opcional / conta)
- [ ] Compartilhar catálogo de features e conflitos com outras pessoas (base comunitária)
- [ ] Notas de compatibilidade por par de mods com fonte (issue, wiki)
- [ ] Histórico de versões do pack (changelog automático)
- [ ] Teste de inicialização automatizado do pack (headless server) para detectar crash
