# Roadmap

## v0.1 — MVP (done)
- [x] Mod catalog: loader, MC versions, link, notes, source (Modrinth / CurseForge / manual)
- [x] Quick triage of untagged mods
- [x] Import through the Modrinth API: description, categories, versions, dependencies (requires / optional / incompatible / embedded)
- [x] Import of browser bookmarks (exported HTML) and link lists, with a folder filter
- [x] CurseForge links: automatic match with Modrinth by slug (flagged for review)
- [x] Manual relations: "requires", "optional", "conflicts with"
- [x] Dependency graph inside the pack (chosen versions, conflicts, overlap)
- [x] Mod side (client / server / both) from Modrinth, with a filter in the catalog and in the pack
- [x] Modpack builder: warnings for redundant mods, missing dependencies, conflicts and incompatible versions, with 1-click fixes
- [x] Pin a specific version of a mod in the pack
- [x] Export the pack: .mrpack (Modrinth/Prism/ATLauncher), Markdown, CSV
- [x] JSON backup/restore

## v0.2 — Accounts and community tags (done)
- [x] Own server (Hono + SQLite) with accounts: e-mail/password and Google; Discord/GitHub/Microsoft with configuration only
- [x] User / moderator / admin roles, write limit and action history
- [x] Tree taxonomy (category › capability › feature, traits, ecosystems)
- [x] Agree/disagree votes on tags per mod, with strength from the Wilson bound
- [x] Proposing tags; moderation: approve, edit, deprecate, merge
- [x] Voted relations between pairs of mods (redundant, complementary, incompatible, needs a patch) with a source
- [x] Possible overlap warning by capability, with voting straight from the builder
- [x] Migration of the old features to votes
- [x] Catalog on the server: the Catalog page becomes the Modrinth search with tags on top; mods enter the server as they are used
- [x] Packs saved in the account (browser storage, bookmark import, local backup and notes are gone)

## v0.3 — Pack versions
- [x] Publish immutable pack versions (suggested number, notes, changes computed automatically)
- [x] Stable and Testing channels; mark a testing version as stable
- [x] Own manifest through a secret link, with a kit (mod + configuration) per channel
- [x] Restore a published version as the draft
- [x] Workbench Sync mod (NeoForge): warns about a new version and updates the instance in any launcher; on the server, warns in the log
- [x] Developer mode, phase 1: the pack builder's instance identifies the .jar files (Modrinth by sha512, CurseForge by fingerprint) and sends the mod list to the draft; versions are still published on the site
- [x] Developer mode, phase 2: configs (`config`, `defaultconfigs`, `kubejs`) in versions, stored by hash, sent from the instance and distributed by Workbench Sync without deleting what the player changed
- [x] Workbench Sync in Prism/MultiMC's pre-launch: ready instance zip per channel, command to hook up an existing instance, update before the game opens (any loader); the mod stays for other launchers
- [x] Prism metadata (`mods/.index`) for the pack's mods, so Prism doesn't download them again as another mod's dependency; duplicate mods (same mod ID) disabled before the game opens
- [x] Recommended memory and Java arguments: the Prism zip starts with them, and on updates Workbench Sync only warns whoever still had the previous recommendation (or is below the minimum)
- [ ] Connector for existing instances: one click (or an `.exe`) that finds Prism and puts the `.jar` and the command in the chosen instance, with nothing to paste by hand
- [ ] Apply the recommended memory automatically (only with Prism closed: it keeps `instance.cfg` in memory and rewrites it when the game opens)
- [x] The dev's custom mods: .jar upload (up to 50 MB), external link checked by hash, or "players place it"; .jar files the platforms don't know come in this way from the instance
- [x] Developer mode, phase 3: several editors per pack (invitation link), activity log and merging of each instance's changes, with a choice on conflicts
- [x] Developer instance: the site comes first (updates before sending, keeping what only the instance changed) and new configs only go into the pack when chosen (only the ones changed after the mod generated them are offered)
- [ ] Custom mods in the exported `.mrpack`
- [ ] Clean up server files (blobs) no version or draft uses anymore
- [ ] Export every version (.mrpack / zip)
- [ ] Optional GitHub mirror (commit, tag and release for each version)

## v0.4 — Community, next steps
- [ ] Real password recovery by e-mail (today the link goes to the server log)
- [ ] Public page for each mod with tags and relations (without needing the mod in the catalog)
- [ ] Vote weight by reputation / limit votes from new accounts
- [x] Deploy on free plans: Vercel (site + API), Turso (database), Supabase Storage (files), with direct uploads and a daily keep-alive
- [ ] Database backup (Turso export) and a custom domain

## v0.5 — CurseForge and data quality
- [x] CurseForge mods in packs and in Workbench Sync through the API (key on the server only), with guided manual download when the author doesn't allow downloads by other apps
- [x] IDs-only model, like packwiz, to follow the API terms: the server keeps only ID, name, file and SHA-1; the rest stays 10 min in memory and the links are fetched when the manifest is built
- [ ] CurseForge search (ready, off until the third-party key comes out; today mods are added by project ID or link)
- [ ] Ask for the third-party key (draft in `curseforge-api-form.md`; the site and Git URLs are missing)
- [ ] Merge the same mod from Modrinth and CurseForge into a single entry (shared tags and votes)
- [ ] Periodic background refresh of the most used mods

## v0.6 — Advanced building
- [x] Translation layers: exact required version (e.g. Roxy → voxy Fabric 1.21.11) and loader bridge (Sinytra Connector → Fabric mods on NeoForge), with Forgified Fabric API in place of Fabric API
- [ ] Community registry of loader bridges (today the list is fixed in the code)
- [ ] Resolve chained dependencies automatically ("add everything that's missing")
- [ ] Suggestions: "for this capability, you have these mods in the catalog"
- [ ] Export a server-only package (without client mods)
- [ ] Community vote for the side when the platform doesn't state it (e.g. CurseForge)
- [ ] Configs and overrides (config files, datapacks, resource packs) in the .mrpack
- [ ] Compare two packs (diff of mods and versions)
- [ ] Pack upgrade: "what's missing to take this pack to MC version X?"
- [x] Loader version picked from an official list (NeoForge, Forge, Fabric, Quilt), with the newest stable one as the default

## v0.7 — Import and export
- [ ] Import Prism/MultiMC/CurseForge App instances (`mods/` folder by hash → Modrinth)
- [ ] Import .mrpack and CurseForge's manifest.json
- [ ] Export to a CurseForge zip
- [ ] Browser extension to send the current page straight to the catalog

## Translations
- [x] Interface in English, with i18next set up so other languages can be added (`src/i18n/`)
- [ ] Brazilian Portuguese translation of the site
- [ ] Translate the server messages and the Workbench Sync window too

## Future
- [ ] Personal notes per mod
- [ ] Import browser bookmarks (as a personal list or straight into a pack)
- [ ] Automated pack startup test (headless server) to detect crashes
