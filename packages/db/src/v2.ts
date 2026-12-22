import { AsyncLocalStorage } from "node:async_hooks";
import { mkdirSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname } from "node:path";
import { Pool, type PoolClient } from "pg";

export interface V2RecordIndex {
  ownerId?: string;
  tokenHash?: string;
  username?: string;
  status?: string;
  createdAt?: string;
  updatedAt?: string;
}

export interface V2RecordQuery {
  ownerId?: string;
  status?: string | string[];
  limit?: number;
  offset?: number;
  newestFirst?: boolean;
}

export interface V2StoredRecord<T> {
  type: string;
  id: string;
  data: T;
  index: V2RecordIndex;
  version: number;
}

export interface V2Repository {
  initialize(): Promise<void>;
  getRecord<T>(type: string, id: string): Promise<V2StoredRecord<T> | undefined>;
  findByUsername<T>(type: string, username: string): Promise<V2StoredRecord<T> | undefined>;
  findByTokenHash<T>(type: string, tokenHash: string): Promise<V2StoredRecord<T> | undefined>;
  lockRecord(type: string, id: string): Promise<void>;
  listRecords<T>(type: string, query?: V2RecordQuery): Promise<Array<V2StoredRecord<T>>>;
  putRecord<T>(type: string, id: string, data: T, index?: V2RecordIndex): Promise<V2StoredRecord<T>>;
  deleteRecord(type: string, id: string): Promise<void>;
  getSetting<T>(key: string): Promise<T | undefined>;
  putSetting<T>(key: string, value: T): Promise<void>;
  transaction<T>(operation: () => Promise<T>): Promise<T>;
  /** Writes a consistent copy of the database to a new file. SQLite only: PostgreSQL has its own tools. */
  backupTo?(path: string): Promise<void>;
  close(): Promise<void>;
}

/**
 * One connection is shared by every request, so a running transaction would otherwise swallow the reads and writes of
 * the others, and cancel them with its own. Whoever is not part of it waits for its end, in order of arrival.
 */
class TransactionGate {
  private readonly scope = new AsyncLocalStorage<object>();
  private active: object | undefined;
  private tail: Promise<void> = Promise.resolve();
  private occupied = 0;

  /** One synchronous read or write: at once when it belongs to the running transaction or when nothing runs. */
  async access<T>(operation: () => T): Promise<T> {
    if (this.occupied === 0 || this.isInside()) return operation();
    return this.queue(async () => operation());
  }

  async transaction<T>(operation: () => Promise<T>, steps: { begin(): void; commit(): void; rollback(): void }): Promise<T> {
    if (this.isInside()) return operation();
    return this.queue(async () => {
      steps.begin();
      const scope = {};
      this.active = scope;
      try {
        const result = await this.scope.run(scope, operation);
        steps.commit();
        return result;
      } catch (error) {
        steps.rollback();
        throw error;
      } finally {
        this.active = undefined;
      }
    });
  }

  /** Work started by a transaction but finishing after it is no longer inside: its scope is not the active one. */
  private isInside(): boolean {
    const scope = this.scope.getStore();
    return scope !== undefined && scope === this.active;
  }

  private async queue<T>(operation: () => Promise<T>): Promise<T> {
    const previous = this.tail;
    let release!: () => void;
    this.tail = new Promise<void>((resolve) => {
      release = resolve;
    });
    this.occupied += 1;
    await previous;
    try {
      return await operation();
    } finally {
      this.occupied -= 1;
      release();
    }
  }
}

export class InMemoryV2Repository implements V2Repository {
  private readonly records = new Map<string, V2StoredRecord<unknown>>();
  private readonly settings = new Map<string, unknown>();
  private readonly gate = new TransactionGate();

  async initialize(): Promise<void> {}

  async getRecord<T>(type: string, id: string): Promise<V2StoredRecord<T> | undefined> {
    return this.gate.access(() => {
      return clone(this.records.get(recordKey(type, id))) as V2StoredRecord<T> | undefined;
    });
  }

  async findByUsername<T>(type: string, username: string): Promise<V2StoredRecord<T> | undefined> {
    return this.gate.access(() => {
      const normalized = username.toLowerCase();
      return clone(
        [...this.records.values()].find(
          (record) => record.type === type && record.index.username === normalized,
        ),
      ) as V2StoredRecord<T> | undefined;
    });
  }

