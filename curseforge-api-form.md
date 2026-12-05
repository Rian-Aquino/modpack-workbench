# Formulário da chave de API do CurseForge (para terceiros)

Respostas em inglês, prontas para colar. Os trechos entre [colchetes] você precisa decidir/preencher.

---

## Describe the project goal and scope

```
Modpack Workbench is a free, open-source, self-hosted web app that a small group of friends uses to build and version one Minecraft modpack together (NeoForge first).

What it does:
- Search mods on Modrinth and CurseForge, add them to a pack, check dependencies, conflicts and client/server sides.
- Publish numbered pack versions (release/beta channels) that the group can install.
- A companion NeoForge mod, "Workbench Sync", keeps each player's instance (and our dedicated server) in sync: when the game starts it asks our server for the pack manifest, shows what changed, downloads the files and swaps them before the game loads.

How it uses the CurseForge API:
- Search, project/file metadata and dependencies, requested live when a user searches or opens a mod (kept only in server memory for 10 minutes to avoid repeated calls; never written to disk).
- Pack versions only keep the CurseForge project ID, file ID, mod name, file name and SHA-1 hash (the same approach as packwiz's "metadata:curseforge" mode). Download URLs are never stored: our server resolves them through the API (POST /v1/mods/files) each time a player's client asks for the manifest.
- Our database only stores CurseForge IDs next to our own data (packs, community tags and votes); no API data is persisted.
- Files are always downloaded from CurseForge's CDN. We never host, mirror or re-upload mod files.
- When an author has disabled third-party distribution, our tool does not download the file: it opens the file page on curseforge.com so the player downloads it there.
- The API key stays on our server only. It is never shipped in the mod, the website or the repository.
```

## Why are you building this project? (máx. 2000)

```
We are a few friends developing the same modpack. Today we share mod lists by hand, everyone ends up with different mod versions, and keeping the dedicated server in step is error-prone. We want one place where we decide the mod list together, publish a version, and have every instance and the server update itself to exactly that version when the game starts.

Several mods we want are only on CurseForge, so we need the API to include them. We want to do it the right way, with our own key and respecting each author's distribution choice, instead of reusing keys from other launchers or asking players to copy jars around. Downloads go straight to CurseForge's CDN, and mods that don't allow third-party distribution are downloaded by the player on curseforge.com.

The project is non-commercial and built for our own group; the code is public so others can self-host it with their own API key.
```

## Supported games

Minecraft

## Website URL

```
[URL do repositório no GitHub (não há site público), ou o domínio, se você for hospedar]
```

## Git URL

```
[https://github.com/<usuario>/modpack-workbench]
```

## I understand that file distribution through the API is subjected to the mod author's approval

Marcar.

## Are you looking to monetize the project?

No. [confirme]

## If you have a business model please describe it

```
None. The project is free, open-source and non-commercial: no ads, subscriptions, donations or paid features. Each group self-hosts its own instance with its own API key.
```

## If you're planning to distribute mods, how would you contribute to the mod authors?

```
We don't re-host or mirror any file. Every CurseForge file is downloaded directly from CurseForge's CDN using the URL returned by the API at install time, so files never leave CurseForge's infrastructure. Mods whose authors disabled third-party distribution are never downloaded by our tool: the player is sent to the file page on curseforge.com and downloads it there. Our interface marks CurseForge mods with a CurseForge badge and links each one to its CurseForge project page.
```

## I understand that above certain volumes I might be required to reduce API calls, or alternatively, pay associated bandwidth costs

Marcar (o uso é de um grupo pequeno; o servidor já limita a 4 chamadas simultâneas e respeita o 429).

## I have read and agree to the API's TOS

Marcar depois de ler (lembrete: a cláusula 4a exige 18 anos ou capacidade legal).
