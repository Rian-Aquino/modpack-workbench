# Modpack Workbench

A hub of tools for building Minecraft modpacks: mod search with community tags on top (to find mods that do the same thing), and a pack builder that warns about problems and shows the pack's mods as a graph.

## Running

```powershell
npm install
copy server\.env.example server\.env   # then fill in BETTER_AUTH_SECRET (see the comment in the file)
npm run dev
```

Open http://localhost:5178. `npm run dev` starts the site (Vite, port 5178) and the API (port 8787) together; Vite forwards `/api` to the API. To start just one of them: `npm run dev:web` or `npm run dev:server`.

**Where the data lives:** everything is on the server, in SQLite (`server/data/app.db`, outside git; Turso in production): accounts, each account's packs, tags, votes, relations between mods and the mod catalog.

**How the catalog is built:** there is no list to import. Mods come into the server (with Modrinth data, versions and dependencies) as someone searches, opens, votes on or adds them to a pack. The ones that have no tag yet show up in **Tags → Untagged mods** for the community to classify.

**First account = admin.** If `ADMIN_EMAILS` is empty, the first account created becomes admin. To start from scratch, delete `server/data/`.

### Sign-in with Google

1. At https://console.cloud.google.com/apis/credentials create an "OAuth client ID" of type **Web application**.
2. Authorized redirect URI: `http://localhost:5178/api/auth/callback/google` (in production, use your domain).
3. Fill in `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET` in `server/.env` and restart the API. The button shows up by itself on the sign-in page.

Discord, GitHub and Microsoft are wired the same way: just fill in `<PROVIDER>_CLIENT_ID` / `_SECRET`. For another provider, add its name to `SUPPORTED_SOCIAL` (`server/src/auth.ts`) and its label to `PROVIDER_LABEL` (`src/pages/Login.tsx`).

### Production

```powershell
npm run build
npm start
```

