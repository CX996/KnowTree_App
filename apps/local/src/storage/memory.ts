import type { Repository, EntryFilter } from '../core/repository';
import { filterEntries } from '../core/search';
import type { Entry, Node, Review, Settings } from '../core/types';

export class MemoryRepository implements Repository {
  private readonly entries = new Map<string, Entry>();
  private readonly reviews = new Map<string, Review>();
  private readonly nodes = new Map<string, Node>();
  private settings: Settings | null = null;

  async listEntries(filter: EntryFilter = {}): Promise<Entry[]> {
    const entries = [...this.entries.values()].map((entry) => ({ ...entry }));
    return filterEntries(entries, filter);
  }

  async getEntry(id: string): Promise<Entry | null> {
    const entry = this.entries.get(id);
    return entry ? { ...entry } : null;
  }

  async putEntry(entry: Entry): Promise<void> {
    this.entries.set(entry.id, { ...entry });
  }

  async deleteEntry(id: string): Promise<void> {
    this.entries.delete(id);
    for (const [reviewId, review] of this.reviews) {
      if (review.entryId === id) this.reviews.delete(reviewId);
    }
  }

  async listNodes(): Promise<Node[]> {
    return [...this.nodes.values()]
      .map((node) => ({ ...node }))
      .sort((left, right) =>
        left.sortOrder - right.sortOrder
        || left.createdAt.localeCompare(right.createdAt)
        || left.id.localeCompare(right.id),
      );
  }

  async getNode(id: string): Promise<Node | null> {
    const node = this.nodes.get(id);
    return node ? { ...node } : null;
  }

  async putNode(node: Node): Promise<void> {
    this.nodes.set(node.id, { ...node });
  }

  async deleteNode(id: string): Promise<void> {
    this.nodes.delete(id);
  }

  // 知识树只展示档案：只统计/返回 status === 'archived' 的条目。
  async countEntriesByNode(): Promise<Map<string, number>> {
    const counts = new Map<string, number>();
    for (const entry of this.entries.values()) {
      if (entry.status !== 'archived' || !entry.nodeId) continue;
      counts.set(entry.nodeId, (counts.get(entry.nodeId) ?? 0) + 1);
    }
    return counts;
  }

  // 知识树只展示档案：只统计/返回 status === 'archived' 的条目。
  async listEntriesByNode(nodeId: string | null): Promise<Entry[]> {
    return [...this.entries.values()]
      .filter((entry) => entry.status === 'archived' && entry.nodeId === nodeId)
      .map((entry) => ({ ...entry }))
      .sort((left, right) => right.savedAt.localeCompare(left.savedAt));
  }

  async listReviews(date: string): Promise<Review[]> {
    return [...this.reviews.values()]
      .filter((review) => review.reviewDate === date)
      .map((review) => ({ ...review }));
  }

  async getReview(id: string): Promise<Review | null> {
    const review = this.reviews.get(id);
    return review ? { ...review } : null;
  }

  async putReview(review: Review): Promise<void> {
    this.reviews.set(review.id, { ...review });
  }

  async getSettings(): Promise<Settings | null> {
    return this.settings ? { ...this.settings } : null;
  }

  async putSettings(settings: Settings): Promise<void> {
    this.settings = { ...settings };
  }
}
