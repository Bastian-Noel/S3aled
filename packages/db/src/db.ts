export * from "./v2.js";

import {
  InMemoryV2Repository,
  PostgresV2Repository,
  SqliteV2Repository,
  type V2RecordIndex,
  type V2RecordQuery,
  type V2Repository,
  type V2StoredRecord,
} from "./v2.js";

export type RecordIndex = V2RecordIndex;
export type RecordQuery = V2RecordQuery;
export type StoredRecord<T> = V2StoredRecord<T>;
export type Repository = V2Repository;
export const InMemoryRepository = InMemoryV2Repository;
export const SqliteRepository = SqliteV2Repository;
export const PostgresRepository = PostgresV2Repository;
