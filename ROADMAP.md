# Roadmap

## v0.1 — MVP (feito)
- [x] Catálogo de mods: loader, versões do MC, link, notas, fonte (Modrinth / CurseForge / manual)
- [x] Triagem rápida de mods sem tag
- [x] Importação pela API do Modrinth: descrição, categorias, versões, dependências (exige / opcional / incompatível / embutido)
- [x] Importação de favoritos do navegador (HTML exportado) e listas de links, com filtro por pasta
- [x] Links do CurseForge: vínculo automático com o Modrinth pelo slug (marcado para revisão)
- [x] Relações manuais: "exige", "opcional", "conflita com"
- [x] Grafo de dependências dentro do pack (versões escolhidas, conflitos, sobreposição)
- [x] Lado do mod (cliente / servidor / ambos) vindo do Modrinth, com filtro no catálogo e no pack
- [x] Montador de modpack: avisos de mods redundantes, dependência faltando, conflito e versão incompatível, com correção em 1 clique
- [x] Ranking "melhor versão do MC" para os mods do pack
- [x] Fixar versão específica de um mod no pack
- [x] Exportar pack: .mrpack (Modrinth/Prism/ATLauncher), Markdown, CSV
- [x] Backup/restauração em JSON

## v0.2 — Contas e tags da comunidade (feito)
- [x] Servidor próprio (Hono + SQLite) com contas: e-mail/senha e Google; Discord/GitHub/Microsoft só com configuração
- [x] Papéis usuário / moderador / admin, limite de escrita e histórico de ações
- [x] Taxonomia em árvore (categoria › capacidade › feature, características, ecossistemas)
- [x] Votos concordo/discordo de tags por mod, com força pelo limite de Wilson
- [x] Propor tags; moderação: aprovar, editar, obsoletar, mesclar
- [x] Relações votadas entre pares de mods (redundantes, complementares, incompatíveis, precisam de patch) com fonte
- [x] Aviso de possível sobreposição por capacidade, com voto direto do montador
- [x] Migração das features antigas para votos
- [x] Catálogo no servidor: a página Catálogo vira a busca no Modrinth com as tags por cima; os mods entram no servidor conforme o uso
- [x] Packs salvos na conta (sai o armazenamento no navegador, a importação de favoritos, o backup local e as notas)

## v0.3 — Comunidade, próximos passos
- [ ] Recuperação de senha por e-mail de verdade (hoje o link sai no log do servidor)
- [ ] Página pública de cada mod com tags e relações (sem precisar ter o mod no catálogo)
- [ ] Peso de voto por reputação / limitar votos de contas novas
- [ ] Deploy (domínio, HTTPS, backup do SQLite)

## v0.4 — CurseForge e qualidade de dados
- [ ] Busca no CurseForge pela API (exige chave de API, fica no servidor)
- [ ] Unir o mesmo mod do Modrinth e do CurseForge numa entrada só (tags e votos compartilhados)
- [ ] Atualização periódica em segundo plano dos mods mais usados

## v0.5 — Montagem avançada
- [ ] Resolver automaticamente dependências em cadeia ("adicionar tudo que falta")
- [ ] Sugestões: "para esta capacidade, você tem estes mods no catálogo"
- [ ] Exportar pacote só de servidor (sem os mods de cliente)
- [ ] Votação da comunidade para o lado quando a plataforma não informa (ex.: CurseForge)
- [ ] Configs e overrides (arquivos de config, datapacks, resource packs) no .mrpack
- [ ] Comparar dois packs (diff de mods e versões)
- [ ] Upgrade de pack: "o que falta para levar este pack para a versão X do MC?"
- [ ] Busca automática da versão mais nova do loader (NeoForge/Fabric)

## v0.6 — Importação e exportação
- [ ] Importar instâncias do Prism/MultiMC/CurseForge App (pasta `mods/` por hash → Modrinth)
- [ ] Importar .mrpack e manifest.json do CurseForge
- [ ] Exportar para packwiz e para zip de CurseForge
- [ ] Extensão do navegador para mandar a página atual direto ao catálogo

## Futuro
- [ ] Notas pessoais por mod
- [ ] Importar favoritos do navegador (como lista pessoal ou direto para um pack)
- [ ] Histórico de versões do pack (changelog automático)
- [ ] Teste de inicialização automatizado do pack (headless server) para detectar crash