The API serves the built site (`dist/`) on the same port. Set `BETTER_AUTH_URL` to the public URL. To put it online for free, see [Deploy](#deploy-vercel--turso--supabase).

## Deploy (Vercel + Turso + Supabase)

Everything on free plans, nothing on your own machine:

| Part | Service | What goes there |
|---|---|---|
| Site + API | **Vercel** (Hobby) | `dist/` as static files and the whole API as one Node function (`server/src/vercel.ts`). Free `*.vercel.app` domain with HTTPS. |
| Database | **Turso** | The same SQLite, remote (libSQL). Locally it stays the `server/data/app.db` file. |
| Files | **Supabase Storage** | Configs and custom mods (`blobs/<sha512>`), in a private bucket. Locally they stay in `server/data/blobs`. |

How it fits together:

- `npm run build:vercel` (Vercel's build command, in `vercel.json`) builds the site, runs the migrations against Turso (`npm run migrate`, production deployments only) and assembles `.vercel/output` (`scripts/build-vercel.mjs`): the static site, the function bundled by esbuild with the Workbench Sync `.jar` (`server/assets/workbench-sync.jar`) and a daily cron.
- Vercel caps a request or response at ~4.5 MB, so files don't go through the API: uploads (custom mods from the site, configs and `.jar` files from the developer instance) go straight to Supabase through a signed link (`POST /api/packs/:id/uploads`, `POST /api/dev/uploads`), and the server checks the sha512 before keeping the file. Downloads are redirected to a signed link.
- Turso doesn't keep `PRAGMA foreign_keys` between requests, so the `ON DELETE CASCADE` are also done by triggers (`ensureCascadeTriggers` in `server/src/db.ts`).
- The free plans pause when idle (Supabase after 1 week, Turso after 10 days): the daily cron (`/api/cron/daily`) touches both and deletes abandoned uploads.

### First time

1. **GitHub**: push this repository to GitHub (private is fine).
2. **Turso** (https://turso.tech, sign in with GitHub): create a database in the region closest to Vercel's (`aws-us-east-1`, Washington). Copy its URL (`libsql://…`) and create a token.
   - To take the current data along instead of starting empty, create the database from the local file with the Turso CLI: stop the local server and run `turso db import server/data/app.db` (it creates a database named `app`). Starting empty, the first account created becomes admin (or the ones in `ADMIN_EMAILS`).
3. **Supabase** (https://supabase.com): create a project. In *Project Settings → API keys*, copy the project URL and the **secret / service_role** key (server only). The `files` bucket is created by the first deploy.
4. **Vercel** (https://vercel.com, sign in with GitHub): *Add New → Project*, import the repository. Framework: **Other** (the rest comes from `vercel.json`). Before deploying, in *Environment Variables* (Production only), add:

| Variable | Value |
|---|---|
| `BETTER_AUTH_SECRET` | a new random secret (`node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"`) |
| `BETTER_AUTH_URL` | the site URL, e.g. `https://your-pack.vercel.app` (after the first deploy, if the name changes, update it and redeploy) |
| `DATABASE_URL` / `DATABASE_AUTH_TOKEN` | Turso URL and token |
| `SUPABASE_URL` / `SUPABASE_SERVICE_KEY` | Supabase project URL and secret key |
| `CRON_SECRET` | another random secret (Vercel sends it to the daily cron) |
| `ADMIN_EMAILS` | your e-mail (optional) |
| `CURSEFORGE_API_KEY` | optional, as in `server/.env` |
| `GOOGLE_CLIENT_ID` / `GOOGLE_CLIENT_SECRET` | optional; in Google's console add the redirect `https://your-pack.vercel.app/api/auth/callback/google` |

5. Deploy. Every push to the main branch deploys again; pushes to other branches make previews that don't touch the database.

### Updating Workbench Sync

The `.jar` the site distributes is `server/assets/workbench-sync.jar` (in git). After changing the mod: `gradlew jar` in its project, copy `build/libs/workbench_sync-*.jar` over that file, commit and push. Locally, `server/data/workbench-sync.jar` takes precedence if it exists.

## What's there

| Page | What for |
|---|---|
| **Catalog** | Searches Modrinth or CurseForge (source picker; text, loader, MC version, side) with the community tags on each result — or "no tag". Filtering by tag or category uses the server catalog. Each mod's details have tag votes, relations with other mods, compatibility, dependencies and other mods with the same capability. |
| **Tags** | Tree taxonomy (category › capability › feature, plus traits and ecosystems), queue of untagged mods, proposing new tags and moderation (proposal queue, merging, user roles, history). |
| **Modpacks** | They live in your account. Pick MC + loader and add mods through the same search as the catalog. The pack warns about incompatible versions, missing dependencies (with a button to add them), incompatible/redundant mods (community votes) and possible overlap when two mods have the same capability — with buttons to vote "they are redundant" or "they are complementary" right there. Each mod shows the **side** it runs on, and the list can be filtered by it. The pack's **Graph** view shows the dependencies of the chosen versions, voted relations and mods with the same capability. The **Versions** view publishes pack versions and shows the link for the launcher. Exports **.mrpack**, Markdown or CSV. |

## Mod side (client / server / both)

It's not a tag: it's a single property of each mod, computed from what Modrinth states (`client_side` and `server_side`: required, optional or unsupported).

- **Client**: doesn't go on the server (e.g. Sodium, Iris).
- **Server**: players don't need to install it (e.g. Lithostitched).
- **Both**: runs on both; the details say whether it is required or optional on each side.

In Workbench Sync, the client installs every mod of the pack, including server ones (in single player the game runs an internal server); only the dedicated server leaves the client mods out.

## CurseForge

- Needs an API key (create one at https://console.curseforge.com and put it in `CURSEFORGE_API_KEY` in `server/.env`). Without it, the source picker keeps CurseForge off and everything works with Modrinth only.
- **Text search is off by default** (until the third-party API key comes out). With CurseForge selected, the search field takes the mod's **Project ID** (the number shown on the side of the mod page, under "About Project") or a link that contains it (`…/projects/245755`). Links with the mod name (`…/mc-mods/waystones`) don't work, because they have no ID. To turn search on: `CURSEFORGE_SEARCH=1` in `server/.env`. Filtering by tag keeps working, through the server catalog.
- **Nothing that comes from the API is stored** (the [API terms](https://support.curseforge.com/support/solutions/articles/9000207405-curse-forge-3rd-party-api-terms-and-conditions) forbid storing or caching it). Like packwiz, the database keeps only IDs: the mod row (for votes and relations) and, in published versions, name, file name and sha1. Name, icon, versions and dependencies come from the API on demand, with a 10-minute cache in the server's memory only. The download link and size of each file are requested from the API every time Workbench Sync fetches the manifest (the manifest fails with 502 if CurseForge is down).
- The key stays on the server: the site and Workbench Sync never receive it. Anyone hosting another copy of the site needs their own key.
- CurseForge mods enter the catalog as `cf-<id>` (the same mod on Modrinth stays a separate entry). Dependencies, versions and the pack check work the same; the mod side is only known when the author marks the files with "Client"/"Server".
- CurseForge only gives sha1 (not sha512): the manifest switches to format 2 when the pack has those files. Packs with Modrinth mods only stay on format 1.
- When the author doesn't allow downloads by other apps, the manifest carries the file page instead of the link. Workbench Sync shows a screen with **Open page** for each one; the player downloads it in the browser and the mod picks the file up from the Downloads folder (it checks the hash, even if the browser renamed it), or the player chooses the file by hand.
- The exported .mrpack leaves CurseForge mods out (the format only accepts links from Modrinth and a few other sites).

## Translation layers (Roxy, Sinytra Connector…)

Some mods make mods from another loader, or another MC version, run in the pack. The builder understands two cases:

- **Exact required version** (comes from Modrinth, nothing to register): when a mod of the pack requires a specific version of another mod, that version is valid even if it is for another loader/MC. E.g. **Roxy** (NeoForge 1.21.1) requires voxy 0.2.16-beta for **Fabric 1.21.11** — it goes into the pack with the "via Roxy" badge.
- **Loader bridge** (list in `shared/bridges.ts`): with **Sinytra Connector** in a NeoForge/Forge pack, Fabric mods for the same MC become valid ("via Sinytra Connector") and the pack's search shows NeoForge + Fabric. Without Connector, a Fabric-only mod raises an error with an "Add Sinytra Connector" button.
- Dependencies of translated mods count by the mod's presence (without requiring the exact version), and Fabric API is fulfilled by **Forgified Fabric API**.
- For layers the site doesn't know, each mod's version picker has an "Other loaders / MC" group: any version can be pinned by hand (it becomes a warning, not an error).

## Pack versions and updating in the launcher

- The pack you edit is a **draft**. **Publish version** freezes a snapshot of it: the mods, the exact version of each one (with hash), Minecraft and the loader. Published versions don't change; the list of what changed is computed by comparing with the previous one.
- Each version goes to a **channel**: **Testing** (you and testers get every new version) or **Stable** (players). A testing version can be marked as stable later.
- Each pack has a **secret link** (only the owner generates another one and revokes the old one): `/api/m/<code>/<stable|test|version-id>/manifest.json`. It is the manifest read by **Workbench Sync** (format in `shared/syncManifest.ts`). Modrinth and CurseForge `.jar` files don't go through the site: each mod points to the file on the platform. Only [custom mods](#custom-mods) sent to the site are served by it.
- The Versions tab offers three ways to take each channel to the launcher:
  - **Prism** (`/api/m/<code>/<channel>/prism.zip`): a ready instance to import into Prism Launcher or MultiMC, with Workbench Sync running before the game opens (see below).
  - **Existing instance**: download `workbench-sync.jar` into the instance's `minecraft` folder and paste the pre-launch command (already with the link) in Edit instance → Settings → Custom commands.
  - **Mod kit** (`/api/m/<code>/<channel>/kit.zip`), for launchers without a pre-launch command: the `.jar` in `mods/` and `config/workbench_sync.json` with the link. Just extract it into the instance folder.
- The **loader version** is picked from a searchable list, from the official sources (NeoForge and Forge maven, Fabric and Quilt meta). New pack, MC change or loader change: the site picks the newest stable one by itself (on Forge, the "recommended" one).
- Publishing requires a version with a file for each mod (and the link of each custom mod delivered by link). Problems from the check only raise warnings.

## Workbench Sync

A Java program (separate project, in `../../modpack-workbench`) that keeps the instance matching a published version of the pack. The same `.jar` runs in two ways: in Prism/MultiMC's pre-launch, before the game opens, or as a NeoForge mod in any launcher.

### In Prism (before the game opens)

- The zip's instance already comes with the pre-launch command: `"$INST_JAVA" -jar "$INST_MC_DIR/workbench-sync.jar" prelaunch "$INST_MC_DIR" "$INST_DIR"` (the link, when it goes in the command, is the last argument). Prism always has a Java, so there is nothing to install.
- If the instance differs from the channel's version, the window opens with the notes and the changes. **Update now** downloads, checks the sha512 and swaps the files right there; the game opens right after, already with the new pack. No need to close and reopen.
- Works with any loader (reads the Minecraft and loader version from the instance's `mmc-pack.json` and warns if they differ from the pack). The log is in `minecraft/.workbench_sync/updater.log`.
- If the command fails (broken Java, for example), Prism doesn't open the game and shows the error in the instance console.
- **Prism metadata**: for each Modrinth / CurseForge mod of the pack, Workbench Sync writes `mods/.index/<slug>.pw.toml` (the same format Prism writes when it installs a mod). That way Prism knows the mod is installed and doesn't download it again when another mod added in Prism depends on it. Only files with the `x-workbench-sync` key are Workbench Sync's; Prism's own metadata is never touched.
- **Duplicate mods**: two `.jar` files with the same mod ID crash the game, so the pre-launch disables the extra copy (renames it to `.jar.disabled`, which Prism lists as a disabled mod) and says so in the window. For players the pack's file stays; in developer mode the newest version stays, so the next push takes it to the draft.

### Memory and Java arguments

- In the **Recommended instance** card (Versions tab) the pack owner sets recommended memory, minimum memory and Java arguments. They go with the next published version, in the manifest.
- The Prism zip already starts with these values (the instance's own memory and arguments).
- On updates Workbench Sync **only warns**, it never changes the instance (Prism keeps `instance.cfg` in memory and rewrites the file when the game opens). It keeps the last recommendation seen in `.workbench_sync/instance.json` and warns when:
  - the instance uses less than the minimum (always);
  - the recommendation changed and the instance still had the previous recommendation (whoever chose another value isn't bothered);
  - the first time, if the instance uses less than the recommended amount.
- The same goes for the Java arguments. An instance without its own memory setting uses Prism's global settings, and that is what counts.

### As a mod (other launchers)

- When the game opens, it downloads the manifest. If the instance differs, it opens a window (a separate Java process) with the notes of the new versions and the list of changes: **Update now** or **Play as is**.
- Updating downloads the files and checks the sha512 with the game still open; then the game closes, the files are swapped and you just open it again.
- With no configuration, it asks for the link in a window (it accepts the manifest link or the kit link). To switch channels, edit or delete `config/workbench_sync.json`.
- It only touches the files it installed itself (recorded in `.workbench_sync/state.json`); files that leave the pack go to `.workbench_sync/cache` (up to 1 GB) and come back from there if the pack uses them again.
- The client installs every mod of the pack (server ones run on the single-player internal server). On a dedicated server, it only checks and logs what is missing or different, not counting client mods.
- Without internet, the game goes on with the files it already has.

The site serves the Prism zip, the `.jar` and the kit with `server/assets/workbench-sync.jar` (see [Updating Workbench Sync](#updating-workbench-sync)); `server/data/workbench-sync.jar`, if it exists, takes precedence locally, and `SYNC_JAR` points to another one.

### Developer mode (building the pack from the instance)

- In the pack's Versions tab, developer mode generates a key (one per editor; generating another one turns the previous one off) and hands out the **Prism developer instance** (`<pack> (dev)`, with the draft's memory and arguments) or the **kit** for other launchers. Both carry Workbench Sync, the Testing channel link and `.workbench_sync/dev.json` with the key, outside `config/` on purpose. Don't give either of them to players.
- In the instance with that kit, the game checks on startup whether the `mods` folder changed since the installed version (new, removed or swapped mod). If it did, the updater computes the hashes of each `.jar` (kept in `.workbench_sync/hashes.json`) and sends the list to `POST /api/dev/push`. The server identifies each one on Modrinth (sha512) and on CurseForge (murmur2 fingerprint) and shows what would change in the draft: **Send to the draft** or **Not now**. The game keeps opening either way.
- Sending takes what changed in the instance to the draft: mods, pinned versions, custom mods, configs, Minecraft and loader version. With more than one editor, the others' changes that this instance didn't touch stay in the draft (see [Several editors](#several-editors)). The version is still published from the site.
- If both platforms know the `.jar`, the one the draft already uses wins (otherwise, Modrinth). A `.jar` no platform knows comes in as a [custom mod](#custom-mods).
- After publishing, the sender's instance adopts the version without downloading anything. If a pack `.jar` has another name in the instance, it is renamed instead of downloaded again, so the mod doesn't end up duplicated.
- After "Not now" or a push, it only asks again when the mods or the configs change (kept in `.workbench_sync/dev-state.json`). It also works on a pack with no published version yet, to start the pack from the instance.
- **The site comes first.** When there is a newer published version, the developer instance updates before anything is sent, comparing three ways (the installed version, the site's and the instance):
  - what the site changed since the installed version comes down;
  - what only the instance changed stays as it is, mods included (it goes to the draft right after);
  - changed in both: the site wins. The update window lists those files, and the instance's copy goes to `.workbench_sync/replaced`;
  - a file the version brings exactly as this instance last pushed it (`.workbench_sync/dev-pushed.json`) is the developer's own change coming back, so a newer local edit stays.
- Only after updating does it offer to send what's left of the local changes. If the update is declined or fails, nothing is sent that time. Inside the game (the mod, without the pre-launch), the game closes to swap the files and the push is offered on the next launch.

### Configs in the pack

- The developer instance also sends the `config`, `defaultconfigs` and `kubejs` folders (up to 8 MB per file, 3000 files and 100 MB in total). Always left out: `config/workbench_sync.json`, `config/sodium-fingerprint.json` (it describes the computer), backups and temporary files (`.bak`, `.old`, `.tmp`, `.log`, `.lock`) and the folders KubeJS generates (`kubejs/exported`, `kubejs/probe`).
- **A new config only goes into the pack if the developer chooses it.** Mods write lots of files on their own (defaults on the first launch, video settings, window sizes), so Workbench Sync records the version each mod generated (`.workbench_sync/config-baseline.json`) and only offers configs changed after that. They show up in the push window under **Configs outside the pack**, unticked; the ticked ones go into the draft. The ones left unticked aren't offered again until they change once more. On the first sighting, a file changed more than 2 minutes after it was created counts as already edited. Configs already in the pack are always sent as before.
- In the Versions tab, the **Configs** card shows the draft's files. Each one can be opened, and a file or folder can be taken out of the pack: it goes into the ignore list, and the instance stops sending it.
- The server stores each file by sha512 in `server/data/blobs` (or `BLOB_DIR`; in production, Supabase Storage). The same content in several versions takes space once. Before saving the draft, the instance sends only the files the server doesn't have yet, straight to the storage through upload links (`POST /api/dev/uploads`). The launcher downloads through `/api/m/<code>/file/<sha512>`, which only serves files from versions of that pack.
- The manifest with configs uses format 3. A Workbench Sync from before this change can't read that format and asks to download the kit again.
- In the player's instance, a config is only swapped when the pack changed that file since the installed version. If the player had changed it, their copy goes to `.workbench_sync/replaced`. A config the pack didn't change stays as it is, even if edited (by the player or by the mod itself when the game opens). A config that leaves the pack stays on disk.
- On the dedicated server, the log separates mods that differ from the pack (warning) from configs that differ (info only, because the server may have its own).

### Custom mods

`.jar` files that are on neither Modrinth nor CurseForge: the dev's own mod, a local build, a fork. They come in two ways: through the developer instance (every unidentified `.jar`) or with the **Upload .jar** button on the **Custom mods** card in the pack list (up to 50 MB per file, 300 per pack).

- The site reads the ID, name and version from inside the `.jar` (`neoforge.mods.toml`, `mods.toml`, `fabric.mod.json` or `quilt.mod.json`). A new `.jar` with the same mod ID (or the same name without the version) replaces the previous one, so shipping 0.4 instead of 0.3 is just uploading again.
- Each custom mod chooses how it reaches players:
  - **Through the server** (default): the `.jar` is stored by sha512 on the server and Workbench Sync downloads it from `/api/m/<code>/file/<sha512>`.
  - **External link**: an `https://` link (a GitHub release, for example). Workbench Sync downloads from there and checks the sha512 of the pack's file; if the file behind the link is a different one, it doesn't install it. Replacing the `.jar` of a mod with a link switches delivery back to the server, because the link points to the old file.
  - **Players place it**: the site doesn't distribute it. Workbench Sync looks for the file (by hash) in the Downloads folder; if it isn't there, the window asks the player to place the `.jar` by hand.
- The side (client, server or both) can be chosen too, and the `.jar` can be downloaded back.
- A manifest with a "players place it" mod uses format 4 (a Workbench Sync from before this change asks to download the kit again).
- Custom mods don't go into the exported `.mrpack` yet.

## Several editors

- The owner generates an **invitation link** in the **Editors** card (Versions tab). Whoever opens the link while signed in joins as an editor. Another link can be generated (the previous one stops working), or invitations can be turned off.
- Editors do everything in the draft: mods, custom mods, configs, recommended instance. They also use their own developer instance and publish versions, including on the Stable channel. Only the owner deletes the pack, changes the secret link and manages editors. The owner removes editors, and an editor can leave on their own; whoever leaves loses their developer-mode key right away.
- The **Activity** card shows who did what: draft edits (grouped by 10 minutes), pushes from the instance, custom mods, published versions, people joining and leaving.
- **Merging changes:** for each editor, the server keeps a snapshot of what their instance had last time (or the published version it installed). On sending, each mod, custom mod and config is compared three ways (that snapshot, the draft and the instance):
  - changed only in the instance: the instance wins;
  - changed only in the draft (another editor changed it): the draft stays;
  - changed in both, in different ways: it's a **conflict**. The game window lists each one with "keep the draft's"; unticked, the sender's instance wins.
- The window also warns when other editors changed the draft since last time and when there is already a published version newer than the instance's.

## How tags work

- Each vote is **agree / disagree** on "this mod has this tag". The tag counts for the mod when it has at least 1 vote and 60% agreement; the strength shown uses the Wilson lower bound, so many votes weigh more than a few.
- **Capability** tags (◆) feed redundancy detection: two mods of the pack with the same capability raise a warning until someone votes whether they are redundant or complementary.
- **Relations between pairs** (redundant, complementary, incompatible, needs a patch) are voted on too, with an optional note and source link.
- Any user proposes tags; moderators approve, edit, deprecate or merge them.

## Translations

The interface is in English, and the site is ready for other languages (i18next + react-i18next). The texts live in `src/i18n/locales/<language>/`, one JSON file per area of the site, merged in that folder's `index.ts`. English is the source language: the keys are typed from it, and a key missing in another language falls back to English. To add a language:

1. Copy `src/i18n/locales/en/` to `src/i18n/locales/<code>/` (e.g. `pt-BR`) and translate the values. Keep the keys, the `{{placeholders}}`, the tags inside the texts (`<b>`, `<link>`, `<code>`) and the `_one` / `_other` plural suffixes (languages with more plural forms add `_few`, `_many`…).
2. Add the language to `LANGUAGES` in `src/i18n/index.ts`.

The language picker shows up by itself in the account menu once there is more than one language. The choice is saved in the browser; on the first visit, the browser's language is used. The server's error messages and the Workbench Sync window are in English only.

## Stack

- Site: Vite + React + TypeScript, Mantine, i18next, Cytoscape (with dagre) and JSZip.
- API: Hono on Node, Better Auth (e-mail/password + OAuth), Kysely + libSQL (local SQLite file or Turso), files on disk or in Supabase Storage. Only the API talks to Modrinth (with a cache: projects for 24 h, versions for 6 h).

## Layout

- `src/lib/`: mod cache (`mods.ts`), the account's packs (`packs.ts`), community cache (`community.ts`), pack check (`packCheck.ts`), versions, export, sign-in (`auth.ts`)
- `src/lib/featureKb.ts`: tag suggestions for well-known mods
- `src/i18n/`: translations (see [Translations](#translations))
- `src/components/ModBrowser.tsx`: the search with tags (used in the Catalog and in the pack's "Add mods"); `ModDrawer.tsx`: the mod details
- `src/pages/`: one page per section
- `shared/`: types and rules used by the site and the API (`mods.ts`, `community.ts`, …)
- `server/src/`: API (`routes.ts`), mod catalog and search (`mods.ts`), Modrinth client (`modrinth.ts`), authentication (`auth.ts`), database and migrations (`db.ts`), initial taxonomy (`seed.ts`)
- `ROADMAP.md`: next steps (also shown on the Roadmap page)
