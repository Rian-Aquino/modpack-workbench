import { createHash, createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import { mkdir, readFile, readdir, rename, stat, unlink, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { StorageClient } from '@supabase/storage-js';
import { env } from './env.ts';
import { validSha512 } from '../../shared/packFiles.ts';

/**
 * Pack files (configs and custom mods), stored by content: blobs/<sha512>. A file is never overwritten; the same
 * content in several versions or packs takes space once.
 *
 * Two places: the local disk (development: server/data/blobs) or Supabase Storage (production, SUPABASE_URL). Uploads
 * don't go through the API (Vercel caps a request at ~4.5 MB): the client asks for an upload link, sends the bytes
 * straight there (incoming/<id>), and the server checks the hash before moving the file to blobs/<sha512>.
 */

interface Store {
  has(key: string): Promise<boolean>;
  get(key: string): Promise<Uint8Array | null>;
  put(key: string, data: Uint8Array): Promise<void>;
  /** Moves; if the destination already exists, just removes the source. */
  move(from: string, to: string): Promise<void>;
  remove(key: string): Promise<void>;
  /** Link where the client sends the bytes with PUT (plus headers to send along) */
  uploadUrl(key: string): Promise<{ url: string; headers: Record<string, string> }>;
  /** Direct download link (null = the API serves the bytes) */
  downloadUrl(key: string, filename?: string): Promise<string | null>;
  /** incoming/ entries older than the given time (ms) */
  staleIncoming(before: number): Promise<string[]>;
  /** A cheap call that counts as activity (Supabase pauses idle free projects) */
  ping(): Promise<void>;
}

// ---------------- local disk ----------------

const uploadSig = (id: string, exp: number) => createHmac('sha256', env.secret).update(`upload:${id}:${exp}`).digest('hex');

/** Checks the signature of a local upload link (see `PUT /api/uploads/:id`). */
export function validLocalUpload(id: string, exp: number, sig: string) {
  if (!/^[a-f0-9]{32}$/.test(id) || !(exp > Date.now())) return false;
  const want = Buffer.from(uploadSig(id, exp));
  const got = Buffer.from(String(sig));
  return want.length === got.length && timingSafeEqual(want, got);
}

class DiskStore implements Store {
  private file(key: string) {
    const [dir, name] = key.split('/');
    // blobs/<sha512> → data/blobs/<2 digits>/<sha512> (the layout that already existed)
    return dir === 'blobs' ? join(env.blobDir, name.slice(0, 2), name) : join(env.blobDir, dir, name);
  }
  async has(key: string) {
    try {
      return (await stat(this.file(key))).isFile();
    } catch {
      return false;
    }
  }
  async get(key: string) {
    try {
      return new Uint8Array(await readFile(this.file(key)));
    } catch {
      return null;
    }
  }
  async put(key: string, data: Uint8Array) {
    const dest = this.file(key);
    await mkdir(join(dest, '..'), { recursive: true });
    const tmp = `${dest}.${randomBytes(6).toString('hex')}.tmp`;
    await writeFile(tmp, data);
    await this.rename(tmp, dest);
  }
  private async rename(from: string, to: string) {
    await mkdir(join(to, '..'), { recursive: true });
    if (
      await stat(to).then(
        () => true,
        () => false,
      )
    )
      return unlink(from).catch(() => {});
    try {
      await rename(from, to);
    } catch (e) {
      await unlink(from).catch(() => {});
      if (
        !(await stat(to).then(
          () => true,
          () => false,
        ))
      )
        throw e;
    }
  }
  async move(from: string, to: string) {
    await this.rename(this.file(from), this.file(to));
  }
  async remove(key: string) {
    await unlink(this.file(key)).catch(() => {});
  }
  async uploadUrl(key: string) {
    const id = key.split('/')[1];
    const exp = Date.now() + 2 * 3600_000;
    return { url: `${env.baseUrl}/api/uploads/${id}?e=${exp}&s=${uploadSig(id, exp)}`, headers: {} };
  }
  async downloadUrl() {
    return null;
  }
  async staleIncoming(before: number) {
    const dir = join(env.blobDir, 'incoming');
    const out: string[] = [];
    for (const name of await readdir(dir).catch(() => [] as string[])) {
      const s = await stat(join(dir, name)).catch(() => null);
      if (s && s.mtimeMs < before) out.push(`incoming/${name}`);
    }
    return out;
  }
  async ping() {}
}

// ---------------- Supabase Storage ----------------

class SupabaseStore implements Store {
  private bucket;
  constructor(
    private client: StorageClient,
    private bucketName: string,
  ) {
    this.bucket = client.from(bucketName);
  }
  /** Creates the private bucket if it doesn't exist yet (runs with the migrations). */
  async ensureBucket() {
    const { data } = await this.client.getBucket(this.bucketName);
    if (data) return false;
    const { error } = await this.client.createBucket(this.bucketName, { public: false });
    if (error) throw error;
    return true;
  }
  async has(key: string) {
    const { data } = await this.bucket.exists(key);
    return !!data;
  }
  async get(key: string) {
    const { data, error } = await this.bucket.download(key);
    if (error || !data) return null;
    return new Uint8Array(await data.arrayBuffer());
  }
  async put(key: string, data: Uint8Array) {
    const { error } = await this.bucket.upload(key, data, { upsert: false, contentType: 'application/octet-stream' });
    if (error && !/exists|duplicate|409/i.test(String(error.message) + String((error as { statusCode?: string }).statusCode ?? ''))) throw error;
  }
  async move(from: string, to: string) {
    if (await this.has(to)) return this.remove(from);
    const { error } = await this.bucket.move(from, to);
    if (error) {
      if (await this.has(to)) return this.remove(from);
      throw error;
    }
  }
  async remove(key: string) {
    await this.bucket.remove([key]);
  }
  async uploadUrl(key: string) {
    const { data, error } = await this.bucket.createSignedUploadUrl(key);
    if (error || !data) throw error ?? new Error('no upload link');
    return { url: data.signedUrl, headers: { 'x-upsert': 'false' } };
  }
  async downloadUrl(key: string, filename?: string) {
    const { data, error } = await this.bucket.createSignedUrl(key, 3600, filename ? { download: filename } : undefined);
    if (error || !data) throw error ?? new Error('no download link');
    return data.signedUrl;
  }
  async staleIncoming(before: number) {
    const { data, error } = await this.bucket.list('incoming', { limit: 1000, sortBy: { column: 'created_at', order: 'asc' } });
    if (error || !data) return [];
    return data.filter((f) => f.created_at && Date.parse(f.created_at) < before).map((f) => `incoming/${f.name}`);
  }
  async ping() {
    await this.bucket.list('', { limit: 1 });
  }
}

let store: Store | undefined;
const s = () =>
  (store ??=
    env.supabaseUrl && env.supabaseServiceKey
      ? new SupabaseStore(
          new StorageClient(`${env.supabaseUrl.replace(/\/+$/, '')}/storage/v1`, { apikey: env.supabaseServiceKey, Authorization: `Bearer ${env.supabaseServiceKey}` }),
          env.supabaseBucket,
        )
      : new DiskStore());

/** Supabase: creates the files bucket (private) on the first deploy. */
export async function ensureStorage() {
  const st = s();
  if (st instanceof SupabaseStore && (await st.ensureBucket())) console.log(`[storage] bucket ${env.supabaseBucket} created in Supabase`);
}

/** Is the storage the local disk? (development; uploads go to `PUT /api/uploads/:id`) */
export const usesLocalDisk = () => s() instanceof DiskStore;

const blobKey = (sha512: string) => {
  if (!validSha512(sha512)) throw new Error('invalid hash');
  return `blobs/${sha512}`;
};
const incomingKey = (id: string) => {
  if (!/^[a-f0-9]{32}$/.test(id)) throw new Error('invalid upload');
  return `incoming/${id}`;
};
const sha512Of = (data: Uint8Array) => createHash('sha512').update(data).digest('hex');

export const hasBlob = (sha512: string) => s().has(blobKey(sha512));

/** The hashes from the list that the server doesn't have yet. */
export async function missingBlobs(hashes: string[]) {
  const unique = [...new Set(hashes)];
  const have = await Promise.all(unique.map((h) => hasBlob(h)));
  return unique.filter((_, i) => !have[i]);
}

/** Stores the content if the hash matches. Returns false when it doesn't. */
export async function putBlob(sha512: string, data: Uint8Array) {
  if (sha512Of(data) !== sha512) return false;
  if (!(await hasBlob(sha512))) await s().put(blobKey(sha512), data);
  return true;
}

export async function readBlob(sha512: string) {
  const data = await s().get(blobKey(sha512));
  if (!data) throw new Error('file not found');
  return data;
}

/** Direct download link for the file (null = serve the bytes through the API). */
export const blobDownloadUrl = (sha512: string, filename?: string) => s().downloadUrl(blobKey(sha512), filename);

/** A new upload: where the client sends the bytes (PUT) and the ID to finish it with. */
export async function createUpload() {
  const id = randomBytes(16).toString('hex');
  return { id, ...(await s().uploadUrl(incomingKey(id))) };
}

/** Local storage only: writes the bytes of an upload (the route checks the signature first). */
export const writeLocalUpload = (id: string, data: Uint8Array) => s().put(incomingKey(id), data);

/**
 * Finishes an upload: checks size and hash and moves the file to its place. Returns the bytes, or an error
 * message (the upload is discarded).
 */
export async function finishUpload(id: string, sha512: string, maxSize: number): Promise<{ data: Uint8Array } | { error: string }> {
  const key = incomingKey(id);
  if (!validSha512(sha512)) return { error: 'Invalid hash.' };
  const data = await s().get(key);
  if (!data) return { error: 'The upload did not arrive. Try again.' };
  if (data.length > maxSize) {
    await s().remove(key);
    return { error: `File over ${Math.round(maxSize / 1024 / 1024)} MB.` };
  }
  if (sha512Of(data) !== sha512) {
    await s().remove(key);
    return { error: 'The file arrived different from the given hash.' };
  }
  await s().move(key, blobKey(sha512));
  return { data };
}

/** Daily maintenance: removes abandoned uploads (over a day old) and keeps the storage awake. */
export async function storageMaintenance() {
  const stale = await s().staleIncoming(Date.now() - 24 * 3600_000);
  for (const k of stale) await s().remove(k);
  await s().ping();
  return { removedUploads: stale.length };
}
