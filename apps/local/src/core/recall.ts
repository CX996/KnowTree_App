import { daysSince } from './date';
import { isReviewEligible } from './items';
import type { Entry } from './types';

/** 权重越高、越久没被回顾，分数越高。 */
export function scoreEntry(entry: Entry, now: Date): number {
  const reference = entry.lastServedAt ?? entry.createdAt;
  const recency = Math.min(1, daysSince(reference, now) / 30);
  return Math.max(entry.weight || 1, 0.001) * (0.3 + 0.7 * recency);
}

/** 按权重随机抽取，不放回；只抽取已存档且未排除回顾的条目。 */
export function selectDailyEntries(
  entries: Entry[],
  count: number,
  now: Date,
  rng: () => number = Math.random,
): Entry[] {
  const active = entries.filter(isReviewEligible);
  const target = Math.min(Math.max(Math.floor(count), 0), active.length);
  const pool = active.map((entry) => ({
    entry,
    score: Math.max(scoreEntry(entry, now), 0.001),
  }));
  const picked: Entry[] = [];

  for (let i = 0; i < target; i++) {
    const total = pool.reduce((sum, item) => sum + item.score, 0);
    const random = Math.max(0, Math.min(rng(), 1 - Number.EPSILON)) * total;
    let cursor = random;
    let index = 0;

    for (; index < pool.length - 1; index++) {
      cursor -= pool[index]!.score;
      if (cursor <= 0) break;
    }

    const [chosen] = pool.splice(index, 1);
    if (chosen) picked.push(chosen.entry);
  }

  return picked;
}
