# Modpack Workbench

Hub de ferramentas para montar modpacks de Minecraft: busca de mods com tags da comunidade por cima (para achar mods que fazem a mesma coisa), e um montador de pack que avisa sobre problemas e mostra os mods do pack em grafo.

## Rodar

```powershell
npm install
copy server\.env.example server\.env   # depois preencha BETTER_AUTH_SECRET (veja o comentário no arquivo)
npm run dev
```

Abra http://localhost:5178. O `npm run dev` sobe o site (Vite, porta 5178) e a API (porta 8787) juntos; o Vite repassa `/api` para a API. Para subir só um deles: `npm run dev:web` ou `npm run dev:server`.

**Onde ficam os dados:** tudo no servidor, em SQLite (`server/data/app.db`, fora do git): contas, packs de cada conta, tags, votos, relações entre mods e o catálogo de mods.

**Como o catálogo se forma:** não existe lista para importar. Os mods entram no servidor (com os dados do Modrinth, versões e dependências) conforme alguém busca, abre, vota ou coloca num pack. Os que ainda não têm tag aparecem em **Tags → Mods sem tag** para a comunidade classificar.

**Primeira conta = admin.** Se `ADMIN_EMAILS` estiver vazio, a primeira conta criada vira admin. Para começar do zero, apague `server/data/`.

### Login com Google

1. Em https://console.cloud.google.com/apis/credentials crie um "ID do cliente OAuth" do tipo **Aplicativo da Web**.
2. URI de redirecionamento autorizado: `http://localhost:5178/api/auth/callback/google` (em produção, troque pelo seu domínio).
3. Preencha `GOOGLE_CLIENT_ID` e `GOOGLE_CLIENT_SECRET` em `server/.env` e reinicie a API. O botão aparece sozinho na tela de login.

Discord, GitHub e Microsoft já estão ligados do mesmo jeito: basta preencher `<PROVEDOR>_CLIENT_ID` / `_SECRET`. Para outro provedor, adicione o nome em `SUPPORTED_SOCIAL` (`server/src/auth.ts`) e o rótulo em `PROVIDER_LABEL` (`src/pages/Login.tsx`).

### Produção

```powershell
npm run build
npm start
```

A API entrega o site compilado (`dist/`) na mesma porta. Defina `BETTER_AUTH_URL` com a URL pública.

## O que tem

| Página | Para quê |
|---|---|
| **Catálogo** | Busca no Modrinth ou no CurseForge (seletor de fonte; texto, loader, versão do MC, lado) com as tags da comunidade em cada resultado — ou "sem tag". Filtrar por tag ou categoria usa o catálogo do servidor. A ficha de cada mod tem votos de tags, relações com outros mods, compatibilidade, dependências e outros mods com a mesma capacidade. |
| **Tags** | Taxonomia em árvore (categoria › capacidade › feature, mais características e ecossistemas), fila de mods sem tag, proposta de tags novas e moderação (fila de propostas, mesclar, papéis de usuário, histórico). |
| **Modpacks** | Ficam na sua conta. Escolha MC + loader e adicione mods pela mesma busca do catálogo. O pack avisa sobre versão incompatível, dependência faltando (com botão para adicionar), mods incompatíveis/redundantes (votos da comunidade) e possível sobreposição quando dois mods têm a mesma capacidade — com botões para votar "são redundantes" ou "são complementares" ali mesmo. Cada mod mostra o **lado** onde roda e dá para filtrar a lista por ele. A visão **Grafo** do pack mostra dependências das versões escolhidas, relações votadas e mods com a mesma capacidade. A visão **Versões** publica versões do pack e mostra o link para o launcher. Exporta **.mrpack**, Markdown ou CSV. |

## Lado do mod (cliente / servidor / ambos)

Não é tag: é uma propriedade única de cada mod, calculada a partir do que o Modrinth informa (`client_side` e `server_side`: obrigatório, opcional ou não suporta).

- **Cliente**: não vai no servidor (ex.: Sodium, Iris).
- **Servidor**: os jogadores não precisam instalar (ex.: Lithostitched).
- **Ambos**: roda nos dois; a ficha diz se é obrigatório ou opcional em cada lado.

No Workbench Sync, o cliente instala todos os mods do pack, inclusive os de servidor (no single player o jogo roda um servidor interno); só o servidor dedicado deixa de fora os mods de cliente.

## CurseForge

