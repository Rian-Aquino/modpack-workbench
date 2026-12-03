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
| **Catálogo** | Busca no Modrinth (texto, loader, versão do MC, lado) com as tags da comunidade em cada resultado — ou "sem tag". Filtrar por tag ou categoria usa o catálogo do servidor. A ficha de cada mod tem votos de tags, relações com outros mods, compatibilidade, dependências e outros mods com a mesma capacidade. |
| **Tags** | Taxonomia em árvore (categoria › capacidade › feature, mais características e ecossistemas), fila de mods sem tag, proposta de tags novas e moderação (fila de propostas, mesclar, papéis de usuário, histórico). |
| **Modpacks** | Ficam na sua conta. Escolha MC + loader e adicione mods pela mesma busca do catálogo. O pack avisa sobre versão incompatível, dependência faltando (com botão para adicionar), mods incompatíveis/redundantes (votos da comunidade) e possível sobreposição quando dois mods têm a mesma capacidade — com botões para votar "são redundantes" ou "são complementares" ali mesmo. Cada mod mostra o **lado** onde roda e dá para filtrar a lista por ele. A visão **Grafo** do pack mostra dependências das versões escolhidas, relações votadas e mods com a mesma capacidade. Exporta **.mrpack**, Markdown ou CSV. |

## Lado do mod (cliente / servidor / ambos)

Não é tag: é uma propriedade única de cada mod, calculada a partir do que o Modrinth informa (`client_side` e `server_side`: obrigatório, opcional ou não suporta).

- **Cliente**: não vai no servidor (ex.: Sodium, Iris).
- **Servidor**: os jogadores não precisam instalar (ex.: Lithostitched).
- **Ambos**: roda nos dois; a ficha diz se é obrigatório ou opcional em cada lado.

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
