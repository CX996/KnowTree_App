import { describe, expect, it } from 'vitest';
import { scoreEntry, selectDailyEntries } from './recall';
import { makeEntry } from '../test/factories';

const NOW = new Date('2026-11-11T12:00:00.000Z');
const ARCHIVED_AT = '2026-11-01T00:00:00.000Z';

describe('scoreEntry', () => {
  it('gives a brand-new entry the minimum recency score', () => {
    const entry = makeEntry({ createdAt: NOW.toISOString(), weight: 1 });
    expect(scoreEntry(entry, NOW)).toBeCloseTo(0.3, 5);
  });

  it('ramps to full weight after thirty days without a review', () => {
    const entry = makeEntry({
      lastServedAt: '2026-10-12T12:00:00.000Z',
      weight: 2,
    });
    expect(scoreEntry(entry, NOW)).toBeCloseTo(2, 5);
  });

  it('uses weight as a multiplier', () => {
    const base = makeEntry({ lastServedAt: '2026-11-01T12:00:00.000Z' });
    const heavy = { ...base, weight: 3 };
    expect(scoreEntry(heavy, NOW)).toBeCloseTo(scoreEntry(base, NOW) * 3, 5);
  });
});

describe('selectDailyEntries', () => {
  it('returns the requested number of unique entries', () => {
    const entries = [
      makeEntry({ id: 'a', status: 'archived', archivedAt: ARCHIVED_AT }),
      makeEntry({ id: 'b', status: 'archived', archivedAt: ARCHIVED_AT }),
      makeEntry({ id: 'c', status: 'archived', archivedAt: ARCHIVED_AT }),
    ];
    const picked = selectDailyEntries(entries, 2, NOW, () => 0.5);
    expect(picked).toHaveLength(2);
    expect(new Set(picked.map((entry) => entry.id)).size).toBe(2);
  });

  it('只抽取已存档且未排除回顾的条目', () => {
    const entries = [
      makeEntry({ id: 'inbox', status: 'inbox' }),
      makeEntry({ id: 'archived', status: 'archived', archivedAt: ARCHIVED_AT }),
      makeEntry({
        id: 'excluded',
        status: 'archived',
        archivedAt: ARCHIVED_AT,
        reviewExcluded: true,
      }),
      makeEntry({ id: 'discarded', status: 'discarded' }),
    ];
    const picked = selectDailyEntries(entries, 3, NOW, () => 0.5);
    expect(picked.map((entry) => entry.id)).toEqual(['archived']);
  });

  it('returns everything when there are fewer entries than requested', () => {
    const entries = [makeEntry({ id: 'a', status: 'archived', archivedAt: ARCHIVED_AT })];
    expect(selectDailyEntries(entries, 3, NOW, () => 0.5)).toHaveLength(1);
  });

  it('returns nothing for a zero count', () => {
    const entries = [makeEntry({ id: 'a', status: 'archived', archivedAt: ARCHIVED_AT })];
    expect(selectDailyEntries(entries, 0, NOW, () => 0.5)).toEqual([]);
  });
});