  async findByTokenHash<T>(type: string, tokenHash: string): Promise<V2StoredRecord<T> | undefined> {
    return this.gate.access(() => {
      return clone(
        [...this.records.values()].find(
          (record) => record.type === type && record.index.tokenHash === tokenHash,
        ),
      ) as V2StoredRecord<T> | undefined;
    });
  }

  async lockRecord(_type: string, _id: string): Promise<void> {}

  async listRecords<T>(type: string, query: V2RecordQuery = {}): Promise<Array<V2StoredRecord<T>>> {
    return this.gate.access(() => {
      const statuses = query.status
        ? new Set(Array.isArray(query.status) ? query.status : [query.status])
        : undefined;
      const records = [...this.records.values()]
        .filter((record) => record.type === type)
        .filter((record) => !query.ownerId || record.index.ownerId === query.ownerId)
        .filter((record) => !statuses || (record.index.status && statuses.has(record.index.status)))
        .sort((left, right) => {
          const comparison = (left.index.createdAt ?? "").localeCompare(right.index.createdAt ?? "");
          return query.newestFirst === false ? comparison : -comparison;
        });
      const start = query.offset ?? 0;
      const end = query.limit ? start + query.limit : undefined;
      return clone(records.slice(start, end)) as Array<V2StoredRecord<T>>;
    });
  }

  async putRecord<T>(
    type: string,
    id: string,
    data: T,
    index: V2RecordIndex = {},
  ): Promise<V2StoredRecord<T>> {
    return this.gate.access(() => {
      const key = recordKey(type, id);
      const existing = this.records.get(key);
      this.assertUniqueIndexes(type, id, index);
      const stored: V2StoredRecord<T> = {
        type,
        id,
        data: clone(data) as T,
        index: normalizeIndex(index),
        version: (existing?.version ?? 0) + 1,
      };
      this.records.set(key, clone(stored) as V2StoredRecord<unknown>);
      return clone(stored) as V2StoredRecord<T>;
    });
  }

  async deleteRecord(type: string, id: string): Promise<void> {
    return this.gate.access(() => {
      this.records.delete(recordKey(type, id));
    });
  }

  async getSetting<T>(key: string): Promise<T | undefined> {
    return this.gate.access(() => {
      return clone(this.settings.get(key)) as T | undefined;
    });
  }

  async putSetting<T>(key: string, value: T): Promise<void> {
    return this.gate.access(() => {
      this.settings.set(key, clone(value));
    });
  }

  async transaction<T>(operation: () => Promise<T>): Promise<T> {
    let records: Array<[string, V2StoredRecord<unknown>]> = [];
    let settings: Array<[string, unknown]> = [];
    return this.gate.transaction(operation, {
      begin: () => {
        records = clone([...this.records.entries()]);
        settings = clone([...this.settings.entries()]);
      },
      commit: () => undefined,
      rollback: () => {
        this.records.clear();
        this.settings.clear();
        for (const [key, value] of records) this.records.set(key, value);
        for (const [key, value] of settings) this.settings.set(key, value);
      },
    });
  }

  async close(): Promise<void> {}

  private assertUniqueIndexes(type: string, id: string, index: V2RecordIndex): void {
    for (const record of this.records.values()) {
      if (record.type !== type || record.id === id) continue;
      if (index.username && record.index.username === index.username.toLowerCase()) {
        throw new Error(`Duplicate username for ${type}`);
      }
      if (index.tokenHash && record.index.tokenHash === index.tokenHash) {
        throw new Error(`Duplicate token for ${type}`);
      }
    }
  }
}

export class SqliteV2Repository implements V2Repository {
  private readonly db: SqliteDatabaseSync;
  private readonly gate = new TransactionGate();

  constructor(path: string) {
    if (path !== ":memory:") mkdirSync(dirname(path), { recursive: true });
    const { DatabaseSync } = loadNodeSqlite();
    this.db = new DatabaseSync(path);
    this.db.exec("PRAGMA foreign_keys = ON");
    this.db.exec("PRAGMA journal_mode = WAL");
    this.db.exec("PRAGMA busy_timeout = 5000");
  }

