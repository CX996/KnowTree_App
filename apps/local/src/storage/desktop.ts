import type Database from '@tauri-apps/plugin-sql';
import type { Repository } from '../core/repository';
import { toSqliteConnectionString } from '../platform/sqlite-path';
import {
  getStorageLocation,
  setStorageDir,
  type StorageLocation,
} from '../platform/storage-location';
import { IndexedDbRepository } from './idb';
import { SqliteRepository, type SqlDatabase } from './sqlite';

class TauriSqlDatabase implements SqlDatabase {
  constructor(private readonly db: Database) {}

  async execute(sql: string, params: unknown[] = []): Promise<void> {
    await this.db.execute(sql, params);
  }

  async select<T>(sql: string, params: unknown[] = []): Promise<T[]> {
    return this.db.select<T[]>(sql, params);
  }

  close(): Promise<boolean> {
    return this.db.close();
  }
}

export interface DesktopStorage {
  repository: SqliteRepository;
  location: StorageLocation;
  changeDirectory(dir: string | null): Promise<StorageLocation>;
}

/** 桌面版从 IndexedDB 换成 SQLite 时，把旧数据一次性搬过来。 */
async function migrateLegacyData(repository: Repository): Promise<void> {
  const marker = 'knowtree:sqlite-migrated';
  if (window.localStorage.getItem(marker) === '1') return;

  if ((await repository.listEntries()).length === 0) {
    const legacy = new IndexedDbRepository();
    const entries = await legacy.listEntries();
    const settings = await legacy.getSettings();
    for (const entry of entries) {
      await repository.putEntry(entry);
    }
    if (settings) await repository.putSettings(settings);
  }

  window.localStorage.setItem(marker, '1');
}

export async function openDesktopStorage(): Promise<DesktopStorage> {
  const location = await getStorageLocation();
  const { default: DatabaseClass } = await import('@tauri-apps/plugin-sql');
  const db = new TauriSqlDatabase(
    await DatabaseClass.load(toSqliteConnectionString(location)),
  );
  const repository = new SqliteRepository(db);
  await repository.initialize();
  await migrateLegacyData(repository);

  return {
    repository,
    location,
    async changeDirectory(dir) {
      await db.close();
      return setStorageDir(dir);
    },
  };
}
