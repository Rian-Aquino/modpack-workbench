import type { Client, InStatement, ResultSet, Transaction } from '@libsql/client';
import { CompiledQuery, SqliteAdapter, SqliteIntrospector, SqliteQueryCompiler, type DatabaseConnection, type Dialect, type Driver, type Kysely, type QueryResult } from 'kysely';

/**
 * Opens the libSQL database: a local file (file:…, development) or a Turso database (libsql://…, production).
 * The remote one uses the HTTP-only build of the client (no native module), which is what runs on Vercel.
 */
export async function openLibsql(url: string, authToken?: string): Promise<Client> {
  if (url.startsWith('file:')) {
    // not bundled for production: the native module only exists locally
    const local = '@libsql/client';
    const { createClient } = (await import(local)) as typeof import('@libsql/client');
    const client = createClient({ url });
    await client.execute('PRAGMA journal_mode = WAL');
    await client.execute('PRAGMA busy_timeout = 5000');
    await client.execute('PRAGMA foreign_keys = ON');
    return client;
  }
  const { createClient } = await import('@libsql/client/web');
  return createClient({ url: url.replace(/^libsql:/, 'https:'), authToken });
}

/** Kysely over a libSQL client. Rows come back as plain objects (column → value). */
export class LibsqlDialect implements Dialect {
  constructor(private client: Client) {}
  createAdapter() {
    return new SqliteAdapter();
  }
  createDriver(): Driver {
    return new LibsqlDriver(this.client);
  }
  createIntrospector(db: Kysely<any>) {
    return new SqliteIntrospector(db);
  }
  createQueryCompiler() {
    return new SqliteQueryCompiler();
  }
}

class LibsqlDriver implements Driver {
  constructor(private client: Client) {}
  async init() {}
  async acquireConnection(): Promise<DatabaseConnection> {
    return new LibsqlConnection(this.client);
  }
  async beginTransaction(conn: DatabaseConnection) {
    await (conn as LibsqlConnection).begin();
  }
  async commitTransaction(conn: DatabaseConnection) {
    await (conn as LibsqlConnection).end(true);
  }
  async rollbackTransaction(conn: DatabaseConnection) {
    await (conn as LibsqlConnection).end(false);
  }
  async releaseConnection() {}
  async destroy() {}
}

const toRows = (r: ResultSet) =>
  r.rows.map((row) => {
    const o: Record<string, unknown> = {};
    r.columns.forEach((c, i) => (o[c] = row[i]));
    return o;
  });

class LibsqlConnection implements DatabaseConnection {
  private tx?: Transaction;
  constructor(private client: Client) {}

  async executeQuery<R>(q: CompiledQuery): Promise<QueryResult<R>> {
    const stmt: InStatement = { sql: q.sql, args: q.parameters as any[] };
    const r = await (this.tx ?? this.client).execute(stmt);
    return {
      rows: toRows(r) as R[],
      numAffectedRows: BigInt(r.rowsAffected),
      insertId: r.lastInsertRowid,
    };
  }

  async *streamQuery(): AsyncIterableIterator<QueryResult<never>> {
    throw new Error('libSQL: streaming is not supported');
  }

  async begin() {
    if (this.tx) throw new Error('transaction already open');
    this.tx = await this.client.transaction('write');
  }

  async end(commit: boolean) {
    const tx = this.tx;
    this.tx = undefined;
    if (!tx) return;
    try {
      if (commit) await tx.commit();
      else await tx.rollback();
    } finally {
      tx.close();
    }
  }
}
