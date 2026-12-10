import type { Repository, EntryFilter } from '../core/repository';
import { filterEntries } from '../core/search';
import type { Entry, Review, Settings } from '../core/types';

export class MemoryRepository implements Repository {
  private readonly entries = new Map<string, Entry>();
  private readonly reviews = new Map<string, Review>();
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
