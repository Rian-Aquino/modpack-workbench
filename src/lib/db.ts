import Dexie, { type EntityTable } from 'dexie';
import type { FeatureTag, Mod, ModVersion, Pack, ProjectRef, UserRelation } from './types';
import { DEFAULT_TAGS } from './featureKb';

export const db = new Dexie('modpack-workbench') as Dexie & {
  mods: EntityTable<Mod, 'id'>;
  versions: EntityTable<ModVersion, 'id'>;
  tags: EntityTable<FeatureTag, 'id'>;
  relations: EntityTable<UserRelation, 'id'>;
  refs: EntityTable<ProjectRef, 'id'>;
  packs: EntityTable<Pack, 'id'>;
};

db.version(1).stores({
  mods: 'id, modrinthId, slug, name, source, *featureTags, *loaders, *gameVersions, updatedAt, versionsSyncedAt',
  versions: 'id, modId',
  tags: 'id, name',
  relations: 'id, fromModId, toModId',
  refs: 'id, slug',
  packs: 'id, updatedAt',
});

db.on('populate', (tx) => {
  tx.table('tags').bulkAdd(DEFAULT_TAGS);
});

export const uid = () => crypto.randomUUID().slice(0, 12);
export const mrModId = (projectId: string) => `mr-${projectId}`;

export async function exportBackup(): Promise<string> {
  const [mods, versions, tags, relations, refs, packs] = await Promise.all([
    db.mods.toArray(),
    db.versions.toArray(),
    db.tags.toArray(),
    db.relations.toArray(),
    db.refs.toArray(),
    db.packs.toArray(),
  ]);
  return JSON.stringify({ app: 'modpack-workbench', schema: 1, exportedAt: new Date().toISOString(), mods, versions, tags, relations, refs, packs });
}

export async function importBackup(json: string, mode: 'merge' | 'replace') {
  const data = JSON.parse(json);
  if (data.app !== 'modpack-workbench') throw new Error('Arquivo não é um backup do Modpack Workbench.');
  await db.transaction('rw', [db.mods, db.versions, db.tags, db.relations, db.refs, db.packs], async () => {
    if (mode === 'replace') await Promise.all([db.mods.clear(), db.versions.clear(), db.tags.clear(), db.relations.clear(), db.refs.clear(), db.packs.clear()]);
    await db.mods.bulkPut(data.mods ?? []);
    await db.versions.bulkPut(data.versions ?? []);
    await db.tags.bulkPut(data.tags ?? []);
    await db.relations.bulkPut(data.relations ?? []);
    await db.refs.bulkPut(data.refs ?? []);
    await db.packs.bulkPut(data.packs ?? []);
  });
}

export async function deleteMods(ids: string[]) {
  await db.transaction('rw', [db.mods, db.versions, db.relations, db.packs], async () => {
    await db.mods.bulkDelete(ids);
    await db.versions.where('modId').anyOf(ids).delete();
    await db.relations.where('fromModId').anyOf(ids).delete();
    await db.relations.where('toModId').anyOf(ids).delete();
    const set = new Set(ids);
    await db.packs.toCollection().modify((p) => {
      p.modIds = p.modIds.filter((m) => !set.has(m));
    });
  });
}
