import { createHash, randomBytes } from 'node:crypto';
import { mkdir, readFile, rename, stat, writeFile, unlink } from 'node:fs/promises';
import { join } from 'node:path';
import { env } from './env.ts';
import { validSha512 } from '../../shared/packFiles.ts';

/**
 * Extra pack files (configs), stored by content: data/blobs/<first 2 digits>/<sha512>.
 * A file is never overwritten; the same content in several versions or packs takes space once.
 */

const path = (sha512: string) => {
  if (!validSha512(sha512)) throw new Error('invalid hash');
  return join(env.blobDir, sha512.slice(0, 2), sha512);
};

export async function hasBlob(sha512: string) {
  try {
    return (await stat(path(sha512))).isFile();
  } catch {
    return false;
  }
}

/** The hashes from the list that the server doesn't have yet. */
export async function missingBlobs(hashes: string[]) {
  const out: string[] = [];
  for (const h of new Set(hashes)) if (!(await hasBlob(h))) out.push(h);
  return out;
}

/** Stores the content if the hash matches. Returns false when it doesn't. */
export async function putBlob(sha512: string, data: Uint8Array) {
  if (createHash('sha512').update(data).digest('hex') !== sha512) return false;
  if (await hasBlob(sha512)) return true;
  const dest = path(sha512);
  await mkdir(join(dest, '..'), { recursive: true });
  const tmp = `${dest}.${randomBytes(6).toString('hex')}.tmp`;
  await writeFile(tmp, data);
  try {
    await rename(tmp, dest);
  } catch (e) {
    await unlink(tmp).catch(() => {});
    if (!(await hasBlob(sha512))) throw e;
  }
  return true;
}

export const readBlob = (sha512: string) => readFile(path(sha512));
