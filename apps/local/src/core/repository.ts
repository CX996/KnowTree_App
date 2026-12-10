import type { Entry, EntryStatus, Review, Settings } from './types';

/**
 * 条目过滤条件：
 * - `statuses` 为空数组或省略时不过滤状态；
 * - `limit` 在过滤完成后按存储顺序截取。
 */
export interface EntryFilter {
  statuses?: EntryStatus[];
  text?: string;
  limit?: number;
}

export interface Repository {
  listEntries(filter?: EntryFilter): Promise<Entry[]>;
  getEntry(id: string): Promise<Entry | null>;
  putEntry(entry: Entry): Promise<void>;
  deleteEntry(id: string): Promise<void>;
  listReviews(date: string): Promise<Review[]>;
  getReview(id: string): Promise<Review | null>;
  putReview(review: Review): Promise<void>;
  getSettings(): Promise<Settings | null>;
  putSettings(settings: Settings): Promise<void>;
}
