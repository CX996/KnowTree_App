import 'fake-indexeddb/auto';
import { DatabaseSync, type SQLInputValue } from 'node:sqlite';
import type { Repository } from '../core/repository';
import { IndexedDbRepository } from '../storage/idb';
import { MemoryRepository } from '../storage/memory';
import { SqliteRepository, type SqlDatabase } from '../storage/sqlite';

/** 用 Node 自带的 SQLite 跑真实 SQL，避免 mock 掉仓库行为。 */
export class NodeSqlDatabase implements SqlDatabase {
  private readonly db = new DatabaseSync(':memory:');

  async execute(sql: string, params: unknown[] = []): Promise<void> {
    this.db.prepare(sql).run(...(params as SQLInputValue[]));
  }

  async select<T>(sql: string, params: unknown[] = []): Promise<T[]> {
    return this.db.prepare(sql).all(...(params as SQLInputValue[])) as T[];
  }
}

export interface RepositoryHarness {
  name: string;
  create(): Promise<Repository>;
}

export const repositoryHarnesses: RepositoryHarness[] = [
  {
    name: 'memory',
    create: async () => new MemoryRepository(),
  },
  {
    name: 'indexeddb',
    create: async () => new IndexedDbRepository(`contract-${crypto.randomUUID()}`),
  },
  {
    name: 'sqlite',
    create: async () => {
      const repo = new SqliteRepository(new NodeSqlDatabase());
      await repo.initialize();
      return repo;
    },
  },
];
