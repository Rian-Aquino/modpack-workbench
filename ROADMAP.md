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

## v0.3 — Versões do pack
- [x] Publicar versões imutáveis do pack (número sugerido, notas, mudanças calculadas sozinhas)
- [x] Canais Estável e Teste; marcar uma versão de teste como estável
- [x] Manifesto próprio por link secreto, com kit (mod + configuração) por canal
- [x] Restaurar uma versão publicada como rascunho
- [x] Mod Workbench Sync (NeoForge): avisa de versão nova e atualiza a instância em qualquer launcher; no servidor, avisa no log
- [x] Modo desenvolvedor, fase 1: a instância de quem monta o pack identifica os .jar (Modrinth por sha512, CurseForge por impressão digital) e manda a lista de mods para o rascunho; a versão continua sendo publicada no site
- [x] Modo desenvolvedor, fase 2: configs (`config`, `defaultconfigs`, `kubejs`) nas versões, guardados por hash, enviados pela instância e distribuídos pelo Workbench Sync sem apagar o que o jogador mexeu
- [x] Workbench Sync no pré-lançamento do Prism/MultiMC: zip de instância pronta por canal, comando para ligar uma instância que já existe, atualização antes de o jogo abrir (qualquer loader); o mod fica para os outros launchers
- [x] Memória e argumentos Java recomendados: o zip do Prism nasce com eles, e nas atualizações o Workbench Sync só avisa quem ainda estava com a recomendação anterior (ou abaixo da mínima)
- [ ] Conector para instâncias que já existem: um clique (ou `.exe`) que acha o Prism, coloca o `.jar` e o comando na instância escolhida, sem colar nada à mão
- [ ] Aplicar a memória recomendada sozinho (só com o Prism fechado: ele guarda o `instance.cfg` na memória e regrava ao abrir o jogo)
- [x] Mods próprios do dev: upload do .jar (até 50 MB), link externo conferido pelo hash ou "o jogador coloca"; os .jar que as plataformas não conhecem entram assim pela instância
- [x] Modo desenvolvedor, fase 3: vários editores por pack (convite por link), registro de atividade e junção das mudanças de cada instância, com escolha nos conflitos
- [ ] Mods próprios no `.mrpack` exportado
- [ ] Limpar do servidor os arquivos (blobs) que nenhuma versão nem rascunho usa mais
- [ ] Exportar todas as versões (.mrpack / zip)
- [ ] Espelho opcional no GitHub (commit, tag e release a cada versão)

## v0.4 — Comunidade, próximos passos
- [ ] Recuperação de senha por e-mail de verdade (hoje o link sai no log do servidor)
- [ ] Página pública de cada mod com tags e relações (sem precisar ter o mod no catálogo)
- [ ] Peso de voto por reputação / limitar votos de contas novas
- [ ] Deploy (domínio, HTTPS, backup do SQLite)

## v0.5 — CurseForge e qualidade de dados
- [x] Mods do CurseForge nos packs e no Workbench Sync pela API (chave só no servidor), com download manual guiado quando o autor não permite download por outros apps
- [x] Modelo só com IDs, como o packwiz, para seguir os termos da API: o servidor guarda só ID, nome, arquivo e SHA-1; o resto fica 10 min em memória e os links saem na hora de montar o manifesto
- [ ] Busca no CurseForge (pronta, desligada até a chave de terceiros sair; hoje se adiciona pelo ID ou link do projeto)
- [ ] Pedir a chave de terceiros (rascunho em `curseforge-api-form.md`; faltam as URLs do site e do Git)
- [ ] Unir o mesmo mod do Modrinth e do CurseForge numa entrada só (tags e votos compartilhados)
- [ ] Atualização periódica em segundo plano dos mods mais usados

## v0.6 — Montagem avançada
- [x] Camadas de tradução: versão exata exigida (ex.: Roxy → voxy Fabric 1.21.11) e ponte de loader (Sinytra Connector → mods Fabric no NeoForge), com Forgified Fabric API no lugar do Fabric API
- [ ] Cadastro de pontes de loader pela comunidade (hoje a lista é fixa no código)
- [ ] Resolver automaticamente dependências em cadeia ("adicionar tudo que falta")
- [ ] Sugestões: "para esta capacidade, você tem estes mods no catálogo"
- [ ] Exportar pacote só de servidor (sem os mods de cliente)
- [ ] Votação da comunidade para o lado quando a plataforma não informa (ex.: CurseForge)
- [ ] Configs e overrides (arquivos de config, datapacks, resource packs) no .mrpack
- [ ] Comparar dois packs (diff de mods e versões)
- [ ] Upgrade de pack: "o que falta para levar este pack para a versão X do MC?"
- [x] Versão do loader escolhida numa lista oficial (NeoForge, Forge, Fabric, Quilt), com a estável mais nova como padrão

## v0.7 — Importação e exportação
- [ ] Importar instâncias do Prism/MultiMC/CurseForge App (pasta `mods/` por hash → Modrinth)
- [ ] Importar .mrpack e manifest.json do CurseForge
- [ ] Exportar para zip de CurseForge
- [ ] Extensão do navegador para mandar a página atual direto ao catálogo

## Futuro
- [ ] Notas pessoais por mod
- [ ] Importar favoritos do navegador (como lista pessoal ou direto para um pack)
- [ ] Teste de inicialização automatizado do pack (headless server) para detectar crash