  async initialize(): Promise<void> {
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS v2_records (
        record_type TEXT NOT NULL,
        id TEXT NOT NULL,
        owner_id TEXT,
        token_hash TEXT,
        username TEXT,
        status TEXT,
        created_at TEXT,
        updated_at TEXT,
        version INTEGER NOT NULL,
        data_json TEXT NOT NULL,
        PRIMARY KEY (record_type, id)
      );
      CREATE UNIQUE INDEX IF NOT EXISTS v2_records_username_unique
        ON v2_records(record_type, username) WHERE username IS NOT NULL;
      CREATE UNIQUE INDEX IF NOT EXISTS v2_records_token_unique
        ON v2_records(record_type, token_hash) WHERE token_hash IS NOT NULL;
      CREATE INDEX IF NOT EXISTS v2_records_owner_idx
        ON v2_records(record_type, owner_id, created_at DESC);
      CREATE INDEX IF NOT EXISTS v2_records_owner_status_idx
        ON v2_records(record_type, owner_id, status, created_at DESC);
      CREATE INDEX IF NOT EXISTS v2_records_status_idx
        ON v2_records(record_type, status, created_at DESC);
      CREATE TABLE IF NOT EXISTS v2_settings (
        setting_key TEXT PRIMARY KEY,
        value_json TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );
    `);
  }

  async getRecord<T>(type: string, id: string): Promise<V2StoredRecord<T> | undefined> {
    return this.gate.access(() => {
      const row = this.db
        .prepare("SELECT * FROM v2_records WHERE record_type = ? AND id = ?")
        .get(type, id) as SqliteRecordRow | undefined;
      return row ? sqliteRowToRecord<T>(row) : undefined;
    });
  }

  async findByUsername<T>(type: string, username: string): Promise<V2StoredRecord<T> | undefined> {
    return this.gate.access(() => {
      const row = this.db
        .prepare("SELECT * FROM v2_records WHERE record_type = ? AND username = ?")
        .get(type, username.toLowerCase()) as SqliteRecordRow | undefined;
      return row ? sqliteRowToRecord<T>(row) : undefined;
    });
  }

  async findByTokenHash<T>(type: string, tokenHash: string): Promise<V2StoredRecord<T> | undefined> {
    return this.gate.access(() => {
      const row = this.db
        .prepare("SELECT * FROM v2_records WHERE record_type = ? AND token_hash = ?")
        .get(type, tokenHash) as SqliteRecordRow | undefined;
      return row ? sqliteRowToRecord<T>(row) : undefined;
    });
  }

  // The gate already lets one transaction run at a time.
  async lockRecord(_type: string, _id: string): Promise<void> {}

  async listRecords<T>(type: string, query: V2RecordQuery = {}): Promise<Array<V2StoredRecord<T>>> {
    return this.gate.access(() => {
      const clauses = ["record_type = ?"];
      const parameters: Array<string | number> = [type];
      if (query.ownerId) {
        clauses.push("owner_id = ?");
        parameters.push(query.ownerId);
      }
      if (query.status) {
        const statuses = Array.isArray(query.status) ? query.status : [query.status];
        clauses.push(`status IN (${statuses.map(() => "?").join(",")})`);
        parameters.push(...statuses);
      }
      const order = query.newestFirst === false ? "ASC" : "DESC";
      const limit = Math.min(Math.max(query.limit ?? 10_000, 1), 100_000);
      const offset = Math.max(query.offset ?? 0, 0);
      parameters.push(limit, offset);
      const rows = this.db
        .prepare(
          `SELECT * FROM v2_records WHERE ${clauses.join(" AND ")}
           ORDER BY created_at ${order}, id ${order} LIMIT ? OFFSET ?`,
        )
        .all(...parameters) as unknown as SqliteRecordRow[];
      return rows.map((row) => sqliteRowToRecord<T>(row));
    });
  }

  async putRecord<T>(
    type: string,
    id: string,
    data: T,
    index: V2RecordIndex = {},
  ): Promise<V2StoredRecord<T>> {
    return this.gate.access(() => {
      const normalized = normalizeIndex(index);
      const existing = this.db
        .prepare("SELECT version FROM v2_records WHERE record_type = ? AND id = ?")
        .get(type, id) as { version: number } | undefined;
      const version = Number(existing?.version ?? 0) + 1;
      this.db
        .prepare(
          `INSERT INTO v2_records (
            record_type, id, owner_id, token_hash, username, status,
            created_at, updated_at, version, data_json
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
          ON CONFLICT(record_type, id) DO UPDATE SET
            owner_id = excluded.owner_id,
            token_hash = excluded.token_hash,
            username = excluded.username,
            status = excluded.status,
            created_at = excluded.created_at,
            updated_at = excluded.updated_at,
            version = excluded.version,
            data_json = excluded.data_json`,
        )
        .run(
          type,
          id,
          normalized.ownerId ?? null,
          normalized.tokenHash ?? null,
          normalized.username ?? null,
          normalized.status ?? null,
          normalized.createdAt ?? null,
          normalized.updatedAt ?? null,
          version,
          JSON.stringify(data),
        );
      return { type, id, data: clone(data) as T, index: normalized, version };
    });
  }

  async deleteRecord(type: string, id: string): Promise<void> {
    return this.gate.access(() => {
      this.db.prepare("DELETE FROM v2_records WHERE record_type = ? AND id = ?").run(type, id);
    });
  }

  async getSetting<T>(key: string): Promise<T | undefined> {
    return this.gate.access(() => {
      const row = this.db
        .prepare("SELECT value_json FROM v2_settings WHERE setting_key = ?")
        .get(key) as { value_json: string } | undefined;
      return row ? (JSON.parse(row.value_json) as T) : undefined;
    });
  }

  async putSetting<T>(key: string, value: T): Promise<void> {
    return this.gate.access(() => {
      this.db
        .prepare(
          `INSERT INTO v2_settings (setting_key, value_json, updated_at)
           VALUES (?, ?, ?)
           ON CONFLICT(setting_key) DO UPDATE SET
             value_json = excluded.value_json,
             updated_at = excluded.updated_at`,
        )
        .run(key, JSON.stringify(value), new Date().toISOString());
    });
  }

  async transaction<T>(operation: () => Promise<T>): Promise<T> {
    return this.gate.transaction(operation, {
      begin: () => this.db.exec("BEGIN IMMEDIATE"),
      commit: () => this.db.exec("COMMIT"),
      rollback: () => this.db.exec("ROLLBACK"),
    });
  }

  async backupTo(path: string): Promise<void> {
    await this.gate.access(() => this.db.prepare("VACUUM INTO ?").run(path));
  }

  async close(): Promise<void> {
    this.db.close();
  }
}

export class PostgresV2Repository implements V2Repository {
  private readonly pool: Pool;
  private readonly context = new AsyncLocalStorage<PoolClient>();

  constructor(connectionString: string) {
    this.pool = new Pool({ connectionString });
  }

  async initialize(): Promise<void> {
    await this.pool.query(`
      CREATE TABLE IF NOT EXISTS v2_records (
        record_type TEXT NOT NULL,
        id TEXT NOT NULL,
        owner_id TEXT,
        token_hash TEXT,
        username TEXT,
        status TEXT,
        created_at TIMESTAMPTZ,
        updated_at TIMESTAMPTZ,
        version BIGINT NOT NULL,
        data_json JSONB NOT NULL,
        PRIMARY KEY (record_type, id)
      );
      CREATE UNIQUE INDEX IF NOT EXISTS v2_records_username_unique
        ON v2_records(record_type, username) WHERE username IS NOT NULL;
      CREATE UNIQUE INDEX IF NOT EXISTS v2_records_token_unique
        ON v2_records(record_type, token_hash) WHERE token_hash IS NOT NULL;
      CREATE INDEX IF NOT EXISTS v2_records_owner_idx
        ON v2_records(record_type, owner_id, created_at DESC);
      CREATE INDEX IF NOT EXISTS v2_records_owner_status_idx
        ON v2_records(record_type, owner_id, status, created_at DESC);
      CREATE INDEX IF NOT EXISTS v2_records_status_idx
        ON v2_records(record_type, status, created_at DESC);
      CREATE TABLE IF NOT EXISTS v2_settings (
        setting_key TEXT PRIMARY KEY,
        value_json JSONB NOT NULL,
        updated_at TIMESTAMPTZ NOT NULL
      );
    `);
  }

  async getRecord<T>(type: string, id: string): Promise<V2StoredRecord<T> | undefined> {
    const result = await this.query("SELECT * FROM v2_records WHERE record_type = $1 AND id = $2", [type, id]);
    return result.rows[0] ? postgresRowToRecord<T>(result.rows[0] as PostgresRecordRow) : undefined;
  }

  async findByUsername<T>(type: string, username: string): Promise<V2StoredRecord<T> | undefined> {
    const result = await this.query("SELECT * FROM v2_records WHERE record_type = $1 AND username = $2", [type, username.toLowerCase()]);
    return result.rows[0] ? postgresRowToRecord<T>(result.rows[0] as PostgresRecordRow) : undefined;
  }

  async findByTokenHash<T>(type: string, tokenHash: string): Promise<V2StoredRecord<T> | undefined> {
    const result = await this.query("SELECT * FROM v2_records WHERE record_type = $1 AND token_hash = $2", [type, tokenHash]);
    return result.rows[0] ? postgresRowToRecord<T>(result.rows[0] as PostgresRecordRow) : undefined;
  }

  async lockRecord(type: string, id: string): Promise<void> {
    if (!this.context.getStore()) throw new Error("lockRecord must be called inside a transaction");
    await this.query("SELECT id FROM v2_records WHERE record_type = $1 AND id = $2 FOR UPDATE", [type, id]);
  }

  async listRecords<T>(type: string, query: V2RecordQuery = {}): Promise<Array<V2StoredRecord<T>>> {
    const clauses = ["record_type = $1"];
    const parameters: unknown[] = [type];
    if (query.ownerId) {
      parameters.push(query.ownerId);
      clauses.push(`owner_id = $${parameters.length}`);
    }
    if (query.status) {
      const statuses = Array.isArray(query.status) ? query.status : [query.status];
      parameters.push(statuses);
      clauses.push(`status = ANY($${parameters.length}::text[])`);
    }
    const order = query.newestFirst === false ? "ASC" : "DESC";
    parameters.push(Math.min(Math.max(query.limit ?? 10_000, 1), 100_000));
    const limitIndex = parameters.length;
    parameters.push(Math.max(query.offset ?? 0, 0));
    const result = await this.query(
      `SELECT * FROM v2_records WHERE ${clauses.join(" AND ")}
       ORDER BY created_at ${order}, id ${order}
       LIMIT $${limitIndex} OFFSET $${parameters.length}`,
      parameters,
    );
    return result.rows.map((row) => postgresRowToRecord<T>(row as PostgresRecordRow));
  }

  async putRecord<T>(
    type: string,
    id: string,
    data: T,
    index: V2RecordIndex = {},
  ): Promise<V2StoredRecord<T>> {
    const normalized = normalizeIndex(index);
    const result = await this.query(
      `INSERT INTO v2_records (
        record_type, id, owner_id, token_hash, username, status,
        created_at, updated_at, version, data_json
      ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,1,$9::jsonb)
      ON CONFLICT(record_type, id) DO UPDATE SET
        owner_id = EXCLUDED.owner_id,
        token_hash = EXCLUDED.token_hash,
        username = EXCLUDED.username,
        status = EXCLUDED.status,
        created_at = EXCLUDED.created_at,
        updated_at = EXCLUDED.updated_at,
        version = v2_records.version + 1,
        data_json = EXCLUDED.data_json
      RETURNING version`,
      [
        type,
        id,
        normalized.ownerId ?? null,
        normalized.tokenHash ?? null,
        normalized.username ?? null,
        normalized.status ?? null,
        normalized.createdAt ?? null,
        normalized.updatedAt ?? null,
        JSON.stringify(data),
      ],
    );
    return {
      type,
      id,
      data: clone(data) as T,
      index: normalized,
      version: Number(result.rows[0]?.version ?? 1),
    };
  }

  async deleteRecord(type: string, id: string): Promise<void> {
    await this.query("DELETE FROM v2_records WHERE record_type = $1 AND id = $2", [type, id]);
  }

  async getSetting<T>(key: string): Promise<T | undefined> {
    const result = await this.query("SELECT value_json FROM v2_settings WHERE setting_key = $1", [key]);
    return result.rows[0]?.value_json as T | undefined;
  }

  async putSetting<T>(key: string, value: T): Promise<void> {
    await this.query(
      `INSERT INTO v2_settings (setting_key, value_json, updated_at)
       VALUES ($1, $2::jsonb, NOW())
       ON CONFLICT(setting_key) DO UPDATE SET
         value_json = EXCLUDED.value_json,
         updated_at = EXCLUDED.updated_at`,
      [key, JSON.stringify(value)],
    );
  }

  async transaction<T>(operation: () => Promise<T>): Promise<T> {
    const client = await this.pool.connect();
    try {
      await client.query("BEGIN");
      const result = await this.context.run(client, operation);
      await client.query("COMMIT");
      return result;
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally {
      client.release();
    }
  }

  async close(): Promise<void> {
    await this.pool.end();
  }

  private query(text: string, values: unknown[]) {
    const client = this.context.getStore();
    return client ? client.query(text, values) : this.pool.query(text, values);
  }
}

interface SqliteRecordRow {
  record_type: string;
  id: string;
  owner_id: string | null;
  token_hash: string | null;
  username: string | null;
  status: string | null;
  created_at: string | null;
  updated_at: string | null;
  version: number;
  data_json: string;
}

interface PostgresRecordRow {
  record_type: string;
  id: string;
  owner_id: string | null;
  token_hash: string | null;
  username: string | null;
  status: string | null;
  created_at: Date | string | null;
  updated_at: Date | string | null;
  version: number | string;
  data_json: unknown;
}

function sqliteRowToRecord<T>(row: SqliteRecordRow): V2StoredRecord<T> {
  return {
    type: row.record_type,
    id: row.id,
    data: JSON.parse(row.data_json) as T,
    index: normalizeIndex({
      ...(row.owner_id ? { ownerId: row.owner_id } : {}),
      ...(row.token_hash ? { tokenHash: row.token_hash } : {}),
      ...(row.username ? { username: row.username } : {}),
      ...(row.status ? { status: row.status } : {}),
      ...(row.created_at ? { createdAt: row.created_at } : {}),
      ...(row.updated_at ? { updatedAt: row.updated_at } : {}),
    }),
    version: Number(row.version),
  };
}

function postgresRowToRecord<T>(row: PostgresRecordRow): V2StoredRecord<T> {
  return {
    type: row.record_type,
    id: row.id,
    data: row.data_json as T,
    index: normalizeIndex({
      ...(row.owner_id ? { ownerId: row.owner_id } : {}),
      ...(row.token_hash ? { tokenHash: row.token_hash } : {}),
      ...(row.username ? { username: row.username } : {}),
      ...(row.status ? { status: row.status } : {}),
      ...(toIso(row.created_at) ? { createdAt: toIso(row.created_at)! } : {}),
      ...(toIso(row.updated_at) ? { updatedAt: toIso(row.updated_at)! } : {}),
    }),
    version: Number(row.version),
  };
}

function normalizeIndex(index: V2RecordIndex): V2RecordIndex {
  return {
    ...(index.ownerId ? { ownerId: index.ownerId } : {}),
    ...(index.tokenHash ? { tokenHash: index.tokenHash } : {}),
    ...(index.username ? { username: index.username.toLowerCase() } : {}),
    ...(index.status ? { status: index.status } : {}),
    ...(index.createdAt ? { createdAt: index.createdAt } : {}),
    ...(index.updatedAt ? { updatedAt: index.updatedAt } : {}),
  };
}

function toIso(value: Date | string | null): string | undefined {
  if (!value) return undefined;
  return value instanceof Date ? value.toISOString() : new Date(value).toISOString();
}

function recordKey(type: string, id: string): string {
  return `${type}:${id}`;
}

function clone<T>(value: T): T {
  if (value === undefined) return value;
  return structuredClone(value);
}

interface SqliteStatementSync {
  get(...values: unknown[]): unknown;
  run(...values: unknown[]): unknown;
  all(...values: unknown[]): unknown[];
}

interface SqliteDatabaseSync {
  exec(sql: string): void;
  prepare(sql: string): SqliteStatementSync;
  close(): void;
}

function loadNodeSqlite(): { DatabaseSync: new (path: string) => SqliteDatabaseSync } {
  const require = createRequire(import.meta.url);
  return require("node:sqlite") as { DatabaseSync: new (path: string) => SqliteDatabaseSync };
}
