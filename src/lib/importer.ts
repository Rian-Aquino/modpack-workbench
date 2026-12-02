import { db, mrModId, uid } from './db';
import { modrinth, projectToMod, convertVersion, type MrProject } from './modrinth';
import { startJob } from './jobs';
import { prettifySlug, type ParsedLink } from './bookmarks';
import type { DepSummary, DepType, Mod, ModVersion, ProjectRef } from './types';

export interface ImportSummary {
  added: number;
  updated: number;
  notFound: string[];
  curseforgeOnly: number;
  addedIds: string[];
}

/**
 * Importa uma lista de links (Modrinth e/ou CurseForge).
 * - Modrinth: busca metadados em lote.
 * - CurseForge: se `matchCurseforgeOnModrinth`, tenta achar o mesmo slug no Modrinth (marcado para revisão);
 *   senão, cria uma entrada só com o link.
 */
export async function importLinks(links: ParsedLink[], opts: { matchCurseforgeOnModrinth: boolean; syncVersions: boolean }): Promise<ImportSummary> {
  const mr = links.filter((l) => l.kind === 'modrinth' && l.slug);
  const cf = links.filter((l) => l.kind === 'curseforge' && l.slug);
  const job = startJob(`Importando ${mr.length + cf.length} links`, mr.length + cf.length);
  const summary: ImportSummary = { added: 0, updated: 0, notFound: [], curseforgeOnly: 0, addedIds: [] };

  try {
    const lookupSlugs = [...new Set([...mr.map((l) => l.slug!), ...(opts.matchCurseforgeOnModrinth ? cf.map((l) => l.slug!) : [])])];
    const projects: MrProject[] = [];
    for (let i = 0; i < lookupSlugs.length; i += 100) {
      try {
        projects.push(...(await modrinth.projects(lookupSlugs.slice(i, i + 100))));
      } catch (e) {
        job.error(String(e));
      }
      job.tick(Math.min(100, lookupSlugs.length - i));
    }
    const bySlug = new Map<string, MrProject>();
    for (const p of projects) {
      bySlug.set(p.slug.toLowerCase(), p);
      bySlug.set(p.id.toLowerCase(), p);
    }

    const toPut = new Map<string, Mod>();
    const existing = new Map((await db.mods.toArray()).map((m) => [m.id, m]));

    const upsertFromProject = (p: MrProject, link: ParsedLink, fromCf: boolean) => {
      const id = mrModId(p.id);
      const prev = toPut.get(id) ?? existing.get(id);
      const mod = projectToMod(p, prev);
      if (!mod.bookmarkFolder && link.folder) mod.bookmarkFolder = link.folder;
      if (fromCf) {
        mod.curseforgeSlug = link.slug;
        mod.altUrls = [...new Set([...(mod.altUrls ?? []), link.url])];
        if (!prev) mod.needsReview = true;
      }
      if (prev) summary.updated++;
      else {
        summary.added++;
        summary.addedIds.push(id);
      }
      toPut.set(id, mod);
    };

    for (const l of mr) {
      const p = bySlug.get(l.slug!);
      if (p) upsertFromProject(p, l, false);
      else summary.notFound.push(l.url);
    }

    const now = Date.now();
    const cfOnlyIds: string[] = [];
    for (const l of cf) {
      const p = opts.matchCurseforgeOnModrinth ? bySlug.get(l.slug!) : undefined;
      if (p) {
        upsertFromProject(p, l, true);
        continue;
      }
      // já existe algum mod do Modrinth vinculado a esse slug do CurseForge?
      const linked = [...existing.values()].find((m) => m.curseforgeSlug === l.slug);
      if (linked) continue;
      const id = `cf-${l.slug}`;
      if (existing.has(id)) continue;
      toPut.set(id, {
        id,
        name: l.title?.replace(/\s*-\s*Minecraft Mods.*$/i, '').replace(/\s*-\s*CurseForge.*$/i, '') || prettifySlug(l.slug!),
        slug: l.slug,
        source: 'curseforge',
        curseforgeSlug: l.slug,
        url: l.url,
        categories: [],
        loaders: [],
        gameVersions: [],
        featureTags: [],
        notes: '',
        bookmarkFolder: l.folder,
        createdAt: now,
        updatedAt: now,
      });
      cfOnlyIds.push(id);
      summary.curseforgeOnly++;
      summary.added++;
      summary.addedIds.push(id);
    }

    await db.mods.bulkPut([...toPut.values()]);
    job.finish(`${summary.added} novos, ${summary.updated} atualizados, ${summary.notFound.length} não encontrados`);
  } catch (e) {
    job.error(String(e));
    job.finish('Falhou');
    throw e;
  }

  if (opts.syncVersions) {
    const ids = summary.addedIds.filter((id) => id.startsWith('mr-'));
    if (ids.length) void syncVersions(ids);
  }
  return summary;
}

/** Adiciona (ou atualiza) mods do Modrinth por ID/slug. Retorna os IDs locais. */
export async function addModrinthProjects(idsOrSlugs: string[], syncDeps = true): Promise<string[]> {
  const projects = await modrinth.projects(idsOrSlugs);
  const mods = await Promise.all(
    projects.map(async (p) => {
      const prev = await db.mods.get(mrModId(p.id));
      return projectToMod(p, prev);
    }),
  );
  await db.mods.bulkPut(mods);
  // se estava como referência externa, não precisa mais
  await db.refs.bulkDelete(projects.map((p) => p.id));
  const ids = mods.map((m) => m.id);
  if (syncDeps) await syncVersions(ids);
  return ids;
}