- Precisa de uma chave da API (crie em https://console.curseforge.com e coloque em `CURSEFORGE_API_KEY` no `server/.env`). Sem ela, o seletor de fonte deixa o CurseForge desligado e tudo funciona só com o Modrinth.
- **A busca por texto fica desligada por padrão** (enquanto não sai a chave de API para terceiros). Com o CurseForge selecionado, o campo de busca recebe o **Project ID** do mod (o número que aparece na lateral da página do mod, em "About Project") ou um link com ele (`…/projects/245755`). Links com o nome do mod (`…/mc-mods/waystones`) não servem, porque não têm o ID. Para ligar a busca: `CURSEFORGE_SEARCH=1` no `server/.env`. O filtro por tag continua funcionando, pelo catálogo do servidor.
- **Nada que vem da API fica salvo** (os [termos da API](https://support.curseforge.com/support/solutions/articles/9000207405-curse-forge-3rd-party-api-terms-and-conditions) proíbem salvar ou guardar em cache). Como no packwiz, o banco guarda só IDs: a linha do mod (para votos e relações) e, nas versões publicadas, nome, nome do arquivo e sha1. Nome, ícone, versões e dependências vêm da API na hora, com um cache de 10 minutos só na memória do servidor. O link de download e o tamanho de cada arquivo são pedidos à API toda vez que o Workbench Sync busca o manifesto (o manifesto falha com 502 se o CurseForge estiver fora do ar).
- A chave fica só no servidor: o site e o Workbench Sync nunca a recebem. Quem hospedar outra cópia do site precisa da própria chave.
- Os mods do CurseForge entram no catálogo como `cf-<id>` (o mesmo mod no Modrinth continua sendo outra entrada). Dependências, versões e a checagem do pack funcionam igual; o lado do mod só é conhecido quando o autor marca os arquivos com "Client"/"Server".
- O CurseForge só informa sha1 (não sha512): o manifesto passa a usar o formato 2 quando o pack tem esses arquivos. Packs só com mods do Modrinth continuam no formato 1.
- Quando o autor não permite download por outros apps, o manifesto traz a página do arquivo no lugar do link. O Workbench Sync mostra uma tela com **Abrir página** para cada um; o jogador baixa pelo navegador e o mod pega o arquivo da pasta Downloads (confere o hash, mesmo que o navegador tenha renomeado), ou o jogador escolhe o arquivo à mão.
- O .mrpack exportado deixa os mods do CurseForge de fora (o formato só aceita links do Modrinth e de alguns sites).

## Camadas de tradução (Roxy, Sinytra Connector…)

Alguns mods fazem mods de outro loader, ou de outra versão do MC, rodarem no pack. O montador entende dois casos:

- **Versão exata exigida** (vem do Modrinth, sem cadastro): quando um mod do pack exige uma versão específica de outro mod, essa versão vale mesmo sendo de outro loader/MC. Ex.: o **Roxy** (NeoForge 1.21.1) exige a voxy 0.2.16-beta para **Fabric 1.21.11** — ela entra no pack com o selo "via Roxy".
- **Ponte de loader** (lista em `shared/bridges.ts`): com o **Sinytra Connector** num pack NeoForge/Forge, mods Fabric do mesmo MC passam a valer ("via Sinytra Connector") e a busca do pack mostra NeoForge + Fabric. Sem o Connector, um mod só de Fabric gera um erro com o botão "Adicionar Sinytra Connector".
- Dependências de mods traduzidos contam pela presença do mod (sem exigir a versão exata), e o Fabric API é atendido pelo **Forgified Fabric API**.
- Para camadas que o site não conhece, o seletor de versão de cada mod tem o grupo "Outros loaders / MC": dá para fixar qualquer versão à mão (vira um aviso, não erro).

## Versões do pack e atualização no launcher

- O pack que você edita é um **rascunho**. **Publicar versão** congela um retrato dele: os mods, a versão exata de cada um (com hash), o Minecraft e o loader. Versões publicadas não mudam; a lista do que mudou é calculada comparando com a anterior.
- Cada versão vai para um **canal**: **Teste** (você e testadores recebem toda versão nova) ou **Estável** (jogadores). Uma versão de teste pode ser marcada como estável depois.
- Cada pack tem um **link secreto** (só o dono gera outro e revoga o antigo): `/api/m/<código>/<stable|test|id-da-versão>/manifest.json`. É o manifesto lido pelo **Workbench Sync** (formato em `shared/syncManifest.ts`). Os `.jar` do Modrinth e do CurseForge não passam pelo site: cada mod aponta para o arquivo na plataforma. Só os [mods próprios](#mods-próprios) enviados ao site são servidos por ele.
- A aba Versões oferece três jeitos de levar cada canal para o launcher:
  - **Prism** (`/api/m/<código>/<canal>/prism.zip`): instância pronta para importar no Prism Launcher ou MultiMC, com o Workbench Sync rodando antes de o jogo abrir (veja abaixo).
  - **Instância que já existe**: baixar `workbench-sync.jar` para a pasta `minecraft` da instância e colar o comando de pré-lançamento (já com o link) em Editar instância → Configurações → Comandos personalizados.
  - **Kit do mod** (`/api/m/<código>/<canal>/kit.zip`), para launchers sem comando de pré-lançamento: o `.jar` em `mods/` e `config/workbench_sync.json` com o link. Basta extrair na pasta da instância.
- A **versão do loader** é escolhida numa lista com busca, vinda das fontes oficiais (maven do NeoForge e do Forge, meta do Fabric e do Quilt). Pack novo, troca de MC ou de loader: o site escolhe sozinho a estável mais nova (no Forge, a "recommended").
- Publicar exige uma versão com arquivo para cada mod (e o link de cada mod próprio entregue por link). Problemas da verificação só geram aviso.

## Workbench Sync

Programa Java (projeto à parte, em `../../modpack-workbench`) que deixa a instância igual a uma versão publicada do pack. O mesmo `.jar` roda de dois jeitos: no pré-lançamento do Prism/MultiMC, antes de o jogo abrir, ou como mod do NeoForge em qualquer launcher.

### No Prism (antes de o jogo abrir)

- A instância do zip já vem com o comando de pré-lançamento: `"$INST_JAVA" -jar "$INST_MC_DIR/workbench-sync.jar" prelaunch "$INST_MC_DIR" "$INST_DIR"` (o link, quando vai no comando, é o último argumento). O Prism sempre tem um Java, então não precisa instalar nada.
- Se a instância estiver diferente da versão do canal, abre a janela com as notas e as mudanças. **Atualizar agora** baixa, confere o sha512 e troca os arquivos ali mesmo; o jogo abre logo depois, já com o pack novo. Não precisa fechar e abrir de novo.
- Funciona com qualquer loader (lê versão do Minecraft e do loader no `mmc-pack.json` da instância e avisa se estiverem diferentes do pack). O log fica em `minecraft/.workbench_sync/updater.log`.
- Se o comando falhar (Java quebrado, por exemplo), o Prism não abre o jogo e mostra o erro no console da instância.

### Memória e argumentos Java

- No cartão **Instância recomendada** (aba Versões) o dono do pack define memória recomendada, memória mínima e argumentos Java. Vão com a próxima versão publicada, no manifesto.
- O zip do Prism já nasce com esses valores (memória e argumentos próprios da instância).
- Nas atualizações o Workbench Sync **só avisa**, nunca altera a instância (o Prism guarda o `instance.cfg` na memória e regrava o arquivo ao abrir o jogo). Ele guarda a última recomendação vista em `.workbench_sync/instance.json` e avisa quando:
  - a instância usa menos que a mínima (sempre);
  - a recomendação mudou e a instância ainda estava com a recomendação anterior (quem escolheu outro valor não é incomodado);
  - na primeira vez, se a instância usa menos que a recomendada.
- O mesmo vale para os argumentos Java. Instância sem memória própria usa a configuração global do Prism, e é essa que entra na conta.

### Como mod (outros launchers)

- Ao abrir o jogo, baixa o manifesto. Se a instância estiver diferente, abre uma janela (processo Java à parte) com as notas das versões novas e a lista de mudanças: **Atualizar agora** ou **Jogar assim mesmo**.
- Atualizar baixa os arquivos e confere o sha512 com o jogo ainda aberto; depois o jogo fecha, os arquivos são trocados e é só abrir de novo.
- Sem configuração, pede o link numa janela (aceita o link do manifesto ou do kit). Para trocar de canal, edite ou apague `config/workbench_sync.json`.
- Só mexe nos arquivos que ele mesmo instalou (registrados em `.workbench_sync/state.json`); arquivos que saem do pack vão para `.workbench_sync/cache` (até 1 GB) e voltam de lá se o pack os usar de novo.
- O cliente instala todos os mods do pack (os de servidor rodam no servidor interno do single player). No servidor dedicado, só confere e avisa no log o que falta ou está diferente, sem contar os mods de cliente.
- Sem internet, o jogo segue com os arquivos que já tem.

Para o site servir o zip do Prism, o `.jar` e o kit, gere o `.jar` (`gradlew build` no projeto do mod) e copie para `server/data/workbench-sync.jar` (ou aponte `SYNC_JAR` para ele).

### Modo desenvolvedor (montar o pack pela instância)

- Na aba Versões do pack, o modo desenvolvedor gera uma chave (uma por editor; gerar outra desliga a anterior) e entrega a **instância de desenvolvedor do Prism** (`<pack> (dev)`, com memória e argumentos do rascunho) ou o **kit** para outros launchers. Os dois levam o Workbench Sync, o link do canal Teste e `.workbench_sync/dev.json` com a chave, fora de `config/` de propósito. Não passe nenhum deles para os jogadores.
- Na instância com esse kit, o jogo confere ao abrir se a pasta `mods` mudou desde a versão instalada (mod novo, tirado ou trocado). Se mudou, o atualizador calcula os hashes de cada `.jar` (guardados em `.workbench_sync/hashes.json`) e manda a lista para `POST /api/dev/push`. O servidor identifica cada um no Modrinth (sha512) e no CurseForge (impressão digital murmur2) e mostra o que mudaria no rascunho: **Enviar para o rascunho** ou **Agora não**. O jogo segue abrindo nos dois casos.
- Enviar leva para o rascunho o que mudou na instância: mods, versões fixadas, mods próprios, configs, Minecraft e versão do loader. Com mais de um editor, as mudanças dos outros que esta instância não mexeu continuam no rascunho (veja [Vários editores](#vários-editores)). A versão continua sendo publicada pelo site.
- Se as duas plataformas conhecem o `.jar`, vale a que o rascunho já usa (senão, o Modrinth). Um `.jar` que nenhuma plataforma conhece entra como [mod próprio](#mods-próprios).
- Depois de publicar, a instância de quem enviou adota a versão sem baixar nada. Se um `.jar` do pack estiver com outro nome na instância, ele é renomeado em vez de baixado de novo, para o mod não ficar duplicado.
- Depois de "Agora não" ou de um envio, ele só pergunta de novo quando os mods ou os configs mudarem (fica em `.workbench_sync/dev-state.json`). Também funciona num pack ainda sem versão publicada, para começar o pack pela instância.

### Configs no pack

- A instância de desenvolvimento manda também as pastas `config`, `defaultconfigs` e `kubejs` (até 8 MB por arquivo, 3000 arquivos e 100 MB no total). Ficam sempre de fora: `config/workbench_sync.json`, backups e temporários (`.bak`, `.old`, `.tmp`, `.log`, `.lock`) e as pastas que o KubeJS gera (`kubejs/exported`, `kubejs/probe`).
- Na aba Versões, o cartão **Configs** mostra os arquivos do rascunho. Dá para abrir cada um e tirar um arquivo ou uma pasta do pack: ele entra na lista de ignorados, e a instância não manda mais.
- O servidor guarda cada arquivo pelo sha512 em `server/data/blobs` (ou `BLOB_DIR`). O mesmo conteúdo em várias versões ocupa espaço uma vez. Antes de gravar o rascunho, a instância manda só os arquivos que o servidor ainda não tem (`POST /api/dev/blobs`). O launcher baixa por `/api/m/<código>/file/<sha512>`, que só entrega arquivos de versões daquele pack.
- O manifesto com configs usa o formato 3. O Workbench Sync de antes desta mudança não lê esse formato e pede para baixar o kit de novo.
- Na instância do jogador, um config só é trocado quando o pack mudou aquele arquivo desde a versão instalada. Se o jogador tinha mexido nele, a cópia dele vai para `.workbench_sync/replaced`. Config que o pack não mudou fica como está, mesmo editado (pelo jogador ou pelo próprio mod ao abrir o jogo). Config que sai do pack continua no disco.
- No servidor dedicado, o log separa os mods diferentes do pack (aviso) dos configs diferentes (só informação, porque o servidor pode ter os seus).

### Mods próprios

`.jar` que não estão no Modrinth nem no CurseForge: o mod do próprio dev, um build local, um fork. Entram de dois jeitos: pela instância de desenvolvedor (todo `.jar` não identificado) ou pelo botão **Enviar .jar** do cartão **Mods próprios** na lista do pack (até 50 MB por arquivo, 300 por pack).

- O site lê o ID, o nome e a versão de dentro do `.jar` (`neoforge.mods.toml`, `mods.toml`, `fabric.mod.json` ou `quilt.mod.json`). Um `.jar` novo com o mesmo ID de mod (ou o mesmo nome sem a versão) substitui o anterior, então mandar a 0.4 no lugar da 0.3 é só enviar de novo.
- Cada mod próprio escolhe como chega ao jogador:
  - **Enviar ao site** (padrão): o `.jar` fica guardado pelo sha512 no servidor e o Workbench Sync baixa por `/api/m/<código>/file/<sha512>`.
  - **Link externo**: um link `https://` (uma release no GitHub, por exemplo). O Workbench Sync baixa de lá e confere o sha512 do arquivo do pack; se o arquivo do link for outro, não instala. Trocar o `.jar` de um mod com link volta a entrega para o site, porque o link aponta para o arquivo antigo.
  - **O jogador coloca**: o site não distribui. O Workbench Sync procura o arquivo (pelo hash) na pasta Downloads; se não achar, a janela pede para o jogador colocar o `.jar` à mão.
- Também dá para escolher o lado (cliente, servidor ou ambos) e baixar o `.jar` de volta.
- O manifesto com um mod "o jogador coloca" usa o formato 4 (o Workbench Sync de antes desta mudança pede para baixar o kit de novo).
- Os mods próprios ainda não entram no `.mrpack` exportado.

## Vários editores

- O dono gera um **link de convite** no cartão **Editores** (aba Versões). Quem abre o link logado entra como editor. Dá para gerar outro link (o anterior para de funcionar) ou desligar os convites.
- Editores fazem tudo no rascunho: mods, mods próprios, configs, instância recomendada. Também usam a própria instância de desenvolvedor e publicam versões, inclusive no canal Estável. Só o dono apaga o pack, troca o link secreto e cuida dos editores. O dono tira editores, e o editor pode sair sozinho; quem sai perde a chave do modo desenvolvedor na hora.
- O cartão **Atividade** mostra quem fez o quê: edições do rascunho (juntadas por 10 minutos), envios pela instância, mods próprios, versões publicadas, entradas e saídas.
- **Juntar mudanças:** o servidor guarda, para cada editor, o retrato do que a instância dele tinha da última vez (ou a versão publicada que ela instalou). Ao enviar, cada mod, mod próprio e config é comparado em três pontas (esse retrato, o rascunho e a instância):
  - mudou só na instância: vale a instância;
  - mudou só no rascunho (outro editor mexeu): fica o rascunho;
  - mudou nos dois, de jeitos diferentes: é **conflito**. A janela do jogo lista cada um com "manter a do rascunho"; sem marcar, vale a instância de quem está enviando.
- A janela também avisa quando outros editores mexeram no rascunho desde a última vez e quando já existe versão publicada mais nova que a da instância.

## Como funcionam as tags

- Cada voto é **concordo / discordo** em "este mod tem esta tag". A tag vale para o mod quando tem pelo menos 1 voto e 60% de concordância; a força exibida usa o limite inferior de Wilson, então muitos votos pesam mais que poucos.
- Tags do tipo **capacidade** (◆) entram na detecção de redundância: dois mods do pack com a mesma capacidade geram um aviso até alguém votar se eles são redundantes ou complementares.
- **Relações entre pares** (redundantes, complementares, incompatíveis, precisam de patch) também são votadas, com observação e link de fonte opcionais.
- Qualquer usuário propõe tags; moderadores aprovam, editam, marcam como obsoletas ou mesclam.

## Stack

- Site: Vite + React + TypeScript, Cytoscape (com dagre) e JSZip.
- API: Hono em Node, Better Auth (e-mail/senha + OAuth), Kysely + better-sqlite3. Só a API fala com o Modrinth (com cache: projetos por 24 h, versões por 6 h).

## Estrutura

- `src/lib/`: cache de mods (`mods.ts`), packs da conta (`packs.ts`), cache da comunidade (`community.ts`), checagem do pack (`packCheck.ts`), versões, exportação, login (`auth.ts`)
- `src/lib/featureKb.ts`: sugestões de tag para mods conhecidos
- `src/components/ModBrowser.tsx`: a busca com tags (usada no Catálogo e no "Adicionar mods" do pack); `ModDrawer.tsx`: a ficha do mod
- `src/pages/`: uma página por seção
- `shared/`: tipos usados pelo site e pela API (`mods.ts`, `community.ts`)
- `server/src/`: API (`routes.ts`), catálogo de mods e busca (`mods.ts`), cliente do Modrinth (`modrinth.ts`), autenticação (`auth.ts`), banco e migrações (`db.ts`), taxonomia inicial (`seed.ts`)
- `ROADMAP.md`: próximos passos (também aparece na página Roadmap)
