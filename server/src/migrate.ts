import { migrateAuth } from './auth.ts';
import { ensureCascadeTriggers, migrateApp } from './db.ts';
import { seedTaxonomy } from './seed.ts';
import { ensureStorage } from './blobs.ts';

/** Creates/updates the tables, the cascade triggers and the base taxonomy. Idempotent. */
export async function migrate() {
  await migrateAuth();
  await migrateApp();
  await ensureCascadeTriggers();
  await seedTaxonomy();
  await ensureStorage();
}