export async function addManualMod(data: Partial<Mod> & { name: string; url: string }) {
  const now = Date.now();
  const mod: Mod = {
    id: `m-${uid()}`,
    source: 'manual',
    categories: [],
    loaders: [],
    gameVersions: [],
    featureTags: [],
    notes: '',
    createdAt: now,
    updatedAt: now,
    ...data,
  };
  await db.mods.add(mod);
  return mod.id;
}

/** Baixa todas as versões (e dependências) dos mods do Modrinth informados. */
export async function syncVersions(modIds: string[]) {
  const mods = (await db.mods.bulkGet(modIds)).filter((m): m is Mod => !!m && !!m.modrinthId);
  if (!mods.length) return;
  const job = startJob(`Baixando versões/dependências de ${mods.length} mod(s)`, mods.length);
  const depProjects = new Set<string>();
  const orphanVersionIds = new Set<string>();

  await Promise.all(
    mods.map(async (m) => {
      try {
        const versions = (await modrinth.versions(m.modrinthId!)).map(convertVersion);
        for (const v of versions)
          for (const d of v.deps) {
            if (d.projectId) depProjects.add(d.projectId);
            else if (d.versionId) orphanVersionIds.add(d.versionId);
          }
        await db.transaction('rw', db.versions, db.mods, async () => {
          await db.versions.where('modId').equals(m.id).delete();
          await db.versions.bulkPut(versions);
          await db.mods.update(m.id, { versionsSyncedAt: Date.now(), depSummary: summarizeDeps(versions) });
        });
      } catch (e) {
        job.error(`${m.name}: ${e}`);
      }
      job.tick();
    }),
  );

  // dependências que só informam version_id: descobre o projeto
  if (orphanVersionIds.size) {
    try {
      const ids = [...orphanVersionIds];
      const map = new Map<string, string>();
      for (let i = 0; i < ids.length; i += 100) {
        for (const v of await modrinth.versionsByIds(ids.slice(i, i + 100))) map.set(v.id, v.project_id);
      }
      const affected = await db.versions.where('modId').anyOf(mods.map((m) => m.id)).toArray();
      const changed = affected.filter((v) => v.deps.some((d) => !d.projectId && d.versionId && map.has(d.versionId)));
      for (const v of changed) {
        v.deps = v.deps.map((d) => (!d.projectId && d.versionId && map.has(d.versionId) ? { ...d, projectId: map.get(d.versionId) } : d));
      }
      for (const v of changed) for (const d of v.deps) if (d.projectId) depProjects.add(d.projectId);
      await db.versions.bulkPut(changed);
      const changedMods = new Set(changed.map((v) => v.modId));
      for (const modId of changedMods) {
        await db.mods.update(modId, { depSummary: summarizeDeps(affected.filter((v) => v.modId === modId)) });
      }
    } catch (e) {
      job.error(`Resolvendo dependências por versão: ${e}`);
    }
  }

  // nomes das dependências que não estão no catálogo
  const known = new Set((await db.mods.toCollection().primaryKeys()).map(String));
  const knownRefs = new Set((await db.refs.toCollection().primaryKeys()).map(String));
  const missing = [...depProjects].filter((p) => !known.has(mrModId(p)) && !knownRefs.has(p));
  if (missing.length) {
    try {
      const ps = await modrinth.projects(missing);
      await db.refs.bulkPut(ps.map((p): ProjectRef => ({ id: p.id, title: p.title, slug: p.slug, iconUrl: p.icon_url ?? undefined })));
    } catch (e) {
      job.error(`Buscando nomes de dependências: ${e}`);
    }
  }
  job.finish('Versões sincronizadas');
}

const DEP_RANK: Record<DepType, number> = { required: 0, incompatible: 1, optional: 2, embedded: 3 };

/** Para cada loader pega a versão mais nova e junta as dependências (a mais "forte" vence). */
export function summarizeDeps(versions: ModVersion[]): DepSummary[] {
  const newestByLoader = new Map<string, ModVersion>();
  for (const v of versions)
    for (const l of v.loaders) {
      const cur = newestByLoader.get(l);
      if (!cur || v.datePublished > cur.datePublished) newestByLoader.set(l, v);
    }
  const out = new Map<string, DepSummary>();
  for (const [loader, v] of newestByLoader)
    for (const d of v.deps) {
      if (!d.projectId) continue;
      const cur = out.get(d.projectId);
      if (!cur) out.set(d.projectId, { projectId: d.projectId, type: d.type, loaders: [loader] });
      else {
        if (!cur.loaders.includes(loader)) cur.loaders.push(loader);
        if (DEP_RANK[d.type] < DEP_RANK[cur.type]) cur.type = d.type;
      }
    }
  return [...out.values()];
}

export async function refreshProjects(modIds: string[]) {
  const mods = (await db.mods.bulkGet(modIds)).filter((m): m is Mod => !!m && !!m.modrinthId);
  if (!mods.length) return;
  const job = startJob(`Atualizando ${mods.length} mod(s) do Modrinth`, mods.length);
  try {
    await addModrinthProjects(mods.map((m) => m.modrinthId!), false);
    job.tick(mods.length);
  } catch (e) {
    job.error(String(e));
  }
  job.finish();
  await syncVersions(mods.map((m) => m.id));
}
