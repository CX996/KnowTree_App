import { openDB, type DBSchema, type IDBPDatabase } from 'idb';
import type { EntryFilter, Repository } from '../core/repository';
import { filterEntries } from '../core/search';
import { normalizeStoredEntry } from '../core/items';
import type { Entry, EntryStatus, Node, Review, Settings } from '../core/types';

interface KnowTreeDB extends DBSchema {
  entries: {
    key: string;
    value: Entry;
    indexes: { 'by-status': EntryStatus; 'by-created': string };
  };
  reviews: {
    key: string;
    value: Review;
    indexes: { 'by-date': string };
  };
  nodes: { key: string; value: Node };
  settings: { key: string; value: Settings };
}

const DB_NAME = 'knowtree-local';
const DB_VERSION = 3;
const SETTINGS_KEY = 'current';

function normalizeRows(rows: Entry[]): Entry[] {
  return rows
    .map((row) => normalizeStoredEntry(row))
    .filter((entry): entry is Entry => entry !== null);
}

/**
 * 浏览器端的本地存储。
 * 数据只写进 IndexedDB，不发任何网络请求；v2 只加索引并在读取时补全新字段。
 */
export class IndexedDbRepository implements Repository {
  private readonly dbPromise: Promise<IDBPDatabase<KnowTreeDB>>;

  constructor(dbName: string = DB_NAME) {
    this.dbPromise = openDB<KnowTreeDB>(dbName, DB_VERSION, {
      upgrade(db, oldVersion, _newVersion, tx) {
        if (!db.objectStoreNames.contains('entries')) {
          const entries = db.createObjectStore('entries', { keyPath: 'id' });
          entries.createIndex('by-status', 'status');
          entries.createIndex('by-created', 'createdAt');
        } else if (oldVersion < 2) {
          const entries = tx.objectStore('entries');
          if (!entries.indexNames.contains('by-status')) entries.createIndex('by-status', 'status');
          if (!entries.indexNames.contains('by-created')) {
            entries.createIndex('by-created', 'createdAt');
          }
        }
        if (!db.objectStoreNames.contains('reviews')) {
          const reviews = db.createObjectStore('reviews', { keyPath: 'id' });
          reviews.createIndex('by-date', 'reviewDate');
        }
        if (!db.objectStoreNames.contains('settings')) {
          db.createObjectStore('settings');
        }
        if (!db.objectStoreNames.contains('nodes')) {
          db.createObjectStore('nodes', { keyPath: 'id' });
        }
      },
    });
  }

  async listEntries(filter: EntryFilter = {}): Promise<Entry[]> {
    const db = await this.dbPromise;
    return filterEntries(normalizeRows(await db.getAll('entries')), filter);
  }

  async getEntry(id: string): Promise<Entry | null> {
    const db = await this.dbPromise;
    const row = await db.get('entries', id);
    return row ? normalizeStoredEntry(row) : null;
  }

  async putEntry(entry: Entry): Promise<void> {
    const db = await this.dbPromise;
    await db.put('entries', entry);
  }

  async deleteEntry(id: string): Promise<void> {
    const db = await this.dbPromise;
    const tx = db.transaction(['entries', 'reviews'], 'readwrite');
    await tx.objectStore('entries').delete(id);
    const reviews = await tx.objectStore('reviews').getAll();
    for (const review of reviews) {
      if (review.entryId === id) await tx.objectStore('reviews').delete(review.id);
    }
    await tx.done;
  }

  async listNodes(): Promise<Node[]> {
    const db = await this.dbPromise;
    const nodes = await db.getAll('nodes');
    return [...nodes].sort(
      (left, right) =>
        left.sortOrder - right.sortOrder
        || left.createdAt.localeCompare(right.createdAt)
        || left.id.localeCompare(right.id),
    );
  }

  async getNode(id: string): Promise<Node | null> {
    const db = await this.dbPromise;
    return (await db.get('nodes', id)) ?? null;
  }

  async putNode(node: Node): Promise<void> {
    const db = await this.dbPromise;
    await db.put('nodes', node);
  }

  async deleteNode(id: string): Promise<void> {
    const db = await this.dbPromise;
    await db.delete('nodes', id);
  }

  // 知识树只展示档案：只统计/返回 status === 'archived' 的条目。
  async countEntriesByNode(): Promise<Map<string, number>> {
    const db = await this.dbPromise;
    const counts = new Map<string, number>();
    for (const entry of await db.getAll('entries')) {
      if (entry.status !== 'archived' || !entry.nodeId) continue;
      counts.set(entry.nodeId, (counts.get(entry.nodeId) ?? 0) + 1);
    }
    return counts;
  }

  // 知识树只展示档案：只统计/返回 status === 'archived' 的条目。
  async listEntriesByNode(nodeId: string | null): Promise<Entry[]> {
    const db = await this.dbPromise;
    return normalizeRows(await db.getAll('entries'))
      .filter((entry) => entry.status === 'archived' && entry.nodeId === nodeId)
      .sort((left, right) => right.savedAt.localeCompare(left.savedAt));
  }

  async listReviews(date: string): Promise<Review[]> {
    const db = await this.dbPromise;
    return db.getAllFromIndex('reviews', 'by-date', date);
  }

  async getReview(id: string): Promise<Review | null> {
    const db = await this.dbPromise;
    return (await db.get('reviews', id)) ?? null;
  }

  async putReview(review: Review): Promise<void> {
    const db = await this.dbPromise;
    await db.put('reviews', review);
  }

  async getSettings(): Promise<Settings | null> {
    const db = await this.dbPromise;
    return (await db.get('settings', SETTINGS_KEY)) ?? null;
  }

  async putSettings(settings: Settings): Promise<void> {
    const db = await this.dbPromise;
    await db.put('settings', settings, SETTINGS_KEY);
  }
}
